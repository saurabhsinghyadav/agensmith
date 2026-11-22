import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { installServerMocks, ownerId, projectId } from "./helpers/server.mjs";

const { database, reset } = installServerMocks();
const runtime = { runStage: mock.fn(), verify: mock.fn(), capturePatch: mock.fn(), destroy: mock.fn() };
const recordEvent = mock.fn();
const createAgentRuntime = mock.fn(async () => runtime);
database.artifact = { create: mock.fn(), upsert: mock.fn() };
mock.module(new URL("../src/lib/agensmith/agent-runtime.ts", import.meta.url), { namedExports: { createAgentRuntime } });
mock.module(new URL("../src/lib/agensmith/run-lifecycle.ts", import.meta.url), { namedExports: { recordEvent, withLease: async (_runId, _leaseOwner, operation) => operation(database) } });
mock.module(new URL("../src/lib/workspace/sandbox.ts", import.meta.url), { namedExports: { redact: (value) => value } });
const { executeRun } = await import("../src/lib/agensmith/orchestrator.ts");
const run = { id: "run-1", ownerId, projectId, title: "Implement a feature", prompt: "Implement a feature and validate it." };
const signal = () => new AbortController().signal;
beforeEach(() => {
  reset();
  for (const method of [...Object.values(runtime), ...Object.values(database.artifact), recordEvent, createAgentRuntime]) {
    method.mock.resetCalls();
    method.mock.mockImplementation(async () => undefined);
  }
  createAgentRuntime.mock.mockImplementation(async () => runtime);
  database.project.findUniqueOrThrow.mock.mockImplementation(async () => ({ id: projectId, repositoryUrl: "https://github.com/example/project", branch: "main" }));
  runtime.runStage.mock.mockImplementation(async (stage) => `${stage} report`);
  runtime.verify.mock.mockImplementation(async () => ({ passed: true, output: "Tests passed." }));
  runtime.capturePatch.mock.mockImplementation(async () => "diff --git example");
});

describe("SDLC orchestrator", () => {
  it("executes the pipeline in order and pauses for handoff instead of deploying", async () => {
    await executeRun(run, "worker-1", signal());
    assert.deepEqual(runtime.runStage.mock.calls.map((call) => call.arguments[0]), ["intake", "plan", "design", "build", "review"]);
    assert.equal(runtime.verify.mock.callCount(), 1);
    assert.equal(runtime.destroy.mock.callCount(), 1);
    assert.equal(database.approval.create.mock.calls[0].arguments[0].data.kind, "HANDOFF");
    const transition = database.run.update.mock.calls.at(-1).arguments[0].data;
    assert.deepEqual(transition, { status: "AWAITING_APPROVAL", currentStage: "deliver", leaseOwner: null, leaseExpiresAt: null });
    assert.equal(database.artifact.create.mock.calls[0].arguments[0].data.name, "changes.patch");
    assert.equal(database.artifact.upsert.mock.callCount(), 7);
  });
  it("performs exactly one repair after failed verification", async () => {
    runtime.verify.mock.mockImplementationOnce(async () => ({ passed: false, output: "Failing assertion" }), 0);
    await executeRun(run, "worker-1", signal());
    assert.equal(runtime.verify.mock.callCount(), 2);
    const builds = runtime.runStage.mock.calls.filter((call) => call.arguments[0] === "build");
    assert.equal(builds.length, 2);
    assert.match(builds[1].arguments[1], /Do not remove checks or weaken assertions/);
    assert.match(builds[1].arguments[1], /Failing assertion/);
    assert.equal(runtime.destroy.mock.callCount(), 1);
  });
  it("stops after the repair budget and keeps verification evidence without handoff", async () => {
    runtime.verify.mock.mockImplementation(async () => ({ passed: false, output: "Still failing" }));
    await assert.rejects(executeRun(run, "worker-1", signal()), /did not pass after 1 repair/);
    assert.equal(runtime.verify.mock.callCount(), 2);
    assert.equal(database.approval.create.mock.callCount(), 0);
    assert.equal(runtime.capturePatch.mock.callCount(), 0);
    assert.ok(database.artifact.upsert.mock.calls.some((call) => call.arguments[0].create.name === "verification.txt"));
    assert.equal(runtime.destroy.mock.callCount(), 1);
  });
  it("destroys the sandbox when an agent stage fails", async () => {
    runtime.runStage.mock.mockImplementation(async () => { throw new Error("Model unavailable"); });
    await assert.rejects(executeRun(run, "worker-1", signal()), /Model unavailable/);
    assert.equal(runtime.destroy.mock.callCount(), 1);
    assert.equal(runtime.verify.mock.callCount(), 0);
  });
  it("does not create handoff approvals if patch capture fails", async () => {
    runtime.capturePatch.mock.mockImplementation(async () => { throw new Error("Patch too large"); });
    await assert.rejects(executeRun(run, "worker-1", signal()), /Patch too large/);
    assert.equal(database.approval.create.mock.callCount(), 0);
    assert.equal(runtime.destroy.mock.callCount(), 1);
  });
  it("explicitly records the absence of changes rather than inventing a patch", async () => {
    runtime.capturePatch.mock.mockImplementation(async () => "");
    await executeRun(run, "worker-1", signal());
    assert.equal(database.artifact.create.mock.calls[0].arguments[0].data.content, "No repository changes were produced.");
  });
});
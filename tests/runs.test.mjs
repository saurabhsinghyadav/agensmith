import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { installServerMocks, ownerId, projectId, storedRun, workspaceId } from "./helpers/server.mjs";
import { isTerminal, PIPELINE } from "../src/lib/agensmith/contracts.ts";

const { database, reset } = installServerMocks();
const { cancelRun, createRun, decideApproval, getOwnedRun, listOwnedRuns, serializeRun } = await import("../src/lib/agensmith/runs.ts");
beforeEach(reset);
const input = { workspaceId, projectId, title: "Implement a feature", prompt: "Implement a useful feature with validation." };

describe("pipeline contracts and serialization", () => {
  it("defines the ordered execution pipeline and terminal states", () => {
    assert.deepEqual(PIPELINE.map((stage) => stage.key), ["intake", "plan", "design", "build", "verify", "review", "deliver"]);
    for (const status of ["COMPLETED", "FAILED", "CANCELLED"]) assert.equal(isTerminal(status), true);
    for (const status of ["QUEUED", "RUNNING", "AWAITING_APPROVAL"]) assert.equal(isTerminal(status), false);
  });
  it("serializes dates, omits internal fields and supports summary records", () => {
    const view = serializeRun(storedRun({ stages: [{ key: "intake", position: 0, status: "PENDING" }], artifacts: [{ id: "artifact", name: "Patch", kind: "patch" }] }));
    assert.equal(view.createdAt, "2026-01-01T00:00:00.000Z");
    assert.equal(view.startedAt, null);
    assert.equal(view.stages[0].output, null);
    assert.equal(view.artifacts[0].content, "");
    assert.equal("ownerId" in view, false);
    assert.equal("workspaceId" in view.project, false);
  });
  it("retains older unfinished runs, deduplicates and sorts recent history", async () => {
    const old = storedRun({ id: "old", createdAt: new Date("2025-01-01") });
    const recent = storedRun({ id: "recent" });
    database.run.findMany.mock.mockImplementationOnce(async () => [recent], 0);
    database.run.findMany.mock.mockImplementationOnce(async () => [old, recent], 1);
    assert.deepEqual((await listOwnedRuns(ownerId, workspaceId)).map((run) => run.id), ["recent", "old"]);
    for (const call of database.run.findMany.mock.calls) {
      assert.equal(call.arguments[0].where.ownerId, ownerId);
      assert.deepEqual(call.arguments[0].where.project, { workspaceId });
    }
  });
  it("scopes run lookup to its owner and hides missing runs", async () => {
    await assert.rejects(getOwnedRun("missing", ownerId), { status: 404 });
    assert.deepEqual(database.run.findFirst.mock.calls[0].arguments[0].where, { id: "missing", ownerId });
  });
});

describe("run submission limits and approval gate", () => {
  beforeEach(() => {
    database.project.findFirst.mock.mockImplementation(async () => ({ id: projectId }));
    database.run.count.mock.mockImplementation(async () => 0);
    database.run.create.mock.mockImplementation(async () => storedRun());
  });
  it("creates all stages and an execution approval without starting execution", async () => {
    const run = await createRun(ownerId, input);
    assert.equal(run.status, "AWAITING_APPROVAL");
    const data = database.run.create.mock.calls[0].arguments[0].data;
    assert.equal(data.ownerId, ownerId);
    assert.equal("workspaceId" in data, false);
    assert.deepEqual(data.stages.create, PIPELINE.map((stage, position) => ({ key: stage.key, position })));
    assert.deepEqual(data.approvals.create, { kind: "EXECUTION" });
    assert.deepEqual(database.project.findFirst.mock.calls[0].arguments[0].where, { id: projectId, ownerId, workspaceId, workspace: { ownerId } });
    assert.equal(database.$executeRaw.mock.callCount(), 1);
  });
  it("rejects projects outside the requested owner/workspace", async () => {
    database.project.findFirst.mock.mockImplementation(async () => null);
    await assert.rejects(createRun(ownerId, input), { status: 404 });
    assert.equal(database.run.create.mock.callCount(), 0);
  });
  it("rejects excessive active runs", async () => {
    database.run.count.mock.mockImplementation(async () => 5);
    await assert.rejects(createRun(ownerId, input), { status: 429 });
    assert.equal(database.run.create.mock.callCount(), 0);
  });
  it("rejects excessive hourly submissions", async () => {
    database.run.count.mock.mockImplementationOnce(async () => 0, 0);
    database.run.count.mock.mockImplementationOnce(async () => 20, 1);
    await assert.rejects(createRun(ownerId, input), { status: 429 });
    assert.equal(database.run.create.mock.callCount(), 0);
  });
});

describe("run cancellation", () => {
  it("atomically cancels active work, rejects approvals and skips remaining stages", async () => {
    database.run.findFirst.mock.mockImplementation(async () => storedRun());
    database.run.updateMany.mock.mockImplementation(async () => ({ count: 1 }));
    await cancelRun("run-1", ownerId);
    assert.equal(database.run.updateMany.mock.calls[0].arguments[0].data.status, "CANCELLED");
    assert.equal(database.approval.updateMany.mock.calls[0].arguments[0].data.status, "REJECTED");
    assert.equal(database.stage.updateMany.mock.calls[0].arguments[0].data.status, "SKIPPED");
    assert.equal(database.event.create.mock.callCount(), 1);
  });
  it("refuses to cancel an already-finished run", async () => {
    database.run.findFirst.mock.mockImplementation(async () => storedRun());
    database.run.updateMany.mock.mockImplementation(async () => ({ count: 0 }));
    await assert.rejects(cancelRun("run-1", ownerId), { status: 409 });
    assert.equal(database.approval.updateMany.mock.callCount(), 0);
  });
});

describe("approval transitions", () => {
  beforeEach(() => {
    database.run.findFirst.mock.mockImplementation(async () => storedRun());
    database.approval.findFirst.mock.mockImplementation(async () => ({ id: "approval-1", kind: "EXECUTION" }));
  });
  for (const [kind, decision, status] of [["EXECUTION", "approve", "QUEUED"], ["HANDOFF", "approve", "COMPLETED"], ["EXECUTION", "reject", "CANCELLED"], ["HANDOFF", "reject", "CANCELLED"]]) {
    it(`${decision} ${kind} transitions to ${status}`, async () => {
      database.approval.findFirst.mock.mockImplementation(async () => ({ id: "approval-1", kind }));
      await decideApproval("run-1", ownerId, { approvalId: "approval-1", decision });
      const data = database.run.update.mock.calls[0].arguments[0].data;
      assert.equal(data.status, status);
      assert.equal(data.finishedAt === null, status === "QUEUED");
      assert.equal(database.stage.update.mock.callCount(), status === "COMPLETED" ? 1 : 0);
      assert.equal(database.stage.updateMany.mock.callCount(), decision === "reject" ? 1 : 0);
    });
  }
  it("rejects missing runs, non-pending runs and already-resolved approvals", async () => {
    database.run.findFirst.mock.mockImplementation(async () => null);
    await assert.rejects(decideApproval("run-1", ownerId, { approvalId: "approval-1", decision: "approve" }), { status: 404 });
    database.run.findFirst.mock.mockImplementation(async () => storedRun({ status: "COMPLETED" }));
    await assert.rejects(decideApproval("run-1", ownerId, { approvalId: "approval-1", decision: "approve" }), { status: 409 });
    database.run.findFirst.mock.mockImplementation(async () => storedRun());
    database.approval.findFirst.mock.mockImplementation(async () => null);
    await assert.rejects(decideApproval("run-1", ownerId, { approvalId: "approval-1", decision: "approve" }), { status: 409 });
    assert.equal(database.run.update.mock.callCount(), 0);
  });
});
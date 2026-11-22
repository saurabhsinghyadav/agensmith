import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { installServerMocks } from "./helpers/server.mjs";

const { database, reset } = installServerMocks();
mock.module(new URL("../src/lib/workspace/sandbox.ts", import.meta.url), { namedExports: { redact: (message, limit = 24000) => message.replaceAll("private-secret", "[REDACTED]").slice(0, limit) } });
const { claimRun, failRun, recordEvent, recoverStaleRuns, withLease } = await import("../src/lib/agensmith/run-lifecycle.ts");
beforeEach(reset);

describe("worker lease lifecycle", () => {
  it("refuses an operation after lease loss or cancellation", async () => {
    const operation = mock.fn(async () => "result");
    await assert.rejects(withLease("run-1", "worker-1", operation), /lease lost|cancelled/);
    assert.equal(operation.mock.callCount(), 0);
  });
  it("executes valid lease operations in their locking transaction", async () => {
    database.$queryRaw.mock.mockImplementation(async () => [{ id: "run-1" }]);
    const operation = mock.fn(async (transaction) => { assert.equal(transaction, database); return "result"; });
    assert.equal(await withLease("run-1", "worker-1", operation), "result");
  });
  it("returns null when the queue is empty", async () => {
    assert.equal(await claimRun("worker-1"), null);
    assert.equal(database.$executeRaw.mock.callCount(), 1);
  });
  it("returns a claimed run after acquiring the concurrency lock", async () => {
    const run = { id: "run-1", status: "RUNNING", leaseOwner: "worker-1" };
    database.$queryRaw.mock.mockImplementation(async () => [run]);
    assert.equal(await claimRun("worker-1"), run);
    const query = database.$queryRaw.mock.calls[0].arguments;
    assert.ok(query.includes("worker-1"));
    assert.match(query[0].join(""), /FOR UPDATE SKIP LOCKED/);
  });
  it("redacts recorded events under the active lease", async () => {
    database.$queryRaw.mock.mockImplementation(async () => [{ id: "run-1" }]);
    await recordEvent("run-1", "worker-1", "output", "private-secret result", "build");
    assert.deepEqual(database.event.create.mock.calls[0].arguments[0].data, { runId: "run-1", type: "output", message: "[REDACTED] result", stage: "build" });
  });
  it("marks a failed run and its active stage failed and clears the lease", async () => {
    database.$queryRaw.mock.mockImplementation(async () => [{ id: "run-1" }]);
    await failRun("run-1", "worker-1", "private-secret failure");
    const data = database.run.update.mock.calls[0].arguments[0].data;
    assert.equal(data.status, "FAILED");
    assert.equal(data.error, "[REDACTED] failure");
    assert.equal(data.leaseOwner, null);
    assert.equal(data.leaseExpiresAt, null);
    assert.equal(database.stage.updateMany.mock.calls[0].arguments[0].data.status, "FAILED");
  });
  it("fails stale runs without requeuing partially executed side effects", async () => {
    database.$queryRaw.mock.mockImplementation(async () => [{ id: "run-1" }, { id: "run-2" }]);
    await recoverStaleRuns();
    assert.equal(database.run.update.mock.callCount(), 2);
    for (const call of database.run.update.mock.calls) {
      assert.equal(call.arguments[0].data.status, "FAILED");
      assert.equal(call.arguments[0].data.leaseOwner, null);
    }
    assert.equal(database.event.create.mock.callCount(), 2);
    assert.match(database.event.create.mock.calls[0].arguments[0].data.message, /Automatic replay is disabled/);
  });
});
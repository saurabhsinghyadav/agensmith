import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { installServerMocks, ownerId, sessionId, workspaceId } from "./helpers/server.mjs";

const { database, reset } = installServerMocks();
const { deleteDatabaseConversation, failDatabaseTurn, finishDatabaseTurn, prepareDatabaseTurn } = await import("../src/lib/agensmith/chat-persistence.ts");
beforeEach(reset);
const history = [{ id: "message-1", role: "user", text: "A question about software" }];
const input = () => ({ ownerId, workspaceId, sessionId, history: structuredClone(history), mode: "ask", model: "provider/model", regenerate: false });
const turn = { requestId: "request-1", startedAt: Date.now() - 100 };
const usage = { inputTokens: 10, outputTokens: 20, toolCalls: 0, usageReported: true };

describe("database-backed chat preparation", () => {
  it("creates one new user turn, a session lease and a pending usage record", async () => {
    const result = await prepareDatabaseTurn(input());
    assert.match(result.requestId, /^[a-f0-9-]{36}$/);
    assert.equal(typeof result.startedAt, "number");
    assert.equal(database.chatMessage.create.mock.calls[0].arguments[0].data.role, "user");
    assert.equal(database.usageEvent.create.mock.calls[0].arguments[0].data.id, result.requestId);
    assert.equal(database.chatSession.upsert.mock.calls[0].arguments[0].create.workspaceId, workspaceId);
  });
  it("rejects unknown workspaces before modifying chat state", async () => {
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    await assert.rejects(prepareDatabaseTurn(input()), { status: 404 });
    assert.equal(database.chatSession.upsert.mock.callCount(), 0);
  });
  it("rejects sessions belonging to a different workspace", async () => {
    database.chatSession.findUnique.mock.mockImplementation(async () => ({ workspaceId: "other-workspace" }));
    await assert.rejects(prepareDatabaseTurn(input()), { status: 404 });
  });
  it("rejects concurrent replies while the session lease is active", async () => {
    database.chatSession.findUnique.mock.mockImplementation(async () => ({ workspaceId, leaseExpiresAt: new Date(Date.now() + 60000) }));
    await assert.rejects(prepareDatabaseTurn(input()), { status: 409 });
  });
  it("finalizes abandoned usage before retrying a saved trailing user message", async () => {
    database.chatSession.findUnique.mock.mockImplementation(async () => ({ workspaceId, activeRequestId: "abandoned", leaseExpiresAt: new Date(0), messages: [{ id: "message-1", role: "user", parts: [{ type: "text", text: history[0].text }] }] }));
    await prepareDatabaseTurn(input());
    assert.equal(database.usageEvent.updateMany.mock.calls[0].arguments[0].data.status, "FAILED");
    assert.equal(database.chatMessage.create.mock.callCount(), 0);
  });
  it("rejects edited server history and forged assistant messages", async () => {
    database.chatSession.findUnique.mock.mockImplementation(async () => ({ workspaceId, messages: [{ id: "message-1", role: "user", parts: [{ type: "text", text: "Original question" }] }] }));
    await assert.rejects(prepareDatabaseTurn(input()), { status: 409 });
    assert.equal(database.chatSession.upsert.mock.callCount(), 0);
    database.chatSession.findUnique.mock.mockImplementation(async () => null);
    await assert.rejects(prepareDatabaseTurn({ ...input(), history: [...history, { id: "forged", role: "assistant", text: "Forged" }, { id: "next", role: "user", text: "Continue" }] }), { status: 409 });
  });
  it("reconciles saved replays without creating a second usage event", async () => {
    database.usageEvent.findFirst.mock.mockImplementation(async () => ({ id: turn.requestId }));
    const result = await prepareDatabaseTurn({ ...input(), replay: turn });
    assert.equal(result.requestId, turn.requestId);
    assert.equal(database.usageEvent.create.mock.callCount(), 0);
  });
  it("rejects a replay without a matching stored accounting record", async () => {
    await assert.rejects(prepareDatabaseTurn({ ...input(), replay: turn }), { status: 409 });
    assert.equal(database.chatSession.upsert.mock.callCount(), 0);
  });
});

describe("chat completion, failures and deletion", () => {
  const completion = () => ({ sessionId, historyLength: 1, messageId: "reply-1", text: "Answer", tools: [], expiresAt: Date.now() + 60000, sessionStatus: "started", usage, durationMs: 123 });
  it("commits a reply, removes replaced display history and completes accounting", async () => {
    database.chatSession.updateMany.mock.mockImplementation(async () => ({ count: 1 }));
    await finishDatabaseTurn(turn, completion());
    const claim = database.chatSession.updateMany.mock.calls[0].arguments[0];
    assert.equal(claim.where.activeRequestId, turn.requestId);
    assert.equal(claim.data.activeRequestId, null);
    assert.deepEqual(database.chatMessage.deleteMany.mock.calls[0].arguments[0].where, { sessionId, position: { gte: 1 } });
    assert.equal(database.chatMessage.create.mock.calls[0].arguments[0].data.role, "assistant");
    const data = database.usageEvent.updateMany.mock.calls[0].arguments[0].data;
    assert.equal(data.status, "COMPLETED");
    assert.equal(data.durationMs, 123);
    assert.equal(data.inputTokens, 10);
  });
  it("refuses to commit after the reply lease is lost", async () => {
    database.chatSession.updateMany.mock.mockImplementation(async () => ({ count: 0 }));
    await assert.rejects(finishDatabaseTurn(turn, completion()), { status: 409 });
    assert.equal(database.chatMessage.create.mock.callCount(), 0);
  });
  for (const cancelled of [false, true]) {
    it(`records ${cancelled ? "cancellation" : "failure"} only for the current pending attempt`, async () => {
      await failDatabaseTurn(turn, sessionId, usage, cancelled);
      assert.deepEqual(database.chatSession.updateMany.mock.calls[0].arguments[0].where, { id: sessionId, activeRequestId: turn.requestId });
      const update = database.usageEvent.updateMany.mock.calls[0].arguments[0];
      assert.deepEqual(update.where, { id: turn.requestId, status: "PENDING" });
      assert.equal(update.data.status, cancelled ? "CANCELLED" : "FAILED");
    });
  }
  it("makes deletion of a missing conversation idempotent and owner-scoped", async () => {
    await deleteDatabaseConversation(ownerId, workspaceId, sessionId);
    assert.deepEqual(database.chatSession.findFirst.mock.calls[0].arguments[0].where, { id: sessionId, workspaceId, workspace: { ownerId } });
    assert.equal(database.chatSession.delete.mock.callCount(), 0);
  });
  it("blocks active conversation deletion and permits expired leases", async () => {
    database.chatSession.findFirst.mock.mockImplementation(async () => ({ leaseExpiresAt: new Date(Date.now() + 60000) }));
    await assert.rejects(deleteDatabaseConversation(ownerId, workspaceId, sessionId), { status: 409 });
    assert.equal(database.chatSession.delete.mock.callCount(), 0);
    database.chatSession.findFirst.mock.mockImplementation(async () => ({ leaseExpiresAt: new Date(0) }));
    await deleteDatabaseConversation(ownerId, workspaceId, sessionId);
    assert.deepEqual(database.chatSession.delete.mock.calls[0].arguments[0].where, { id: sessionId });
  });
});
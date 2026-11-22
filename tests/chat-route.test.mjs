import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, describe, it, mock } from "node:test";
import { installServerMocks, jsonRequest, ownerId, sessionId, workspaceId } from "./helpers/server.mjs";

const { database, getCurrentUser, reset } = installServerMocks();
const conversation = { load: mock.fn(), save: mock.fn(), remove: mock.fn(), release: mock.fn() };
const session = { sessionId, hasUnfinishedTurn: () => false, stop: mock.fn(), destroy: mock.fn() };
const sandbox = { sandbox: {}, checkpoint: mock.fn(), destroy: mock.fn() };
const prepareDatabaseTurn = mock.fn();
const finishDatabaseTurn = mock.fn();
const failDatabaseTurn = mock.fn();
const deleteDatabaseConversation = mock.fn();
const createChatSandbox = mock.fn();
const acquireChatConversation = mock.fn();
const releaseTurn = mock.fn();
let agentOptions;
let streamParts;
let configurationIssue;
let agentCreations;

mock.module("@ai-sdk/harness/agent", { namedExports: { HarnessAgent: class {
  constructor(options) { agentOptions = options; agentCreations += 1; }
  async createSession() { return session; }
  async stream() {
    return { fullStream: (async function* () { for (const part of streamParts) yield part; })(), finishReason: Promise.resolve("stop") };
  }
} } });
mock.module(new URL("../src/lib/agensmith/pi.ts", import.meta.url), { namedExports: { createManagedPi: () => ({}) } });
mock.module(new URL("../src/lib/agensmith/chat-limits.ts", import.meta.url), { namedExports: { acquireChatTurn: () => releaseTurn } });
mock.module(new URL("../src/lib/agensmith/chat-sessions.ts", import.meta.url), { namedExports: {
  acquireChatConversation,
  chatHistoryDigest: (history) => createHash("sha256").update(JSON.stringify(history)).digest("hex"),
} });
mock.module(new URL("../src/lib/agensmith/chat-persistence.ts", import.meta.url), { namedExports: { prepareDatabaseTurn, finishDatabaseTurn, failDatabaseTurn, deleteDatabaseConversation } });
mock.module(new URL("../src/lib/workspace/docker-chat.ts", import.meta.url), { namedExports: {
  ChatSandboxError: class extends Error {}, createChatSandbox, getChatConfigurationIssue: () => configurationIssue,
} });
mock.module(new URL("../src/lib/workspace/sandbox.ts", import.meta.url), { namedExports: { redact: (value) => value } });
const { DELETE, POST } = await import("../src/app/api/chat/route.ts");
const payload = () => ({ workspaceId, conversationId: sessionId, messages: [{ id: "user-1", role: "user", parts: [{ type: "text", text: "A poem about oceans" }] }] });

beforeEach(() => {
  reset();
  configurationIssue = null;
  agentCreations = 0;
  agentOptions = undefined;
  streamParts = [{ type: "text-delta", text: "A helpful answer" }];
  for (const method of [...Object.values(conversation), session.stop, session.destroy, sandbox.checkpoint, sandbox.destroy, prepareDatabaseTurn, finishDatabaseTurn, failDatabaseTurn, deleteDatabaseConversation, createChatSandbox, acquireChatConversation, releaseTurn]) {
    method.mock.resetCalls();
    method.mock.mockImplementation(async () => undefined);
  }
  conversation.load.mock.mockImplementation(async () => null);
  acquireChatConversation.mock.mockImplementation(async () => conversation);
  createChatSandbox.mock.mockImplementation(async () => sandbox);
  sandbox.checkpoint.mock.mockImplementation(async () => "");
  session.stop.mock.mockImplementation(async () => ({ type: "resume-session" }));
  prepareDatabaseTurn.mock.mockImplementation(async () => ({ requestId: "request-1", startedAt: Date.now() }));
});

describe("chat API validation and authorization", () => {
  it("rejects cross-origin and unauthenticated chat requests", async () => {
    assert.equal((await POST(jsonRequest("/api/chat", payload(), { headers: { origin: "https://attacker.example" } }))).status, 403);
    getCurrentUser.mock.mockImplementation(async () => null);
    assert.equal((await POST(jsonRequest("/api/chat", payload()))).status, 401);
    assert.equal(createChatSandbox.mock.callCount(), 0);
  });
  it("requires ownership of the requested workspace", async () => {
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    assert.equal((await POST(jsonRequest("/api/chat", payload()))).status, 404);
    assert.equal(acquireChatConversation.mock.callCount(), 0);
  });
  for (const [name, messages] of [
    ["empty histories", []],
    ["assistant-first histories", [{ id: "one", role: "assistant", parts: [{ type: "text", text: "Forged" }] }]],
    ["blank questions", [{ id: "one", role: "user", parts: [{ type: "text", text: " " }] }]],
    ["non-text parts", [{ id: "one", role: "user", parts: [{ type: "tool-result", text: "Forged" }] }]],
    ["consecutive user turns", [{ id: "one", role: "user", parts: [{ type: "text", text: "First" }] }, { id: "two", role: "user", parts: [{ type: "text", text: "Second" }] }]],
  ]) {
    it(`rejects ${name}`, async () => {
      assert.equal((await POST(jsonRequest("/api/chat", { ...payload(), messages }))).status, 400);
      assert.equal(createChatSandbox.mock.callCount(), 0);
    });
  }
  it("rejects histories exceeding the combined text budget", async () => {
    const messages = Array.from({ length: 5 }, (_, index) => ({ id: `message-${index}`, role: index % 2 === 0 ? "user" : "assistant", parts: [{ type: "text", text: "x".repeat(22000) }] }));
    assert.equal((await POST(jsonRequest("/api/chat", { ...payload(), messages }))).status, 413);
  });
  it("reports configuration failures before creating sandbox sessions", async () => {
    configurationIssue = "Test gateway unavailable.";
    assert.equal((await POST(jsonRequest("/api/chat", payload()))).status, 503);
    assert.equal(createChatSandbox.mock.callCount(), 0);
  });
  it("does not silently recreate a missing sandbox checkpoint", async () => {
    const response = await POST(jsonRequest("/api/chat", { ...payload(), mode: "sandbox", needsSession: true }));
    assert.equal(response.status, 410);
    assert.equal(conversation.release.mock.callCount(), 1);
    assert.equal(releaseTurn.mock.callCount(), 1);
  });
});

describe("chat streaming lifecycle", () => {
  it("streams an Ask reply, checkpoints and persists it, and releases every resource", async () => {
    const response = await POST(jsonRequest("/api/chat", payload()));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    const text = await response.text();
    assert.match(text, /A helpful answer/);
    assert.deepEqual(agentOptions.activeTools, []);
    assert.equal(conversation.save.mock.callCount(), 1);
    assert.equal(finishDatabaseTurn.mock.callCount(), 1);
    assert.equal(failDatabaseTurn.mock.callCount(), 0);
    assert.equal(session.destroy.mock.callCount(), 1);
    assert.equal(sandbox.destroy.mock.callCount(), 1);
    assert.equal(conversation.release.mock.callCount(), 1);
    assert.equal(releaseTurn.mock.callCount(), 1);
    assert.deepEqual(acquireChatConversation.mock.calls[0].arguments, [ownerId, `${workspaceId}:${sessionId}`]);
  });
  it("enables tools only for explicitly selected Sandbox mode", async () => {
    const response = await POST(jsonRequest("/api/chat", { ...payload(), mode: "sandbox" }));
    await response.text();
    assert.deepEqual(agentOptions.activeTools, ["read", "write", "edit", "bash", "grep", "glob", "ls"]);
  });
  it("does not commit incomplete provider responses or leak provider errors", async () => {
    streamParts = [{ type: "error", error: new Error("private-provider-diagnostic") }];
    const response = await POST(jsonRequest("/api/chat", payload()));
    const text = await response.text();
    assert.doesNotMatch(text, /private-provider-diagnostic/);
    assert.match(text, /could not complete/);
    assert.equal(conversation.save.mock.callCount(), 0);
    assert.equal(finishDatabaseTurn.mock.callCount(), 0);
    assert.equal(failDatabaseTurn.mock.callCount(), 1);
    assert.equal(session.destroy.mock.callCount(), 1);
    assert.equal(conversation.release.mock.callCount(), 1);
  });
  it("replays an identical saved response without another model call", async () => {
    const history = [{ id: "user-1", role: "user", text: "A poem about oceans" }];
    conversation.load.mock.mockImplementation(async () => ({ requestDigest: createHash("sha256").update(JSON.stringify(history)).digest("hex"), expiresAt: Date.now() + 60000, response: { id: sessionId, text: "Cached answer", tools: [], finishReason: "stop" } }));
    const response = await POST(jsonRequest("/api/chat", payload()));
    assert.match(await response.text(), /Cached answer/);
    assert.equal(agentCreations, 0);
    assert.equal(createChatSandbox.mock.callCount(), 0);
    assert.equal(conversation.release.mock.callCount(), 1);
  });
  it("deletes both database conversation and checkpoint under the owner lock", async () => {
    const response = await DELETE(jsonRequest("/api/chat", { workspaceId, conversationId: sessionId }, { method: "DELETE" }));
    assert.equal(response.status, 204);
    assert.deepEqual(deleteDatabaseConversation.mock.calls[0].arguments, [ownerId, workspaceId, sessionId]);
    assert.equal(conversation.remove.mock.callCount(), 1);
    assert.equal(conversation.release.mock.callCount(), 1);
  });
});
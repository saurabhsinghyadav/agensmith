import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import config from "../agensmith.config.ts";
import { installServerMocks } from "./helpers/server.mjs";

installServerMocks();
const { acquireChatConversation, chatHistoryDigest } = await import("../src/lib/agensmith/chat-sessions.ts");
let root;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const conversationId = "conversation-1";
const ownerId = "owner-1";
const pathFor = (owner = ownerId, conversation = conversationId) => join(root, hash(owner), `${hash(conversation)}.json`);
const state = () => ({
  version: 1, conversationId, expiresAt: Date.now() + 60000, requestDigest: "a".repeat(64),
  current: { sessionId: randomUUID(), state: { type: "resume-session" }, workspace: "", historyDigest: "b".repeat(64) },
  previous: null, response: { id: randomUUID(), text: "Saved answer", tools: [], finishReason: "stop" },
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agensmith-tests-"));
  await chmod(root, 0o700);
  config.ai.chat.sessions.directory = root;
  config.ai.chat.sessions.maxPerOwner = 20;
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function withConversation(operation, owner = ownerId, conversation = conversationId) {
  const lease = await acquireChatConversation(owner, conversation);
  try { return await operation(lease); } finally { await lease.release(); }
}

describe("durable chat checkpoints", () => {
  it("produces stable, order-sensitive history digests", () => {
    const messages = [{ id: "one", role: "user", text: "Question" }, { id: "two", role: "assistant", text: "Answer" }];
    assert.match(chatHistoryDigest(messages), /^[a-f0-9]{64}$/);
    assert.equal(chatHistoryDigest(messages), chatHistoryDigest(structuredClone(messages)));
    assert.notEqual(chatHistoryDigest(messages), chatHistoryDigest([...messages].reverse()));
  });
  it("loads missing checkpoints as null and round-trips a saved state", async () => {
    const saved = state();
    await withConversation(async (lease) => { assert.equal(await lease.load(), null); await lease.save(saved); });
    await withConversation(async (lease) => assert.deepEqual(await lease.load(), saved));
    const files = await readdir(join(root, hash(ownerId)));
    assert.deepEqual(files, [`${hash(conversationId)}.json`]);
    if (process.platform !== "win32") assert.equal((await lstat(pathFor())).mode & 0o777, 0o600);
  });
  it("serializes all conversations for one owner but not different owners", async () => {
    await withConversation(async () => {
      await assert.rejects(acquireChatConversation(ownerId, "other-conversation"), { status: 409 });
      await withConversation(async (lease) => assert.equal(await lease.load(), null), "another-owner");
    });
    await withConversation(async (lease) => assert.equal(await lease.load(), null));
  });
  it("isolates owner data and hashes user-supplied path fragments", async () => {
    await withConversation((lease) => lease.save(state()));
    await withConversation(async (lease) => assert.equal(await lease.load(), null), "another-owner");
    await withConversation(async (lease) => assert.equal(await lease.load(), null), "../../outside", "../../private");
    assert.equal((await readdir(root)).every((name) => /^[a-f0-9]{64}$/.test(name)), true);
  });
  it("removes expired checkpoints and reports session expiry", async () => {
    await withConversation((lease) => lease.save({ ...state(), expiresAt: Date.now() - 1 }));
    await withConversation(async (lease) => { await assert.rejects(lease.load(), { status: 410 }); });
    await assert.rejects(readFile(pathFor()), { code: "ENOENT" });
  });
  it("rejects incompatible checkpoints and conversation mismatches", async () => {
    await withConversation((lease) => lease.save(state()));
    await writeFile(pathFor(), JSON.stringify({ ...state(), conversationId: "another" }));
    await withConversation(async (lease) => { await assert.rejects(lease.load(), { status: 503 }); });
    await writeFile(pathFor(), JSON.stringify({ version: 999 }));
    await withConversation(async (lease) => { await assert.rejects(lease.load(), { status: 503 }); });
  });
  it("supports idempotent deletion", async () => {
    await withConversation(async (lease) => { await lease.save(state()); await lease.remove(); await lease.remove(); assert.equal(await lease.load(), null); });
  });
  it("enforces per-owner session quotas without blocking existing sessions", async () => {
    config.ai.chat.sessions.maxPerOwner = 1;
    await withConversation((lease) => lease.save(state()));
    await withConversation(async (lease) => { await assert.rejects(lease.load(), { status: 429 }); }, ownerId, "new-conversation");
    await withConversation(async (lease) => assert.equal((await lease.load()).response.text, "Saved answer"));
  });
  it("rejects public checkpoint directories on Unix", { skip: process.platform === "win32" }, async () => {
    await chmod(root, 0o755);
    await assert.rejects(acquireChatConversation(ownerId, conversationId), { status: 503 });
  });
  it("rejects a symlinked owner directory", { skip: process.platform === "win32" }, async () => {
    const destination = join(root, "target");
    await mkdir(destination, { mode: 0o700 });
    await symlink(destination, join(root, hash(ownerId)));
    await assert.rejects(acquireChatConversation(ownerId, conversationId), { status: 503 });
  });
});
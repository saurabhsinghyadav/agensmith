import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import config from "../agensmith.config.ts";
import { installServerMocks } from "./helpers/server.mjs";

installServerMocks();
const { acquireChatTurn } = await import("../src/lib/agensmith/chat-limits.ts");
beforeEach(() => globalThis.agenSmithChatWindows.clear());

describe("chat backpressure", () => {
  it("blocks simultaneous turns for one owner and releases the lock", () => {
    const release = acquireChatTurn("owner-1");
    assert.throws(() => acquireChatTurn("owner-1"), { status: 429 });
    release();
    const nextRelease = acquireChatTurn("owner-1");
    nextRelease();
    nextRelease();
  });
  it("allows different owners to chat independently", () => {
    const first = acquireChatTurn("owner-1");
    const second = acquireChatTurn("owner-2");
    first();
    second();
  });
  it("enforces the per-minute quota and resets it after expiry", (context) => {
    let now = 100000;
    context.mock.method(Date, "now", () => now);
    for (let index = 0; index < config.ai.chat.requestsPerMinute; index++) acquireChatTurn("owner-1")();
    assert.throws(() => acquireChatTurn("owner-1"), { status: 429 });
    now += 60000;
    acquireChatTurn("owner-1")();
  });
  it("does not expire a still-active stream", (context) => {
    let now = 100000;
    context.mock.method(Date, "now", () => now);
    const release = acquireChatTurn("owner-1");
    now += 120000;
    assert.throws(() => acquireChatTurn("owner-1"), { status: 429 });
    release();
    acquireChatTurn("owner-1")();
  });
  it("bounds process-wide state and prunes expired inactive owners", (context) => {
    let now = 100000;
    context.mock.method(Date, "now", () => now);
    for (let index = 0; index < 2000; index++) acquireChatTurn(`owner-${index}`)();
    assert.throws(() => acquireChatTurn("overflow"), { status: 503 });
    now += 60000;
    acquireChatTurn("new-owner")();
    assert.equal(globalThis.agenSmithChatWindows.size, 1);
  });
});
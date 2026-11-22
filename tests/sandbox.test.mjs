import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import config from "../agensmith.config.ts";

const createSession = mock.fn(async (options) => options);
mock.module("@ai-sdk/sandbox-vercel", { namedExports: { createVercelNetworkSandboxSession: createSession } });
const { assertRuntimeConfigured, createRunSandbox, getRuntimeConfigurationIssue, redact, shellQuote } = await import("../src/lib/workspace/sandbox.ts");
beforeEach(() => {
  config.ai.gateway.apiKey = "";
  config.sandbox.enabled = false;
  config.sandbox.token = "";
  config.sandbox.teamId = "";
  config.sandbox.projectId = "";
  config.sandbox.oidcToken = "";
  createSession.mock.resetCalls();
});

describe("sandbox configuration and isolation", () => {
  it("fails closed when gateway, enablement or credentials are missing", () => {
    assert.match(getRuntimeConfigurationIssue(), /LITELLM_API_KEY/);
    config.ai.gateway.apiKey = "test-virtual-key";
    assert.match(getRuntimeConfigurationIssue(), /SANDBOX_ENABLED/);
    config.sandbox.enabled = true;
    assert.match(getRuntimeConfigurationIssue(), /credentials/);
    assert.throws(assertRuntimeConfigured, /credentials/);
    assert.equal(createSession.mock.callCount(), 0);
  });
  it("accepts either OIDC or the complete token/team/project tuple", () => {
    config.ai.gateway.apiKey = "test-virtual-key";
    config.sandbox.enabled = true;
    config.sandbox.oidcToken = "test-oidc-token";
    assert.equal(getRuntimeConfigurationIssue(), null);
    config.sandbox.oidcToken = "";
    Object.assign(config.sandbox, { token: "test-token", teamId: "team", projectId: "project" });
    assert.equal(getRuntimeConfigurationIssue(), null);
  });
  it("uses allowlisted checkout hosts for runs and no network for chat", async () => {
    config.ai.gateway.apiKey = "test-virtual-key";
    Object.assign(config.sandbox, { enabled: true, token: "test-token", teamId: "team", projectId: "project" });
    const signal = new AbortController().signal;
    await createRunSandbox(signal);
    const runOptions = createSession.mock.calls[0].arguments[0];
    assert.deepEqual(runOptions.networkPolicy, { allow: ["github.com"] });
    assert.equal(runOptions.abortSignal, signal);
    assert.equal(runOptions.timeout, config.pipeline.maxRunMs);
    assert.equal(runOptions.token, "test-token");
    await createRunSandbox(signal, "chat");
    const chatOptions = createSession.mock.calls[1].arguments[0];
    assert.deepEqual(chatOptions.networkPolicy, { allow: [] });
    assert.equal(chatOptions.timeout, config.ai.chat.timeoutMs);
  });
});

describe("shell quoting and secret redaction", () => {
  it("quotes empty strings, shell syntax and embedded single quotes", () => {
    assert.equal(shellQuote(""), "''");
    assert.equal(shellQuote("$(whoami); rm -rf /"), "'$(whoami); rm -rf /'");
    assert.equal(shellQuote("it's safe"), "'it'\\''s safe'");
  });
  it("redacts every occurrence of secrets before applying the output limit", (context) => {
    const previous = process.env.TEST_API_KEY;
    process.env.TEST_API_KEY = "offline-test-secret-123";
    context.after(() => { if (previous === undefined) delete process.env.TEST_API_KEY; else process.env.TEST_API_KEY = previous; });
    assert.equal(redact("offline-test-secret-123 / offline-test-secret-123"), "[REDACTED] / [REDACTED]");
    assert.equal(redact("offline-test-secret-123 trailing", 10), "[REDACTED]");
    assert.equal(redact("ordinary output", 8), "ordinary");
  });
});
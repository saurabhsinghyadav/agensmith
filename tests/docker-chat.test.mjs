import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { beforeEach, describe, it, mock } from "node:test";
import config from "../agensmith.config.ts";

let responder;
const invocations = [];
const spawn = mock.fn((executable, args, options) => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = new EventEmitter();
  child.kill = mock.fn();
  child.stdin.end = (input) => {
    invocations.push({ executable, args, options, input, child });
    queueMicrotask(() => {
      const response = responder(args, input);
      if (response.error) { child.emit("error", response.error); return; }
      if (response.stdout) child.stdout.emit("data", Buffer.from(response.stdout));
      if (response.stderr) child.stderr.emit("data", Buffer.from(response.stderr));
      child.emit("close", response.exitCode ?? 0);
    });
  };
  return child;
});
mock.module("node:child_process", { namedExports: { spawn } });
const { ChatSandboxError, createChatSandbox, getChatConfigurationIssue } = await import("../src/lib/workspace/docker-chat.ts");
beforeEach(() => {
  invocations.length = 0;
  spawn.mock.resetCalls();
  responder = () => ({ stdout: "container-id" });
  config.ai.gateway.apiKey = "";
});

async function withSandbox(operation, workspace) {
  const container = await createChatSandbox(new AbortController().signal, workspace);
  try { await operation(container); } finally { await container.destroy(); }
}

describe("Docker chat adapter without a Docker daemon", () => {
  it("requires only the proxy key for chat model configuration", () => {
    assert.match(getChatConfigurationIssue(), /LITELLM_API_KEY/);
    config.ai.gateway.apiKey = "offline-key";
    assert.equal(getChatConfigurationIssue(), null);
  });
  it("creates an unprivileged resource-limited container without network or host mounts", async () => {
    await withSandbox(async () => {
      const { executable, args, options } = invocations[0];
      assert.equal(executable, "docker");
      assert.equal(options.shell, false);
      for (const flag of ["--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges:true", "--user=1000:1000", "--memory=256m", "--pids-limit=64", "--pull=never"]) assert.ok(args.includes(flag));
      assert.equal(args.some((argument) => /^(?:--volume|--mount|-v)$/.test(argument)), false);
      assert.equal(args.includes("--privileged"), false);
    });
  });
  it("passes Linux commands as arguments, never through the host shell", async () => {
    await withSandbox(async ({ sandbox }) => {
      responder = () => ({ stdout: "result", stderr: "diagnostic", exitCode: 3 });
      const result = await sandbox.run({ command: "printf '%s' '$HOME; whoami'", workingDirectory: "/workspace/with spaces", env: { EXAMPLE: "a;b" } });
      assert.deepEqual(result, { stdout: "result", stderr: "diagnostic", exitCode: 3 });
      const invocation = invocations.at(-1);
      assert.equal(invocation.options.shell, false);
      assert.ok(invocation.args.includes("EXAMPLE=a;b"));
      assert.equal(invocation.args.at(-2), "/workspace/with spaces");
      assert.equal(invocation.args.at(-1), "printf '%s' '$HOME; whoami'");
      await assert.rejects(sandbox.run({ command: "true", env: { "BAD;NAME": "value" } }), /Invalid sandbox environment/);
    });
  });
  it("transfers file paths and binary contents over stdin as JSON/base64", async () => {
    await withSandbox(async ({ sandbox }) => {
      responder = () => ({ stdout: "true" });
      const path = "file';$(whoami).txt";
      await sandbox.writeTextFile({ path, content: "héllo" });
      const invocation = invocations.at(-1);
      assert.deepEqual(JSON.parse(invocation.input), { path, content: Buffer.from("héllo").toString("base64") });
      assert.equal(invocation.args.includes(path), false);
      responder = () => ({ stdout: JSON.stringify(Buffer.from("first\nsecond\nthird").toString("base64")) });
      assert.equal(await sandbox.readTextFile({ path, startLine: 2, endLine: 2 }), "second");
      responder = () => ({ stdout: "null" });
      assert.equal(await sandbox.readBinaryFile({ path: "missing" }), null);
    });
  });
  it("supports stat, directory listing and deletion through bounded file operations", async () => {
    await withSandbox(async ({ sandbox }) => {
      responder = () => ({ stdout: JSON.stringify({ type: "file", size: 12 }) });
      assert.deepEqual(await sandbox.stat({ path: "file.txt" }), { type: "file", size: 12 });
      responder = () => ({ stdout: JSON.stringify([{ name: "file.txt", type: "file" }]) });
      assert.equal((await sandbox.listDirectory({ path: "." }))[0].name, "file.txt");
      responder = () => ({ stdout: "false" });
      assert.equal(await sandbox.deleteFile({ path: "missing" }), false);
      await assert.rejects(sandbox.spawn({ command: "background" }), /Background processes/);
    });
  });
  it("restores and checkpoints workspaces only inside the container", async () => {
    await withSandbox(async (container) => {
      const restoration = invocations.find((invocation) => invocation.args.includes("restore"));
      assert.equal(restoration.input, "saved-base64-archive");
      responder = () => ({ stdout: "checkpoint-base64-archive" });
      assert.equal(await container.checkpoint(), "checkpoint-base64-archive");
      assert.ok(invocations.at(-1).args.includes("save"));
    }, "saved-base64-archive");
  });
  it("hides Docker startup errors and cleans up partially created containers", async () => {
    responder = (args) => args[0] === "run" ? { exitCode: 1, stderr: "private-daemon-details" } : {};
    await assert.rejects(createChatSandbox(new AbortController().signal), (error) => error instanceof ChatSandboxError && !error.message.includes("private-daemon-details"));
    assert.equal(invocations.filter((invocation) => invocation.args[0] === "rm").length, 1);
  });
  it("cleans up failed checkpoint restorations and preserves safe diagnostics", async () => {
    responder = (args) => args.includes("restore") ? { exitCode: 1 } : {};
    await assert.rejects(createChatSandbox(new AbortController().signal, "saved-archive"), /could not be restored/);
    assert.equal(invocations.filter((invocation) => invocation.args[0] === "rm").length, 1);
  });
  it("rejects oversized command output and destroys the remote container", async () => {
    await withSandbox(async ({ sandbox }) => {
      responder = (args) => args[0] === "exec" ? { stdout: "x".repeat(config.ai.chat.docker.maxOutputBytes + 1) } : {};
      await assert.rejects(sandbox.run({ command: "large-output" }), /output limit/);
      const command = invocations.find((invocation) => invocation.args[0] === "exec");
      assert.equal(command.child.kill.mock.callCount(), 1);
      assert.equal(invocations.filter((invocation) => invocation.args[0] === "rm").length, 1);
    });
  });
  it("makes cleanup idempotent and rejects commands after destruction", async () => {
    const container = await createChatSandbox(new AbortController().signal);
    await container.destroy();
    await container.destroy();
    assert.equal(invocations.filter((invocation) => invocation.args[0] === "rm").length, 1);
    await assert.rejects(container.sandbox.run({ command: "true" }), /has ended/);
  });
});
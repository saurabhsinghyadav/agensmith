import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { HarnessAgent } from "@ai-sdk/harness/agent";
import config from "../../../agensmith.config";

type SandboxSession = NonNullable<NonNullable<Parameters<HarnessAgent["createSession"]>[0]>["sandboxSession"]>;
type CommandResult = { exitCode: number; stdout: string; stderr: string };

// Only this setup error is safe to show to the browser; raw Docker errors stay private.
export class ChatSandboxError extends Error {}

// This program only runs inside the container. File contents travel over stdin,
// not shell interpolation or command-line arguments (including on Windows).
const fileProgram = `
const fs = require('node:fs/promises');
const path = require('node:path');
(async () => {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const options = JSON.parse(input);
  const target = path.resolve('/workspace', options.path);
  const allowed = ['/workspace', '/home/node', '/tmp'];
  if (!allowed.some(root => target === root || target.startsWith(root + '/'))) throw new Error('Path outside writable sandbox roots');
  let result;
  try {
    switch (process.argv[1]) {
      case 'read': result = (await fs.readFile(target)).toString('base64'); break;
      case 'write':
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, Buffer.from(options.content, 'base64'));
        result = true;
        break;
      case 'stat': {
        const entry = await fs.stat(target);
        result = { type: entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other', size: entry.size };
        break;
      }
      case 'list':
        result = (await fs.readdir(target, { withFileTypes: true })).map(entry => ({ name: entry.name, type: entry.isSymbolicLink() ? 'symlink' : entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other' }));
        break;
      case 'delete': await fs.unlink(target); result = true; break;
      default: throw new Error('Unsupported sandbox file operation');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    result = process.argv[1] === 'delete' ? false : null;
  }
  process.stdout.write(JSON.stringify(result));
})().catch(() => { process.stderr.write('Sandbox file operation failed'); process.exitCode = 1; });
`;

// Archives are created and extracted ONLY inside the unprivileged container.
// Keep them uncompressed so the byte cap also bounds extraction size.
const checkpointProgram = `
const { spawnSync } = require('node:child_process');
const limit = Number(process.argv[2]);
if (process.argv[1] === 'save') {
  const result = spawnSync('tar', ['-cf', '-', '-C', '/', 'workspace'], { maxBuffer: limit + 1 });
  if (result.error || result.status !== 0 || result.stdout.length > limit) process.exit(1);
  process.stdout.write(result.stdout.toString('base64'));
} else {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => {
    const archive = Buffer.from(input, 'base64');
    if (archive.length > limit) process.exit(1);
    const result = spawnSync('tar', ['-xf', '-', '--no-same-owner', '--no-same-permissions', '-C', '/'], { input: archive, maxBuffer: 65536 });
    if (result.error || result.status !== 0) process.exit(1);
  });
}
`;

function dockerCommand(args: string[], options: { signal?: AbortSignal; input?: string; timeoutMs?: number; maxOutputBytes?: number } = {}): Promise<CommandResult> {
  const signal = AbortSignal.any([AbortSignal.timeout(options.timeoutMs ?? config.ai.chat.docker.commandTimeoutMs), ...(options.signal ? [options.signal] : [])]);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // Never invoke the host shell. Docker executes Linux commands on both platforms.
    const child = spawn("docker", args, { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], signal });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    let overflow = false;
    const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > (options.maxOutputBytes ?? config.ai.chat.docker.maxOutputBytes)) {
        overflow = true;
        child.kill();
        return;
      }
      chunks.push(chunk);
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    child.once("error", reject);
    child.stdin.on("error", () => { /* A failed Docker command may close stdin early. */ });
    child.once("close", (code) => {
      if (overflow) reject(new Error("Sandbox command output limit exceeded."));
      else if (signal.aborted) reject(signal.reason);
      else resolve({ exitCode: code ?? 1, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
    });
    child.stdin.end(options.input);
  });
}

export function getChatConfigurationIssue() {
  if (!config.ai.gateway.apiKey) return "Set LITELLM_API_KEY to a budget-limited proxy key. Configure OpenRouter on your LiteLLM service, not in the browser.";
  return null;
}

export async function createChatSandbox(signal: AbortSignal, workspace?: string) {
  const name = `agensmith-chat-${randomUUID()}`;
  let destruction: Promise<void> | undefined;
  const destroy = () => {
    // A fresh signal allows cleanup even after the request was cancelled.
    destruction ??= dockerCommand(["rm", "--force", name], { timeoutMs: 10000 }).then(() => {}, () => {
      console.warn("[agensmith] Chat container cleanup unavailable; its lifetime limit will remove it.");
    });
    return destruction;
  };
  const removeOnAbort = () => { void destroy(); };
  try {
    const result = await dockerCommand([
      "run", "--detach", "--rm", "--pull=never", "--name", name,
      "--label", "app=agensmith-chat", "--network=none", "--read-only",
      "--cap-drop=ALL", "--security-opt=no-new-privileges:true", "--user=1000:1000",
      "--pids-limit=64", "--memory=256m", "--cpus=1",
      "--tmpfs", "/workspace:rw,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=0700",
      "--tmpfs", "/home/node:rw,nosuid,nodev,size=16m,uid=1000,gid=1000,mode=0700",
      "--tmpfs", "/tmp:rw,nosuid,nodev,size=16m,uid=1000,gid=1000,mode=1777",
      "--env", "HOME=/home/node", "--workdir", "/workspace",
      config.ai.chat.docker.image, "sh", "-c", `sleep ${Math.ceil(config.ai.chat.timeoutMs / 1000) + 30}`,
    ], { signal });
    if (result.exitCode !== 0) throw new Error("Docker could not start the chat sandbox.");
    signal.throwIfAborted();
    signal.addEventListener("abort", removeOnAbort, { once: true });
  } catch {
    await destroy();
    throw new ChatSandboxError("Chat needs Docker Desktop running in Linux-container mode and the configured image pulled. Run docker pull " + config.ai.chat.docker.image + ". No Vercel or Supabase credentials are needed.");
  }

  const execute = async (args: string[], abortSignal?: AbortSignal, input?: string, maxOutputBytes?: number) => {
    if (destruction) throw new Error("Chat sandbox has ended.");
    const combinedSignal = AbortSignal.any([signal, ...(abortSignal ? [abortSignal] : [])]);
    try {
      return await dockerCommand(["exec", "--interactive", name, ...args], { signal: combinedSignal, input, maxOutputBytes });
    } catch (error) {
      // Killing a Docker CLI client alone does not kill the remote process.
      await destroy();
      throw error;
    }
  };
  if (workspace) {
    try {
      const result = await execute(["node", "-e", checkpointProgram, "restore", String(config.ai.chat.sessions.maxWorkspaceBytes)], signal, workspace);
      if (result.exitCode !== 0) throw new Error("Workspace restore failed.");
    } catch {
      await destroy();
      throw new ChatSandboxError("The saved sandbox workspace could not be restored. Start a new chat; the previous checkpoint was not changed.");
    }
  }
  const fileOperation = async <Result>(operation: string, options: { path: string; abortSignal?: AbortSignal; content?: string }): Promise<Result> => {
    const result = await execute(["node", "-e", fileProgram, operation], options.abortSignal, JSON.stringify({ path: options.path, content: options.content }));
    if (result.exitCode !== 0) throw new Error("Sandbox file operation failed.");
    return JSON.parse(result.stdout) as Result;
  };
  const readBinaryFile: SandboxSession["readBinaryFile"] = async (options) => {
    const content = await fileOperation<string | null>("read", options);
    return content === null ? null : new Uint8Array(Buffer.from(content, "base64"));
  };
  const writeBinaryFile: SandboxSession["writeBinaryFile"] = async (options) => {
    await fileOperation("write", { ...options, content: Buffer.from(options.content).toString("base64") });
  };
  const sandbox: SandboxSession = {
    description: "Isolated Linux chat sandbox. Node.js and standard Linux tools only. No network, host mounts, credentials, or repositories. Only /workspace files are checkpointed between successful replies; /tmp and /home/node are temporary.",
    run: async ({ command, workingDirectory = "/workspace", env = {}, abortSignal }) => {
      const environment = Object.entries(env).map(([key, value]) => {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error("Invalid sandbox environment variable.");
        return `${key}=${value}`;
      });
      const result = await execute(["env", ...environment, "bash", "-c", 'cd -- "$1" && exec bash -c "$2"', "agensmith", workingDirectory, command], abortSignal);
      return result;
    },
    readBinaryFile,
    readFile: async (options) => {
      const content = await readBinaryFile(options);
      return content === null ? null : new ReadableStream({ start(controller) { controller.enqueue(content); controller.close(); } });
    },
    readTextFile: async (options) => {
      const content = await readBinaryFile(options);
      if (content === null) return null;
      const text = Buffer.from(content).toString((options.encoding ?? "utf8") as BufferEncoding);
      if (options.startLine === undefined && options.endLine === undefined) return text;
      return text.split("\n").slice((options.startLine ?? 1) - 1, options.endLine).join("\n");
    },
    writeBinaryFile,
    writeTextFile: async (options) => writeBinaryFile({ ...options, content: Buffer.from(options.content, (options.encoding ?? "utf8") as BufferEncoding) }),
    writeFile: async ({ path, content, abortSignal }) => {
      const bytes = new Uint8Array(await new Response(content).arrayBuffer());
      await writeBinaryFile({ path, content: bytes, abortSignal });
    },
    stat: (options) => fileOperation("stat", options),
    listDirectory: (options) => fileOperation("list", options),
    deleteFile: (options) => fileOperation("delete", options),
    spawn: async () => { throw new Error("Background processes are not available in disposable chat sandboxes. Use bounded commands instead."); },
  };
  return {
    sandbox,
    async checkpoint() {
      const limit = config.ai.chat.sessions.maxWorkspaceBytes;
      const result = await execute(["node", "-e", checkpointProgram, "save", String(limit)], signal, undefined, Math.ceil(limit / 3) * 4 + 4096);
      if (result.exitCode !== 0) throw new ChatSandboxError("The sandbox workspace exceeds the 2 MiB checkpoint limit or contains unreadable files. The last successful checkpoint was kept; remove large files before retrying.");
      return result.stdout;
    },
    async destroy() {
      signal.removeEventListener("abort", removeOnAbort);
      await destroy();
    },
  };
}
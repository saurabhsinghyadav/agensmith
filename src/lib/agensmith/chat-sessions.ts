import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { HarnessAgentResumeSessionState } from "@ai-sdk/harness/agent";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { chatToolSchema } from "@/lib/agensmith/chat-contracts";
import { chatModelInfoSchema } from "@/lib/agensmith/chat-models";
import config from "../../../agensmith.config";

const sessionConfig = config.ai.chat.sessions;
const checkpointSchema = z.object({
  sessionId: z.string().uuid(),
  state: z.custom<HarnessAgentResumeSessionState>((value) => Boolean(value && typeof value === "object" && "type" in value && value.type === "resume-session")),
  workspace: z.string().max(Math.ceil(sessionConfig.maxWorkspaceBytes / 3) * 4),
  historyDigest: z.string().length(64),
});
const conversationSchema = z.object({
  version: z.literal(1),
  conversationId: z.string().min(1).max(128),
  expiresAt: z.number(),
  requestDigest: z.string().length(64),
  current: checkpointSchema,
  previous: checkpointSchema.nullable(),
  response: z.object({
    id: z.string().uuid(),
    text: z.string().max(config.ai.chat.maxOutputCharacters),
    tools: z.array(chatToolSchema).max(config.ai.chat.maxToolCalls),
    finishReason: z.enum(["stop", "length"]),
    model: chatModelInfoSchema.optional(),
    persistence: z.object({
      requestId: z.string().uuid(),
      startedAt: z.number(),
      durationMs: z.number().nonnegative(),
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      toolCalls: z.number().int().nonnegative(),
      usageReported: z.boolean(),
    }).optional(),
  }),
});
export type ChatCheckpoint = z.infer<typeof checkpointSchema>;
export type ChatConversationState = z.infer<typeof conversationSchema>;
export type ChatHistoryMessage = { id: string; role: "user" | "assistant"; text: string };

export function chatHistoryDigest(messages: ChatHistoryMessage[]) {
  return createHash("sha256").update(JSON.stringify(messages)).digest("hex");
}

async function privateDirectory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const status = await lstat(path);
  if (!status.isDirectory() || status.isSymbolicLink() || (process.platform !== "win32" && (status.mode & 0o077) !== 0)) {
    throw new ApiError(503, "Chat session storage must be a private directory, not a symlink.");
  }
}

// Local, owner-scoped durable storage, not an in-memory session cache. The same
// persistent directory must be available to every replica serving this owner.
export async function acquireChatConversation(ownerId: string, conversationId: string) {
  // Continue using existing checkpoints in place; never move live session locks.
  const defaultDirectory = join(homedir(), ".agensmith", "chat-sessions");
  const root = resolve(sessionConfig.directory || defaultDirectory);
  await privateDirectory(root);
  const ownerKey = createHash("sha256").update(ownerId).digest("hex");
  const directory = join(root, ownerKey);
  await privateDirectory(directory);
  const key = createHash("sha256").update(conversationId).digest("hex");
  const path = join(directory, `${key}.json`);
  const lockPath = join(directory, "turn.lock");
  const staleLockMs = config.ai.chat.timeoutMs + 60000;
  try {
    const status = await lstat(lockPath);
    if (Date.now() - status.mtimeMs > staleLockMs && !status.isSymbolicLink()) await unlink(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new ApiError(409, "Another chat operation is active. Wait for it to finish before retrying.");
    throw error;
  }
  const lockIdentity = await lock.stat();
  const assertLease = async () => {
    const current = await lstat(lockPath);
    if (current.ino !== lockIdentity.ino || current.dev !== lockIdentity.dev || Date.now() - lockIdentity.mtimeMs > staleLockMs) {
      throw new ApiError(409, "The chat operation lease expired. Retry from the last successful checkpoint.");
    }
  };
  const release = async () => {
    try {
      const current = await lstat(lockPath);
      if (current.ino === lockIdentity.ino && current.dev === lockIdentity.dev) await unlink(lockPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    } finally {
      await lock.close();
    }
  };
  try {
    // Expired files are physically pruned on the owner's next chat operation.
    // Never traverse user-supplied paths or extract a workspace on the host.
    const files = (await readdir(directory)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name));
    let retained = 0;
    for (const name of files) {
      const candidate = join(directory, name);
      const status = await lstat(candidate);
      if (candidate !== path && Date.now() - status.mtimeMs > sessionConfig.ttlMs && status.isFile() && !status.isSymbolicLink()) {
        await unlink(candidate);
      } else {
        retained += 1;
      }
    }
    let existing = false;
    return {
      async load(): Promise<ChatConversationState | null> {
        let file;
        try {
          file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            if (retained >= sessionConfig.maxPerOwner) throw new ApiError(429, "Server chat-session limit reached. Delete an old conversation before starting another.");
            return null;
          }
          throw error;
        }
        try {
          const status = await file.stat();
          if (!status.isFile() || status.size > sessionConfig.maxCheckpointBytes) throw new ApiError(503, "Chat checkpoint is unavailable. Start a new chat.");
          const result = conversationSchema.safeParse(JSON.parse(await file.readFile("utf8")));
          if (!result.success || result.data.conversationId !== conversationId) throw new ApiError(503, "Chat checkpoint is incompatible. Start a new chat.");
          existing = true;
          if (result.data.expiresAt <= Date.now()) {
            await assertLease();
            await unlink(path);
            throw new ApiError(410, "This Pi session has expired. Start a new chat; export this discussion if needed.");
          }
          return result.data;
        } finally {
          await file.close();
        }
      },
      async save(state: ChatConversationState) {
        await assertLease();
        const serialized = JSON.stringify(conversationSchema.parse(state));
        if (Buffer.byteLength(serialized) > sessionConfig.maxCheckpointBytes) throw new ApiError(413, "Pi session checkpoint is full. Start a new chat.");
        if (!existing && retained >= sessionConfig.maxPerOwner) throw new ApiError(429, "Server chat-session limit reached. Delete an old conversation before starting another.");
        const temporary = join(directory, `${key}.${randomUUID()}.tmp`);
        try {
          const file = await open(temporary, "wx", 0o600);
          try {
            await file.writeFile(serialized);
            await file.sync();
          } finally {
            await file.close();
          }
          await assertLease();
          await rename(temporary, path);
          existing = true;
        } finally {
          await unlink(temporary).catch(() => {});
        }
      },
      async remove() {
        await assertLease();
        await unlink(path).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
      },
      release,
    };
  } catch (error) {
    await release();
    throw error;
  }
}
import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { storedMessageSchema } from "@/lib/agensmith/workspace-contracts";
import type { ChatHistoryMessage } from "@/lib/agensmith/chat-sessions";
import type { ChatMode, ChatTool } from "@/lib/agensmith/chat-contracts";
import type { ChatModelInfo } from "@/lib/agensmith/chat-models";
import config from "../../../agensmith.config";

type TurnInput = { ownerId: string; workspaceId: string; sessionId: string; history: ChatHistoryMessage[]; mode: ChatMode; model: string; regenerate: boolean; replay?: { requestId: string; startedAt: number } };

function plainText(parts: Prisma.JsonValue) {
  return storedMessageSchema.shape.parts.parse(parts).flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
}

export async function prepareDatabaseTurn(input: TurnInput) {
  const requestId = input.replay?.requestId ?? randomUUID();
  const startedAt = input.replay?.startedAt ?? Date.now();
  await getDatabase().$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.ownerId}))`;
    if (!await transaction.workspace.findFirst({ where: { id: input.workspaceId, ownerId: input.ownerId } })) throw new ApiError(404, "Workspace not found.");
    const existing = await transaction.chatSession.findUnique({ where: { id: input.sessionId }, include: { messages: { orderBy: { position: "asc" }, take: config.ai.chat.maxMessages } } });
    if (existing && existing.workspaceId !== input.workspaceId) throw new ApiError(404, "Conversation not found.");
    if (existing?.leaseExpiresAt && existing.leaseExpiresAt.getTime() > Date.now()) throw new ApiError(409, "Another reply is active for this conversation.");
    if (existing?.activeRequestId) {
      // A worker can disappear without running finally; finalize its abandoned attempt.
      await transaction.usageEvent.updateMany({ where: { id: existing.activeRequestId, status: "PENDING" }, data: { status: "FAILED", finishedAt: new Date() } });
    }
    if (input.replay && !await transaction.usageEvent.findFirst({ where: { id: requestId, workspaceId: input.workspaceId, sessionId: input.sessionId } })) throw new ApiError(409, "The saved reply cannot be reconciled. Reload your conversation.");
    const previous = existing?.messages ?? [];
    const last = input.history.at(-1)!;
    // Only one new user message is accepted. Assistant text must match server history.
    // A retry reuses the stored trailing user turn; regeneration replaces only its reply.
    const comparison = previous.at(-1)?.role === "assistant" && (input.regenerate || input.replay) ? previous.slice(0, -1) : previous;
    const expectedLength = comparison.at(-1)?.role === "user" ? comparison.length : comparison.length + 1;
    if (input.history.length !== expectedLength || comparison.some((message, index) => message.id !== input.history[index]?.id || message.role !== input.history[index]?.role || plainText(message.parts) !== input.history[index]?.text)) {
      throw new ApiError(409, "Conversation history changed. Reload the saved conversation before retrying.");
    }
    const settings = {
      activeRequestId: requestId,
      leaseExpiresAt: new Date(Date.now() + config.ai.chat.timeoutMs + 60000),
      mode: input.mode,
    };
    await transaction.chatSession.upsert({
      where: { id: input.sessionId }, update: settings,
      create: { id: input.sessionId, workspaceId: input.workspaceId, title: last.text.replace(/\s+/g, " ").slice(0, 80), ...settings },
    });
    if (comparison.at(-1)?.role !== "user") {
      await transaction.chatMessage.create({ data: { sessionId: input.sessionId, id: last.id, position: input.history.length - 1, role: "user", parts: [{ type: "text", text: last.text }] } });
    }
    if (!input.replay) await transaction.usageEvent.create({ data: { id: requestId, workspaceId: input.workspaceId, sessionId: input.sessionId, model: input.model, mode: input.mode } });
  });
  return { requestId, startedAt };
}

export type DatabaseTurn = Awaited<ReturnType<typeof prepareDatabaseTurn>>;
export type TurnUsage = { inputTokens: number; outputTokens: number; toolCalls: number; usageReported: boolean };

export async function finishDatabaseTurn(turn: DatabaseTurn, input: { sessionId: string; historyLength: number; messageId: string; text: string; tools: ChatTool[]; model?: ChatModelInfo; expiresAt: number; sessionStatus: "started" | "resumed" | "regenerated" | "imported"; usage: TurnUsage; durationMs?: number }) {
  await getDatabase().$transaction(async (transaction) => {
    const claimed = await transaction.chatSession.updateMany({ where: { id: input.sessionId, activeRequestId: turn.requestId, leaseExpiresAt: { gt: new Date() } }, data: { activeRequestId: null, leaseExpiresAt: null, updatedAt: new Date() } });
    if (!claimed.count) throw new ApiError(409, "The reply lease expired. Reload the latest conversation.");
    // Regeneration changes display history, not the accounting of earlier model calls.
    await transaction.chatMessage.deleteMany({ where: { sessionId: input.sessionId, position: { gte: input.historyLength } } });
    await transaction.chatMessage.create({ data: {
      sessionId: input.sessionId, id: input.messageId, position: input.historyLength, role: "assistant",
      parts: [{ type: "text", text: input.text }, ...(input.model ? [{ type: "data-model", id: "model", data: input.model }] : []), ...input.tools.map((tool) => ({ type: "data-tool", id: tool.toolCallId, data: tool })), { type: "data-session", id: "session", data: { status: input.sessionStatus, expiresAt: input.expiresAt } }] as Prisma.InputJsonValue,
    } });
    await transaction.usageEvent.updateMany({ where: { id: turn.requestId, status: { not: "COMPLETED" } }, data: { ...input.usage, status: "COMPLETED", durationMs: input.durationMs ?? Date.now() - turn.startedAt, finishedAt: new Date() } });
  });
}

export async function failDatabaseTurn(turn: DatabaseTurn, sessionId: string, usage: TurnUsage, cancelled: boolean) {
  await getDatabase().$transaction([
    getDatabase().chatSession.updateMany({ where: { id: sessionId, activeRequestId: turn.requestId }, data: { activeRequestId: null, leaseExpiresAt: null } }),
    getDatabase().usageEvent.updateMany({ where: { id: turn.requestId, status: "PENDING" }, data: { ...usage, status: cancelled ? "CANCELLED" : "FAILED", durationMs: Date.now() - turn.startedAt, finishedAt: new Date() } }),
  ]);
}

export async function deleteDatabaseConversation(ownerId: string, workspaceId: string, sessionId: string) {
  await getDatabase().$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
    const session = await transaction.chatSession.findFirst({ where: { id: sessionId, workspaceId, workspace: { ownerId } } });
    // Deletion is idempotent, including retries after checkpoint cleanup failed.
    if (!session) return;
    if (session.leaseExpiresAt && session.leaseExpiresAt > new Date()) throw new ApiError(409, "Wait for the current reply to finish before deleting this chat.");
    await transaction.chatSession.delete({ where: { id: sessionId } });
  });
}
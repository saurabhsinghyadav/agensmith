import { z } from "zod";
import { chatModeSchema, responseStyleSchema, savedChatPartSchema } from "@/lib/agensmith/chat-contracts";

export const workspaceNameSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const workspaceSettingsSchema = z.object({
  defaultMode: chatModeSchema.default("ask"),
  responseStyle: responseStyleSchema.default("balanced"),
  sendShortcut: z.enum(["enter", "modifier-enter"]).default("enter"),
  autoScroll: z.boolean().default(true),
}).strict();
export type WorkspacePreferences = z.infer<typeof workspaceSettingsSchema>;
export const defaultWorkspacePreferences = workspaceSettingsSchema.parse({});
export type WorkspaceView = { id: string; name: string; settings: WorkspacePreferences };
export type SessionSummary = { id: string; title: string; mode: "ask" | "sandbox"; updatedAt: number };
export const storedMessageSchema = z.object({
  id: z.string().min(1).max(128),
  role: z.enum(["user", "assistant"]),
  parts: z.array(savedChatPartSchema).max(48),
});
export type SavedConversation = SessionSummary & { messages: z.infer<typeof storedMessageSchema>[] };
export type UsageView = {
  periodDays: number;
  requests: number;
  completed: number;
  failed: number;
  pending: number;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  reportedRequests: number;
  averageDurationMs: number | null;
  daily: { date: string; requests: number; inputTokens: number; outputTokens: number }[];
  models: { model: string; requests: number; inputTokens: number; outputTokens: number }[];
  pipeline: { runs: number; completed: number; inputTokens: number; outputTokens: number; toolCalls: number };
};
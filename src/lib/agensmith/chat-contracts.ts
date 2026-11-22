import { z } from "zod";
import type { UIMessage } from "ai";
import { chatModelInfoSchema, type ChatModelInfo } from "@/lib/agensmith/chat-models";

export const chatModeSchema = z.enum(["ask", "sandbox"]);
export type ChatMode = z.infer<typeof chatModeSchema>;
export const responseStyleSchema = z.enum(["concise", "balanced", "detailed"]);

export const chatToolSchema = z.object({
  toolCallId: z.string().max(256),
  name: z.string().max(128),
  status: z.enum(["running", "finished", "error"]),
  input: z.string().max(2000).optional(),
  output: z.string().max(4000).optional(),
  error: z.string().max(1000).optional(),
  durationMs: z.number().nonnegative().optional(),
  exitCode: z.number().int().optional(),
  truncated: z.boolean().optional(),
});
export type ChatTool = z.infer<typeof chatToolSchema>;

export function getPiBashExitCode(output: unknown): number | undefined {
  if (typeof output !== "string") return undefined;
  // The pinned adapter appends this footer even for non-zero exits, but does
  // not mark them as tool errors. Read it before truncating the display preview.
  const match = /(?:^|\n)\(exit (-?\d+)\)(?:\n\n\[Output truncated:[\s\S]*\])?\s*$/.exec(output);
  if (!match) return undefined;
  const exitCode = Number(match[1]);
  return Number.isSafeInteger(exitCode) ? exitCode : undefined;
}
export type ChatSessionInfo = {
  status: "started" | "resumed" | "regenerated" | "imported";
  expiresAt: number;
};
export type ChatMessage = UIMessage<unknown, { tool: ChatTool; session: ChatSessionInfo; model: ChatModelInfo }>;

// Stored tool previews are display-only. They are never replayed as trusted tool results.
export const savedChatPartSchema = z.union([
  z.object({ type: z.literal("text"), text: z.string().max(24000) }),
  z.object({ type: z.literal("data-tool"), id: z.string().max(256).optional(), data: chatToolSchema }),
  z.object({ type: z.literal("data-model"), id: z.string().max(256).optional(), data: chatModelInfoSchema }),
  z.object({
    type: z.literal("data-session"),
    id: z.string().max(256).optional(),
    data: z.object({ status: z.enum(["started", "resumed", "regenerated", "imported"]), expiresAt: z.number() }),
  }),
]);
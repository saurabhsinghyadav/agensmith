import "server-only";
import { ApiError } from "@/lib/api";
import config from "../../../agensmith.config";

type ChatWindow = { startedAt: number; requests: number; active: boolean };
const chatState = globalThis as unknown as { agenSmithChatWindows?: Map<string, ChatWindow> };
const windows = chatState.agenSmithChatWindows ??= new Map<string, ChatWindow>();

export function acquireChatTurn(ownerId: string) {
  const now = Date.now();
  for (const [key, window] of windows) {
    if (!window.active && now - window.startedAt >= 60000) windows.delete(key);
  }
  let window = windows.get(ownerId);
  if (window?.active) throw new ApiError(429, "A reply is already streaming. Stop it before sending another message.");
  if (!window || now - window.startedAt >= 60000) {
    if (windows.size >= 2000) throw new ApiError(503, "Chat is busy. Please try again shortly.");
    window = { startedAt: now, requests: 0, active: false };
    windows.set(ownerId, window);
  }
  if (window.requests >= config.ai.chat.requestsPerMinute) throw new ApiError(429, "Chat request limit reached. Please wait a minute.");
  window.requests += 1;
  window.active = true;
  // Per-process backpressure only. Configure LiteLLM RPM/TPM/spend limits across replicas.
  return () => { window.active = false; };
}
import "server-only";
import { isAuthConfigured } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/server";
import { isLocalDevelopmentAllowed } from "@/lib/auth/local-development";
import { getChatConfigurationIssue } from "@/lib/workspace/docker-chat";
import config from "../../../agensmith.config";
import type { DashboardData } from "@/lib/agensmith/contracts";

export async function getDashboardData(): Promise<DashboardData> {
  const localAuthAvailable = await isLocalDevelopmentAllowed();
  const user = await getCurrentUser();
  const setupMessage = getChatConfigurationIssue();
  const services = [
    { name: user?.provider === "local" ? "Local development identity" : "Supabase Auth", configured: isAuthConfigured() || user?.provider === "local", detail: user?.provider === "local" ? "Automatic fake identity · no login required · not Supabase" : "Verified identity & secure sessions" },
    { name: "PostgreSQL", configured: Boolean(config.database.url), detail: "Supabase-backed workspaces, conversations, preferences & usage" },
    { name: "LiteLLM gateway", configured: Boolean(config.ai.gateway.apiKey), detail: "Pi → LiteLLM → OpenRouter · shared by SDLC and chat" },
    { name: "Chat sandbox", configured: true, detail: "Docker Desktop · Windows / macOS · image and daemon checked when starting a reply. SDLC retains its separate sandbox configuration." },
  ];
  const empty: DashboardData = {
    user, localAuthAvailable, projects: [], runs: [], services, error: null,
    chat: { ready: !setupMessage && config.ai.chat.models.length > 0, setupMessage: setupMessage ?? (config.ai.chat.models.length ? null : "Enable at least one model in AGENSMITH_CHAT_MODELS."), modelAlias: config.ai.gateway.modelAlias, models: config.ai.chat.models, maxMessages: config.ai.chat.maxMessages, maxMessageCharacters: config.ai.chat.maxMessageCharacters, maxHistoryCharacters: config.ai.chat.maxHistoryCharacters },
    // Explicitly allowlist user-facing limits; never serialize the server config or credentials.
    settings: { sessionTtlMs: config.ai.chat.sessions.ttlMs, maxWorkspaceBytes: config.ai.chat.sessions.maxWorkspaceBytes, requestTimeoutMs: config.ai.chat.timeoutMs, requestsPerMinute: config.ai.chat.requestsPerMinute },
  };
  // The browser loads only the selected workspace after the authenticated gate resolves.
  // Never preload account-wide repositories or runs into a workspace-scoped screen.
  return empty;
}
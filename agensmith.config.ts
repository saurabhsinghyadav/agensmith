import { PIPELINE } from "./src/lib/agensmith/contracts";
import { parseChatModels } from "./src/lib/agensmith/chat-models";

// Server/worker configuration only. Never import this module from a client component.
// Keep actual secrets in .env; OpenRouter credentials belong to LiteLLM, not this app.
const agenSmithConfig = {
  app: {
    url: process.env.APP_URL || "http://localhost:3000",
    requestBodyBytes: 262144,
  },
  auth: {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
    localDevelopment: {
      enabled: process.env.NODE_ENV === "development" && process.env.AGENSMITH_DEV_AUTH === "true",
      cookieName: "agensmith-local-session",
      sessionSeconds: 8 * 60 * 60,
      // A separate, deterministic owner; never impersonates a real Supabase user.
      user: { id: "00000000-0000-4000-8000-000000000001", email: "developer@agensmith.local" },
    },
  },
  database: {
    // Prisma runtime uses Supabase's pooled PostgreSQL connection, not its HTTP API.
    url: process.env.DATABASE_URL || "",
    // Use a direct or session-pooler URL for migrations, never the transaction pooler.
    // The fallback preserves compatibility with non-pooled local PostgreSQL setups.
    directUrl: process.env.DIRECT_URL || process.env.DATABASE_URL || "",
    poolSize: 5,
    connectionTimeoutMs: 5000,
    idleTimeoutMs: 30000,
  },
  ai: {
    // Deliberately no alternative provider or direct OpenRouter fallback.
    route: ["UI", "Backend", "Pi harness", "LiteLLM", "OpenRouter"],
    gateway: {
      baseUrl: process.env.LITELLM_BASE_URL || "http://localhost:4000/v1",
      apiKey: process.env.LITELLM_API_KEY || "",
      modelAlias: process.env.AGENSMITH_MODEL || "agensmith-agent",
    },
    model: { contextWindow: 64000, maxOutputTokens: 4096, reasoning: false },
    chat: {
      models: parseChatModels(process.env.AGENSMITH_CHAT_MODELS),
      timeoutMs: 180000,
      maxMessages: 80,
      maxMessageCharacters: 24000,
      maxHistoryCharacters: 100000,
      maxOutputCharacters: 24000,
      requestsPerMinute: 10,
      maxSteps: 12,
      maxToolCalls: 30,
      maxObservedTokens: 60000,
      sessions: {
        // Private local disk storage; replicas need the same persistent filesystem.
        directory: process.env.AGENSMITH_CHAT_SESSION_DIR || "",
        ttlMs: 24 * 60 * 60 * 1000,
        maxPerOwner: 20,
        maxCheckpointBytes: 24 * 1024 * 1024,
        maxWorkspaceBytes: 2 * 1024 * 1024,
      },
      // Docker Desktop Linux containers work on Windows (WSL2) and macOS.
      // Chat never needs the Vercel credentials used by the optional SDLC worker.
      docker: {
        image: process.env.AGENSMITH_CHAT_IMAGE || "node:24-bookworm-slim",
        commandTimeoutMs: 30000,
        maxOutputBytes: 1048576,
      },
    },
  },
  pipeline: {
    stages: PIPELINE,
    maxRunMs: 20 * 60 * 1000,
    maxToolCalls: 120,
    maxObservedTokens: 150000,
    maxStepsPerStage: 20,
    maxStageOutputCharacters: 100000,
    maxActiveRunsPerOwner: 5,
    maxRunsPerHour: 20,
    verificationTimeoutMs: 120000,
    // One Build ↔ Verify repair cycle is enforced by the orchestrator.
    verificationRepairAttempts: 1,
  },
  worker: { pollMs: 2000, heartbeatMs: 5000, leaseMs: 45000 },
  sandbox: {
    enabled: process.env.SANDBOX_ENABLED === "true",
    runtime: "node24" as const,
    vcpus: 2,
    token: process.env.VERCEL_TOKEN || "",
    teamId: process.env.VERCEL_TEAM_ID || "",
    projectId: process.env.VERCEL_PROJECT_ID || "",
    oidcToken: process.env.VERCEL_OIDC_TOKEN || "",
    checkoutHosts: ["github.com"],
    dependencyHosts: ["registry.npmjs.org"],
    maxPatchBytes: 1000000,
  },
} as const;

export default agenSmithConfig;
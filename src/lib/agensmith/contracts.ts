import type { AppUser } from "@/lib/auth/user";
import type { ChatModelOption } from "@/lib/agensmith/chat-models";

export const PIPELINE = [
  { key: "intake", label: "Intake", description: "Understand requirements", icon: "file" },
  { key: "plan", label: "Plan", description: "Map tasks & dependencies", icon: "route" },
  { key: "design", label: "Design", description: "Inspect architecture", icon: "layers" },
  { key: "build", label: "Build", description: "Implement in isolation", icon: "code" },
  { key: "verify", label: "Verify", description: "Run real quality checks", icon: "shield" },
  { key: "review", label: "Review", description: "Assess changes & risks", icon: "eye" },
  { key: "deliver", label: "Deliver", description: "Human-approved handoff", icon: "rocket" },
] as const;

export type StageKey = (typeof PIPELINE)[number]["key"];
export type RunStatus = "QUEUED" | "RUNNING" | "AWAITING_APPROVAL" | "COMPLETED" | "FAILED" | "CANCELLED";
export type StageStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED";
export type ProjectView = { id: string; name: string; repositoryUrl: string; branch: string };
export type RunEvent = { id: number; stage: string | null; type: string; message: string; createdAt: string };
export type RunView = {
  id: string;
  title: string;
  prompt: string;
  status: RunStatus;
  currentStage: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  error: string | null;
  project: ProjectView;
  stages: { key: string; position: number; status: StageStatus; output: string | null }[];
  approvals: { id: string; kind: string; status: "PENDING" | "APPROVED" | "REJECTED" }[];
  artifacts: { id: string; name: string; kind: string; content: string }[];
};

export type DashboardData = {
  user: AppUser | null;
  localAuthAvailable: boolean;
  chat: { ready: boolean; setupMessage: string | null; modelAlias: string; models: ChatModelOption[]; maxMessages: number; maxMessageCharacters: number; maxHistoryCharacters: number };
  settings: { sessionTtlMs: number; maxWorkspaceBytes: number; requestTimeoutMs: number; requestsPerMinute: number };
  projects: ProjectView[];
  runs: RunView[];
  services: { name: string; configured: boolean; detail: string }[];
  error: string | null;
};

export function isTerminal(status: RunStatus) {
  return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
}
import "server-only";
import { ApiError } from "@/lib/api";
import { AUTO_MODEL, type ChatModelInfo } from "@/lib/agensmith/chat-models";
import type { ChatMode } from "@/lib/agensmith/chat-contracts";
import type { ChatHistoryMessage } from "@/lib/agensmith/chat-sessions";
import config from "../../../agensmith.config";

const intentRoutes = [
  { pattern: /\b(architect(?:ure)?|orchestrat\w*|multi[- ]agent|reason(?:ing)?|proof|prove|trade[- ]?offs?|system design|step[- ]by[- ]step|plan(?:ning)?)\b/i, id: "nvidia/nemotron-3-ultra-550b-a55b:free", reason: "Complex reasoning, planning or orchestration" },
  { pattern: /\b(terminal|shell|bash|command[- ]line|codebase|repository|repo|files?|script|token[- ]efficient)\b/i, id: "particle-ai/particle-1:free", reason: "Efficient terminal or codebase workflow" },
  { pattern: /\b(debug\w*|fix|bug\w*|error|exception|stack\s?trace|refactor\w*|implement\w*|code|coding|function|component|test\w*|typescript|javascript|python|sql)\b|```/i, id: "nvidia/nemotron-3-ultra-550b-a55b:free", reason: "Software engineering, code generation or debugging", },
  { pattern: /\b(quick|brief|fast|summari[sz]e|explain|what|why|research|compare|define|hello|hi)\b/i, id: "baidu/ernie-5.5-flash-preview:free", reason: "Fast explanation, research or general answer" },
];

export function resolveChatModel(selection: string, history: ChatHistoryMessage[], mode: ChatMode): ChatModelInfo {
  const models = config.ai.chat.models;
  if (!models.length) throw new ApiError(503, "Enable at least one model in AGENSMITH_CHAT_MODELS.");
  if (selection !== AUTO_MODEL) {
    const model = models.find((candidate) => candidate.id === selection);
    if (!model) throw new ApiError(400, "This model is not enabled. Reload to see the current model list.");
    return { id: model.id, name: model.name, selection, reason: "Manually selected" };
  }

  const userMessages = history.filter((message) => message.role === "user");
  const latest = userMessages.at(-1)!.text;
  // Short follow-ups inherit the preceding user intent, not untrusted assistant claims.
  const followUp = /^(yes|ok(?:ay)?|continue|go ahead|do (?:it|that)|try again|proceed)\b/i.test(latest.trim()) && latest.length < 100;
  const query = followUp ? `${userMessages.at(-2)?.text ?? ""}\n${latest}` : latest;
  const codeIntent = intentRoutes.find((route) => route.id === "nvidia/nemotron-3-ultra-550b-a55b:free" && route.reason === "Software engineering, code generation or debugging" && route.pattern.test(query));
  const intent = codeIntent ?? intentRoutes.find((route) => route.pattern.test(query));
  const preferredId = intent?.id ?? (mode === "sandbox" ? "particle-ai/particle-1:free" : "inclusionai/ling-3.2-flash:free");
  const preferred = models.find((candidate) => candidate.id === preferredId);
  const model = preferred ?? models[0];
  const reason = preferred
    ? intent?.reason ?? (mode === "sandbox" ? "Sandbox execution workflow" : "General assistance and long-context reasoning")
    : "Preferred intent model is disabled; using an enabled workspace model";
  // Classification is local and deterministic: no extra model call or paid routing fallback.
  return { id: model.id, name: model.name, selection: AUTO_MODEL, reason };
}
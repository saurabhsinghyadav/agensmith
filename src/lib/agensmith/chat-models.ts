import { z } from "zod";

export const AUTO_MODEL = "auto";
export type ChatModelOption = { id: string; name: string; description: string };
const configuredChatModelsSchema = z.array(z.object({
  id: z.string().trim().max(200).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(300).optional(),
}).strict());

export function parseChatModels(value: string | undefined): ChatModelOption[] {
  // Fail during configuration loading rather than silently choosing built-in models.
  if (!value?.trim()) {
    throw new Error("AGENSMITH_CHAT_MODELS is required. Set a non-empty JSON array of model objects in your environment.");
  }
  let configured: unknown;
  try {
    configured = JSON.parse(value);
  } catch {
    throw new Error("AGENSMITH_CHAT_MODELS must be a valid JSON array of model objects.");
  }
  const parsed = configuredChatModelsSchema.safeParse(configured);
  if (!parsed.success) {
    throw new Error("AGENSMITH_CHAT_MODELS must be a JSON array of objects with a provider/model id and optional name and description strings.");
  }
  if (!parsed.data.length) {
    throw new Error("AGENSMITH_CHAT_MODELS must contain at least one model. Empty lists are not allowed.");
  }
  const models: ChatModelOption[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.data) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    models.push({
      id: entry.id,
      name: entry.name ?? entry.id,
      description: entry.description ?? "Workspace-configured model",
    });
  }
  return models;
}

export const chatModelInfoSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  selection: z.string().min(1).max(200),
  reason: z.string().min(1).max(300),
});
export type ChatModelInfo = z.infer<typeof chatModelInfoSchema>;

export function modelGatewayAlias(id: string) {
  // A dedicated gateway namespace keeps dynamic chat routing separate from the SDLC alias.
  return `chat/${id}`;
}
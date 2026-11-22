import { createPi, type PiHarnessSettings } from "@ai-sdk/harness-pi";
import config from "../../../agensmith.config";
import { modelGatewayAlias } from "@/lib/agensmith/chat-models";

export const managedModel = `litellm/${config.ai.gateway.modelAlias}`;

// The only model-provider registration used by chat and SDLC. No direct upstream SDK.
export function createManagedPi(extensionFactories: PiHarnessSettings["extensionFactories"] = []) {
  const { gateway, model } = config.ai;
  const endpoint = new URL(gateway.baseUrl);
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]", "litellm"].includes(endpoint.hostname))) {
    throw new Error("Use HTTPS for a remote LiteLLM gateway.");
  }
  if (!gateway.apiKey) throw new Error("LiteLLM virtual key is not configured.");
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error("Invalid LiteLLM endpoint.");
  return createPi({
    // Do not discover unrelated provider credentials or subscriptions on the host.
    auth: {},
    reattachInProcess: false,
    thinkingLevel: "off",
    providers: {
      litellm: {
        baseUrl: gateway.baseUrl,
        apiKey: gateway.apiKey,
        api: "openai-completions",
        models: [{ id: gateway.modelAlias, name: "AgenSmith managed model" }, ...config.ai.chat.models.map((option) => ({ id: modelGatewayAlias(option.id), name: option.name }))].map((option) => ({
          id: option.id,
          name: option.name,
          reasoning: model.reasoning,
          input: ["text"],
          contextWindow: model.contextWindow,
          maxTokens: model.maxOutputTokens,
          // Required Pi metadata, not billing estimates. LiteLLM owns spend accounting.
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        })),
      },
    },
    extensionFactories,
  });
}
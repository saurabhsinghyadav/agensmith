import { createVercelNetworkSandboxSession } from "@ai-sdk/sandbox-vercel";
import config from "../../../agensmith.config";

export function getRuntimeConfigurationIssue() {
  if (!config.ai.gateway.apiKey) return "Configure LITELLM_API_KEY with a budget-limited LiteLLM virtual key. Add your OpenRouter key and model to the LiteLLM service when ready.";
  if (!config.sandbox.enabled) return "Set SANDBOX_ENABLED=true after configuring Vercel Sandbox for SDLC execution. Chat uses Docker independently and does not require this setting.";
  if (!config.sandbox.oidcToken && !(config.sandbox.token && config.sandbox.teamId && config.sandbox.projectId)) return "Configure Vercel Sandbox credentials before starting a Pi session.";
  return null;
}

export function assertRuntimeConfigured() {
  const issue = getRuntimeConfigurationIssue();
  if (issue) throw new Error(issue);
}

export function createRunSandbox(signal: AbortSignal, purpose: "run" | "chat" = "run") {
  assertRuntimeConfigured();
  return createVercelNetworkSandboxSession({
    runtime: config.sandbox.runtime,
    timeout: purpose === "chat" ? config.ai.chat.timeoutMs : config.pipeline.maxRunMs,
    resources: { vcpus: config.sandbox.vcpus },
    // Only repository checkout is permitted initially. Model requests run on the worker.
    networkPolicy: { allow: purpose === "chat" ? [] : [...config.sandbox.checkoutHosts] },
    ...(config.sandbox.token ? { token: config.sandbox.token, teamId: config.sandbox.teamId, projectId: config.sandbox.projectId } : {}),
    abortSignal: signal,
  });
}

export function redact(value: string, limit = 24000) {
  let redacted = value;
  for (const [name, secret] of Object.entries(process.env)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|DATABASE_URL|DIRECT_URL/.test(name) && secret && secret.length >= 8) redacted = redacted.split(secret).join("[REDACTED]");
  }
  return redacted.slice(0, limit);
}

export function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
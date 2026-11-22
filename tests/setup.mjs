import { registerHooks } from "node:module";

// Next.js normally handles this marker at build time. Tests run server modules
// directly, without enabling React's server-only export conditions globally.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: "data:text/javascript,export {};", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

// Never load .env or connect to configured infrastructure during tests.
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "",
  DIRECT_URL: "",
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  AGENSMITH_DEV_AUTH: "false",
  LITELLM_API_KEY: "",
  SANDBOX_ENABLED: "false",
  VERCEL_TOKEN: "",
  VERCEL_TEAM_ID: "",
  VERCEL_PROJECT_ID: "",
  VERCEL_OIDC_TOKEN: "",
  AGENSMITH_CHAT_MODELS: JSON.stringify([
    { id: "nvidia/nemotron-3-ultra-550b-a55b:free", name: "Reasoning" },
    { id: "particle-ai/particle-1:free", name: "Terminal" },
    { id: "baidu/ernie-5.5-flash-preview:free", name: "Fast" },
    { id: "inclusionai/ling-3.2-flash:free", name: "General" },
  ]),
});
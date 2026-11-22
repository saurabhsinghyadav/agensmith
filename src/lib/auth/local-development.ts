import "server-only";
import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import config from "../../../agensmith.config";

const localSessions = globalThis as unknown as { agenSmithLocalToken?: string };

function isLoopbackUrl(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export async function isLocalDevelopmentAllowed() {
  if (!config.auth.localDevelopment.enabled || !isLoopbackUrl(config.app.url)) return false;
  // Real Supabase credentials always take precedence over the development identity.
  if (config.auth.supabaseUrl && config.auth.supabasePublishableKey) return false;
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  // Next.js adds x-forwarded-for itself. Accept only loopback values, never a remote proxy.
  const forwardedAddresses = requestHeaders.get("x-forwarded-for")?.split(",").map((address) => address.trim()) ?? [];
  if (!host || requestHeaders.has("forwarded") || forwardedAddresses.some((address) => !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address))) return false;
  return isLoopbackUrl(`http://${host}`) && host === new URL(config.app.url).host;
}

export function createLocalSessionToken() {
  localSessions.agenSmithLocalToken ??= randomBytes(32).toString("hex");
  return localSessions.agenSmithLocalToken;
}

export async function getLocalDevelopmentUser() {
  if (!await isLocalDevelopmentAllowed()) return null;
  // Local development opens directly without a sign-in request or session cookie.
  return { ...config.auth.localDevelopment.user, provider: "local" as const };
}
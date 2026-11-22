import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import config from "../../../agensmith.config";

export function isAuthConfigured() {
  return Boolean(config.auth.supabaseUrl && config.auth.supabasePublishableKey);
}

export async function createSupabaseServerClient() {
  // Supabase initialization reads the current time to validate session expiry.
  // Keep every server client request-scoped, including callers outside the workspace layout.
  await connection();
  const cookieStore = await cookies();
  return createServerClient(
    config.auth.supabaseUrl,
    config.auth.supabasePublishableKey,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Components cannot write cookies; the proxy refreshes them.
          }
        },
      },
    },
  );
}
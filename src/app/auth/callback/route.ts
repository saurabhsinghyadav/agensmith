import { NextResponse } from "next/server";
import config from "../../../../agensmith.config";
import { createSupabaseServerClient, isAuthConfigured } from "@/lib/supabase/server";
import { getSafeAuthRedirect } from "@/lib/auth/redirect";

export async function GET(request: Request) {
  const url = new URL(request.url);
  // Trust the deployment's configured origin, not a request/forwarded host header.
  const origin = new URL(config.app.url).origin;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = getSafeAuthRedirect(type === "recovery" ? "/reset-password" : url.searchParams.get("next"));
  if (isAuthConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      // Support both the default PKCE email link and SSR token-hash templates.
      const result = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : tokenHash && (type === "email" || type === "signup" || type === "recovery" || type === "email_change")
          ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
          : null;
      if (result && !result.error) {
        const response = NextResponse.redirect(new URL(next, origin));
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        return response;
      }
    } catch {
      // Do not log provider failures or the callback URL: both may contain secrets.
    }
  }
  const destination = new URL("/login", origin);
  destination.searchParams.set("error", "invalid_link");
  destination.searchParams.set("next", next === "/reset-password" ? "/app" : next);
  const response = NextResponse.redirect(destination);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
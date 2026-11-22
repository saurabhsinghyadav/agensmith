import { createServerClient } from "@supabase/ssr";
import agenSmithConfig from "../agensmith.config";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  response.headers.set("Cache-Control", "private, no-store");
  const url = agenSmithConfig.auth.supabaseUrl;
  const key = agenSmithConfig.auth.supabasePublishableKey;
  // Local identity is independently verified in every server handler.
  if (!url || !key || (agenSmithConfig.auth.localDevelopment.enabled && request.cookies.has(agenSmithConfig.auth.localDevelopment.cookieName))) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  await supabase.auth.getClaims();
  // Authorization remains mandatory in each API; the proxy only refreshes auth.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/app/:path*", "/try/:path*", "/api/:path*", "/auth/:path*"],
};
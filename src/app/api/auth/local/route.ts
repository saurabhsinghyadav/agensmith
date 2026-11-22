import { cookies } from "next/headers";
import { ApiError, apiError, assertSameOrigin } from "@/lib/api";
import { createLocalSessionToken, isLocalDevelopmentAllowed } from "@/lib/auth/local-development";
import config from "../../../../../agensmith.config";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    if (!await isLocalDevelopmentAllowed()) throw new ApiError(404, "Not found.");
    (await cookies()).set(config.auth.localDevelopment.cookieName, createLocalSessionToken(), {
      httpOnly: true,
      sameSite: "strict",
      secure: new URL(config.app.url).protocol === "https:",
      path: "/",
      maxAge: config.auth.localDevelopment.sessionSeconds,
    });
    return Response.json({ user: { ...config.auth.localDevelopment.user, provider: "local" } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    if (!await isLocalDevelopmentAllowed()) throw new ApiError(404, "Not found.");
    (await cookies()).delete(config.auth.localDevelopment.cookieName);
    return Response.json({ signedOut: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AuthExperience, type AuthMode } from "@/components/auth-experience";
import { getCurrentUser } from "@/lib/auth/server";
import { isLocalDevelopmentAllowed } from "@/lib/auth/local-development";
import { getSafeAuthRedirect } from "@/lib/auth/redirect";
import { isAuthConfigured } from "@/lib/supabase/server";

export type AuthSearchParams = Promise<{ next?: string; error?: string; password_updated?: string }>;

async function AuthContent({ mode, searchParams }: { mode: AuthMode; searchParams: AuthSearchParams }) {
  await connection();
  const parameters = await searchParams;
  const next = getSafeAuthRedirect(parameters.next);
  const user = await getCurrentUser();
  if (user?.provider === "supabase" && mode !== "reset") redirect(next === "/reset-password" ? "/app" : next);
  const initialError = parameters.error
    ? "That authentication link is invalid or has expired. Please try again or request a new password reset."
    : mode === "reset" && user?.provider !== "supabase"
      ? "Open the password reset link in your email to continue. If it expired, request a new one."
      : "";

  return <AuthExperience mode={mode} next={next} configured={isAuthConfigured()} localAvailable={await isLocalDevelopmentAllowed()} initialError={initialError} passwordUpdated={parameters.password_updated === "1"} recoveryReady={user?.provider === "supabase"} />;
}

export function AuthEntry(props: { mode: AuthMode; searchParams: AuthSearchParams }) {
  return <Suspense fallback={<div className="app-loading" role="status"><span className="brand-mark">a</span><p>Establishing a secure connection…</p></div>}><AuthContent {...props} /></Suspense>;
}
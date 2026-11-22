import { ApiError, apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { toAppUser } from "@/lib/auth/user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { accountChangeSchema } from "@/lib/validation";
import config from "../../../../agensmith.config";

const accountAttempts = new Map<string, { startedAt: number; attempts: number; active: boolean }>();
const attemptWindowMs = 10 * 60 * 1000;

function acquireAccountChange(userId: string) {
  const now = Date.now();
  for (const [ownerId, window] of accountAttempts) {
    if (!window.active && now - window.startedAt >= attemptWindowMs) accountAttempts.delete(ownerId);
  }
  let window = accountAttempts.get(userId);
  if (window?.active) throw new ApiError(409, "Another account update is in progress. Please wait.");
  if (!window) {
    if (accountAttempts.size >= 2000) throw new ApiError(503, "Account updates are busy. Please try again later.");
    window = { startedAt: now, attempts: 0, active: false };
    accountAttempts.set(userId, window);
  }
  if (window.attempts >= 5) throw new ApiError(429, "Too many account update attempts. Wait 10 minutes before trying again.");
  window.attempts += 1;
  window.active = true;
  const activeWindow = window;
  return () => { activeWindow.active = false; };
}

function accountProviderError(code: string | undefined, verifyingCredentials = false) {
  if (code === "over_request_rate_limit" || code === "over_email_send_rate_limit") return new ApiError(429, "Too many requests. Please wait before trying again.");
  if (verifyingCredentials) return new ApiError(400, "We could not verify your current email and password. Check them and try again.");
  if (code === "weak_password") return new ApiError(400, "Supabase requires a stronger password. Use a longer, unique password with letters, numbers, and symbols.");
  if (code === "same_password") return new ApiError(400, "Choose a password different from your current one.");
  if (code === "reauthentication_needed" || code === "reauthentication_not_valid") return new ApiError(400, "Supabase requires additional verification. Sign out, sign in again, and retry the change.");
  return new ApiError(400, "Supabase could not update your account. Check the new details and try again.");
}

export async function POST(request: Request) {
  let release: (() => void) | undefined;
  try {
    assertSameOrigin(request);
    const user = await requireUser({ database: false });
    if (user.provider !== "supabase") throw new ApiError(403, "Account changes require a Supabase account, not a local development identity.");
    release = acquireAccountChange(user.id);
    const input = await readBody(request, accountChangeSchema);
    const supabase = await createSupabaseServerClient();
    if (input.action === "name") {
      // Display-name changes use the verified session, not password reauthentication.
      const result = await supabase.auth.updateUser({ data: { full_name: input.fullName } });
      if (result.error) throw accountProviderError(result.error.code);
      if (!result.data.user || result.data.user.id !== user.id) throw new ApiError(502, "Supabase did not return your updated account. Refresh before trying again.");
      return Response.json({ user: toAppUser(result.data.user), message: "Your name has been updated." }, { headers: { "Cache-Control": "private, no-store" } });
    }
    // Never let a submitted email switch the operation to a different account.
    if (input.currentEmail.toLowerCase() !== user.email.toLowerCase()) throw accountProviderError(undefined, true);
    const verification = await supabase.auth.signInWithPassword({ email: user.email, password: input.currentPassword });
    if (verification.error) throw accountProviderError(verification.error.code, true);
    if (!verification.data.user || verification.data.user.id !== user.id) throw accountProviderError(undefined, true);

    const callbackUrl = new URL("/auth/callback", config.app.url);
    callbackUrl.searchParams.set("next", "/app");
    const result = input.action === "email"
      ? await supabase.auth.updateUser({ email: input.newEmail }, { emailRedirectTo: callbackUrl.toString() })
      : await supabase.auth.updateUser({ password: input.newPassword, current_password: input.currentPassword });
    if (result.error) throw accountProviderError(result.error.code);
    if (!result.data.user || result.data.user.id !== user.id) throw new ApiError(502, "Supabase did not return your updated account. Refresh before trying again.");

    const updatedUser = toAppUser(result.data.user);
    const message = input.action === "password"
      ? "Your password has been updated. Use your new password the next time you sign in."
      : updatedUser.email.toLowerCase() === input.newEmail.toLowerCase()
        ? "Your email address has been updated."
        : "Email change requested. Check your new inbox, and your current inbox if Supabase requests both confirmations. Your email stays unchanged until confirmation is complete.";
    return Response.json({ user: updatedUser, message }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = apiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } finally {
    release?.();
  }
}
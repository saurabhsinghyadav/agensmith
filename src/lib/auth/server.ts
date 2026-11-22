import "server-only";
import { cache } from "react";
import { getLocalDevelopmentUser } from "@/lib/auth/local-development";
import { toAppUser, type AppUser } from "@/lib/auth/user";
import { createSupabaseServerClient, isAuthConfigured } from "@/lib/supabase/server";

// Deduplicate identity checks within a render, never across requests or users.
export const getCurrentUser = cache(async function getCurrentUser(): Promise<AppUser | null> {
  const localUser = await getLocalDevelopmentUser();
  if (localUser) return { ...localUser, fullName: "Local developer", emailVerified: false, pendingEmail: null, createdAt: null, lastSignInAt: null };
  if (!isAuthConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return toAppUser(data.user);
});
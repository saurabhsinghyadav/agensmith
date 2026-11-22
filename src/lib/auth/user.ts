import type { User } from "@supabase/supabase-js";

export type AppUser = {
  id: string;
  email: string;
  fullName: string;
  provider: "supabase" | "local";
  emailVerified: boolean;
  pendingEmail: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
};

function metadataText(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

// Only serialize display fields, never session tokens or arbitrary metadata/roles.
export function toAppUser(user: User): AppUser {
  const email = user.email ?? "";
  const metadata = user.user_metadata;
  const fullName = metadataText(metadata.full_name) || metadataText(metadata.name) || metadataText(metadata.display_name) || [metadataText(metadata.first_name), metadataText(metadata.last_name)].filter(Boolean).join(" ") || email.split("@")[0] || "Workspace member";
  return {
    id: user.id,
    email,
    fullName,
    provider: "supabase",
    emailVerified: Boolean(user.email_confirmed_at),
    pendingEmail: user.new_email && user.new_email !== email ? user.new_email : null,
    createdAt: user.created_at,
    lastSignInAt: user.last_sign_in_at ?? null,
  };
}
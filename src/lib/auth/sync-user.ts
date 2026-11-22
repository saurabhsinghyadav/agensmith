import "server-only";
import { getDatabase } from "@/lib/db";
import type { AppUser } from "@/lib/auth/user";

// Only call with an identity verified by Supabase (or the loopback-only dev identity).
// Supabase triggers also sync at signup, before the first authenticated app request.
export async function syncDatabaseUser(user: AppUser) {
  const database = getDatabase();
  const email = user.email.trim().toLowerCase() || null;
  const name = user.fullName.trim().slice(0, 100);
  const existing = await database.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
  // Avoid writing updatedAt and generating WAL on every authenticated request.
  if (existing?.name === name && existing.email === email) return;
  await database.user.upsert({
    where: { id: user.id },
    update: { name, email },
    create: { id: user.id, name, email, ...(user.createdAt ? { createdAt: new Date(user.createdAt) } : {}) },
  });
}
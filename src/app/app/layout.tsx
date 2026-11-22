import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { WorkspaceGate } from "@/components/workspace-switcher";
import { BrandMark } from "@/components/ui/brand";

// Authentication can redirect before the child segment renders during instant validation.
export const instant = false;

async function ProtectedWorkspace({ children }: { children: ReactNode }) {
  // Session expiry checks must run for an incoming request, never during prerendering.
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fapp");
  return <WorkspaceGate key={user.id} userId={user.id}>{children}</WorkspaceGate>;
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  // Gate the whole workspace subtree; API handlers still authorize each operation independently.
  return <Suspense fallback={<div className="app-loading" role="status"><BrandMark className="brand-mark" /><p>Verifying your workspace access…</p></div>}><ProtectedWorkspace>{children}</ProtectedWorkspace></Suspense>;
}
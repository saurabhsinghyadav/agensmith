import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { Dashboard } from "@/components/dashboard";
import { BrandMark } from "@/components/ui/brand";
import { getDashboardData } from "@/lib/agensmith/dashboard";

// Pages validate independently of layouts; this segment can also redirect for authentication.
export const instant = false;

async function Workspace() {
  await connection();
  // Check close to the data as well as in the layout; layouts can be reused during navigation.
  if (!await getCurrentUser()) redirect("/login?next=%2Fapp");
  const data = await getDashboardData();
  return <Dashboard key={`${data.user?.provider ?? "guest"}:${data.user?.id ?? "anonymous"}`} initialData={data} />;
}

export default function WorkspacePage() {
  return <Suspense fallback={<div className="app-loading"><BrandMark className="brand-mark" /><p>Opening mission control<span className="loading-dots">…</span></p></div>}><Workspace /></Suspense>;
}
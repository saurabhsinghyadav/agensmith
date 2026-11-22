import type { Metadata } from "next";
import { AuthEntry, type AuthSearchParams } from "@/components/auth-entry";

export const metadata: Metadata = { title: "Create your account — AgenSmith" };

export default function SignupPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthEntry mode="signup" searchParams={searchParams} />;
}
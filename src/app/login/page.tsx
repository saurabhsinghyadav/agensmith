import type { Metadata } from "next";
import { AuthEntry, type AuthSearchParams } from "@/components/auth-entry";

export const metadata: Metadata = { title: "Log in — AgenSmith" };

export default function LoginPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthEntry mode="login" searchParams={searchParams} />;
}
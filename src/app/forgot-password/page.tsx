import type { Metadata } from "next";
import { AuthEntry, type AuthSearchParams } from "@/components/auth-entry";

export const metadata: Metadata = { title: "Reset your password — AgenSmith" };

export default function ForgotPasswordPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthEntry mode="forgot" searchParams={searchParams} />;
}
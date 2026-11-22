import type { Metadata } from "next";
import { AuthEntry, type AuthSearchParams } from "@/components/auth-entry";

export const metadata: Metadata = { title: "Choose a new password — AgenSmith" };

export default function ResetPasswordPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthEntry mode="reset" searchParams={searchParams} />;
}
"use client";

import Link from "next/link";
import { ArrowRight, FlaskConical, ShieldCheck } from "lucide-react";
import { Modal } from "@/components/ui/modal";

export function AuthDialog({ configured, localAvailable, onClose }: { configured: boolean; localAvailable: boolean; onClose: () => void }) {
  return <Modal title="Your next breakthrough starts here" description="Sign in securely with your email and password, or create your AgenSmith account." onClose={onClose}>
    <div className="auth-emblem"><ShieldCheck size={30} /></div>
    {!configured && !localAvailable && <div className="notice warning">Supabase authentication is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then restart the app.</div>}
    <div className="form-stack">
      <Link href="/login?next=%2Fapp" className="button primary full-width">Log in <ArrowRight size={15} /></Link>
      <Link href="/signup?next=%2Fapp" className="button secondary full-width">Create an account <ArrowRight size={15} /></Link>
      {localAvailable && <Link href="/app" className="button secondary full-width"><FlaskConical size={16} /> Continue as local developer</Link>}
    </div>
    <p className="fine-print">Your identity controls access to every project, run, and approval.</p>
  </Modal>;
}
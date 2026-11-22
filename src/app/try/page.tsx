import { Suspense } from "react";
import type { Metadata } from "next";
import { MotionLink as Link, MotionReveal } from "@/components/ui/motion";
import { ArrowUpRight, Check, Layers, LockKeyhole, MessageSquare, Terminal } from "lucide-react";
import { connection } from "next/server";
import { PublicHeader } from "@/components/public-header";
import { TryWorkspace } from "@/components/try-workspace";
import { BrandMark } from "@/components/ui/brand";
import { getDashboardData } from "@/lib/agensmith/dashboard";
import styles from "@/components/public-pages.module.css";

export const metadata: Metadata = {
  title: "Try AgenSmith — Your AI engineering companion",
  description: "Ask a question, understand code, or work through an idea with AgenSmith in a focused, Ask-only workspace.",
};

async function TrialChat() {
  await connection();
  const { user, chat } = await getDashboardData();
  return <TryWorkspace key={`${user?.provider ?? "guest"}:${user?.id ?? "anonymous"}`} user={user} configuration={chat} />;
}

export default function TryPage() {
  return <div className={styles.trialPage}>
    <PublicHeader trial />
    <main className={styles.trialMain} id="main-content">
      <MotionReveal className={styles.trialHeading} staggered>
        <div><span className={styles.kicker}>A FIRST LOOK AT YOUR AI ENGINEER</span><h1>Start with a question. Go further with AgenSmith.</h1><p>Explore Ask mode below. Log in to move beyond the conversation and experience the full workspace.</p></div>
        <div className={styles.trialActions}><Link href="/login" className="button primary">Log in to unlock more <ArrowUpRight size={14} /></Link><Link href="/signup" className={styles.quietLink}>New here? Sign up</Link></div>
      </MotionReveal>
      <Suspense fallback={<div className={`panel generic-empty ${styles.trialLoading}`} role="status"><BrandMark className="brand-mark" /><p>Opening your conversation…</p></div>}><TrialChat /></Suspense>
      <p className={styles.trialFootnote}>You’re exploring Ask mode. Sandbox tools and workspace controls are available in the full workspace.</p>
       <MotionReveal className={styles.trialPreviewNotice} delay={0.06} distance={10}><span><MessageSquare size={13} /> ASK PREVIEW</span><p>A little of what AgenSmith can do. Your full workspace is one step away.</p><Link href="/app"><LockKeyhole size={12} /> Unlock full capabilities <ArrowUpRight size={12} /></Link></MotionReveal>
      <MotionReveal as="section" className={styles.trialUpgrade} aria-labelledby="trial-upgrade-title" staggered>
        <div className={styles.trialUpgradeIntro}><span className={styles.kicker}>THERE’S MORE BEYOND ASK</span><h2 id="trial-upgrade-title">Meet the rest of your AI engineer.</h2><p>Questions are just the beginning. Log in or sign up to explore the workspace built for your next step.</p><div className={styles.trialUpgradeActions}><Link href="/signup" className="button primary">Sign up for AgenSmith <ArrowUpRight size={14} /></Link><Link href="/login" className={styles.quietLink}>Already have an account? Log in</Link></div></div>
        <ul className={styles.trialCapabilities}>
          <li><Terminal size={18} /><div><strong>Go from explanation to exploration</strong><p>Use sandbox mode to work with code and tools in an isolated environment.</p></div><LockKeyhole size={12} /></li>
          <li><MessageSquare size={18} /><div><strong>Give every idea its own conversation</strong><p>Start new chats and revisit conversation history saved in your browser.</p></div><LockKeyhole size={12} /></li>
          <li><Layers size={18} /><div><strong>Make the workspace yours</strong><p>Switch between Ask and Sandbox, manage settings, and keep your work in one place.</p></div><LockKeyhole size={12} /></li>
        </ul>
        <div className={styles.trialUpgradeNote}><Check size={12} /> Start with clarity. Build with more capability.</div>
      </MotionReveal>
    </main>
  </div>;
}
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PlanningChat } from "@/components/planning-chat";
import { Modal } from "@/components/ui/modal";
import type { DashboardData } from "@/lib/agensmith/contracts";

export function TryWorkspace({ user, configuration }: { user: DashboardData["user"]; configuration: DashboardData["chat"] }) {
  const router = useRouter();
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const openWorkspace = () => router.push("/app");

  return <>
    <PlanningChat user={user} configuration={configuration} askOnly onSignIn={openWorkspace} onSettings={openWorkspace} onCreateRun={openWorkspace} onNewChat={() => setShowAuthPrompt(true)} />
    {showAuthPrompt && <Modal title="Start a new chat" description="Log in or sign up to start a new conversation in your workspace." onClose={() => setShowAuthPrompt(false)}>
      <div className="form-stack">
        <button className="button secondary full-width" onClick={() => router.push("/login")}>Log in</button>
        <button className="button primary full-width" onClick={() => router.push("/signup")}>Sign up</button>
      </div>
    </Modal>}
  </>;
}
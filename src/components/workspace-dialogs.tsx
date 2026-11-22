"use client";

import { useState, type FormEvent } from "react";
import { ArrowUpRight, GitBranch, LoaderCircle, LockKeyhole } from "lucide-react";
import { Github } from "@/components/ui/github-icon";
import { Modal } from "@/components/ui/modal";
import { AnimatedSelect } from "@/components/ui/animated-select";
import type { ProjectView, RunView } from "@/lib/agensmith/contracts";

import { apiRequest } from "@/lib/api-client";
export { apiRequest } from "@/lib/api-client";

export function ProjectDialog({ workspaceId, onClose, onCreated }: { workspaceId: string; onClose: () => void; onCreated: (project: ProjectView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { project } = await apiRequest<{ project: ProjectView }>("/api/projects", { workspaceId, name: form.get("name"), repositoryUrl: form.get("repositoryUrl"), branch: form.get("branch") });
      onCreated(project);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not connect repository.");
    } finally {
      setBusy(false);
    }
  }
  return <Modal title="Connect a repository" description="Give your agent a codebase to understand and improve." onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <label>Project name<input name="name" placeholder="My next big thing" minLength={2} maxLength={80} required /></label>
      <label><span><Github size={14} /> Repository URL</span><input name="repositoryUrl" type="url" placeholder="https://github.com/your-org/your-repo" required /></label>
      <label><span><GitBranch size={14} /> Branch</span><input name="branch" defaultValue="main" required maxLength={120} /></label>
      <div className="notice"><LockKeyhole size={18} /><span>Public GitHub repositories only in this release. Your agent works in an isolated checkout; the original repository is never modified.</span></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary full-width" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Github size={16} />} Connect repository <ArrowUpRight size={16} /></button>
    </form>
  </Modal>;
}

export function RunDialog({ workspaceId, projects, initialPrompt, onClose, onCreated }: { workspaceId: string; projects: ProjectView[]; initialPrompt: string; onClose: () => void; onCreated: (run: RunView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { run } = await apiRequest<{ run: RunView }>("/api/runs", { workspaceId, title: form.get("title"), projectId: form.get("projectId"), prompt: form.get("prompt") });
      onCreated(run);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create run.");
    } finally {
      setBusy(false);
    }
  }
  return <Modal title="Launch an engineering run" description="Define the outcome. AgenSmith will coordinate the work." onClose={onClose} wide>
    <form className="form-stack" onSubmit={submit}>
      <div className="form-columns"><label>Run title<input name="title" placeholder="Add secure password reset" minLength={3} maxLength={120} required /></label><label>Repository<AnimatedSelect name="projectId" label="Repository" value={projectId} onChange={setProjectId} required disabled={busy} options={projects.map((project) => ({ value: project.id, label: `${project.name} / ${project.branch}` }))} /></label></div>
      <label>Task or product requirements<textarea name="prompt" defaultValue={initialPrompt} placeholder="Describe what to build, acceptance criteria, constraints, and what success looks like…" minLength={20} maxLength={24000} rows={8} required /></label>
      <div className="notice"><LockKeyhole size={18} /><span>Creating a run does not start execution. You’ll review and approve sandbox execution first. Merges and deployments are disabled.</span></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary full-width" disabled={busy || !projectId}>{busy ? <LoaderCircle size={16} className="spin" /> : <ArrowUpRight size={16} />} Create run for approval</button>
    </form>
  </Modal>;
}
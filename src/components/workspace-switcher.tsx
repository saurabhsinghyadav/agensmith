"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Building2, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { m } from "motion/react";
import { Modal } from "@/components/ui/modal";
import { AnimatedDropdown } from "@/components/ui/animated-dropdown";
import { BrandLogo, BrandMark } from "@/components/ui/brand";
import { WorkspaceProvider, useWorkspaces } from "@/components/workspace-provider";
import type { WorkspaceView } from "@/lib/agensmith/workspace-contracts";
import styles from "@/components/workspace-onboarding.module.css";

type Workspace = WorkspaceView;
type WorkspaceAction = { kind: "rename" | "delete"; workspace: Workspace };

export function SelectedWorkspaceName({ userId }: { userId?: string }) {
  const { selected } = useWorkspaces(userId);
  return <span title={selected?.name}>{selected?.name ?? "Create your workspace"}</span>;
}

export function WorkspaceGate({ userId, children }: { userId: string; children: ReactNode }) {
  return <WorkspaceProvider key={userId} userId={userId}><WorkspaceOnboarding>{children}</WorkspaceOnboarding></WorkspaceProvider>;
}

function WorkspaceOnboarding({ children }: { children: ReactNode }) {
  const { selected, ready, error, createWorkspace } = useWorkspaces();
  if (!ready) return <div className="app-loading" role="status"><BrandMark className="brand-mark" /><p>Loading your workspaces…</p></div>;
  if (error) return <div className="app-loading" role="alert"><p>{error}</p><p>Check your database connection and apply the workspace migration.</p><button className="button secondary" onClick={() => window.location.reload()}>Retry</button></div>;
  if (!selected) return <FirstWorkspaceForm onCreate={createWorkspace} />;
  return children;
}

function FirstWorkspaceForm({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await onCreate(name);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create workspace.");
    } finally { setBusy(false); }
  }

  return <main className={styles.page} aria-labelledby="workspace-title">
    <Link href="/" className="brand" aria-label="AgenSmith home"><BrandLogo /></Link>
    <section className={`panel ${styles.card}`}>
      <span className="eyebrow">YOUR FIRST WORKSPACE</span>
      <h1 id="workspace-title">Make room for your ideas.</h1>
      <p>Create your first workspace to continue. Give it a name that feels like yours.</p>
      <form className="form-stack" onSubmit={submit} aria-describedby={error ? "workspace-error" : undefined}>
        <label htmlFor="first-workspace-name">Workspace name<input id="first-workspace-name" name="workspaceName" placeholder="e.g. Product team" value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={80} required autoFocus /></label>
        {error && <p id="workspace-error" className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button primary full-width" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create workspace"} <ArrowRight size={16} /></button>
      </form>
      <p className="fine-print">Your private workspaces are saved to your account and available across devices.</p>
    </section>
  </main>;
}

export function WorkspaceSwitcher({ userId }: { userId?: string }) {
  const { saved, selected, selectWorkspace, createWorkspace } = useWorkspaces(userId);
  const [dropdownAnchor, setDropdownAnchor] = useState<HTMLElement | null>(null);
  const open = Boolean(dropdownAnchor);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<WorkspaceAction | null>(null);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const dropdownId = useId();

  function closeDropdown() {
    setDropdownAnchor(null);
    trigger.current?.focus();
  }

  if (!selected) return null;
  // Pin the active workspace without changing the saved order of the remaining workspaces.
  const orderedWorkspaces = [selected, ...saved.workspaces.filter((workspace) => workspace.id !== selected.id)];

  return <>
    <div className="workspace-selector">
      <m.button ref={trigger} type="button" className="workspace-switcher" aria-expanded={open} aria-controls={dropdownId} data-motion-control="" whileTap={{ scale: 0.99 }} onClick={(event) => {
        const target = event.currentTarget;
        setDropdownAnchor((current) => current ? null : target);
      }} onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setDropdownAnchor(event.currentTarget); }
      }}>
        <span className="workspace-avatar">{selected.name.slice(0, 1).toUpperCase()}</span><span className="workspace-switcher-label"><strong>{selected.name}</strong><small>Switch workspace</small></span><m.span className="workspace-chevron" initial={false} animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={14} /></m.span>
      </m.button>
      <AnimatedDropdown anchor={dropdownAnchor} id={dropdownId} label="Choose workspace" className="workspace-dropdown" matchAnchorWidth onClose={() => setDropdownAnchor(null)}>
        <div className="workspace-options">{orderedWorkspaces.map((workspace) => <div key={workspace.id} className="workspace-option-row">
          <m.button type="button" className="workspace-option" aria-pressed={workspace.id === selected.id} data-dropdown-item="" data-motion-control="" whileTap={{ scale: 0.99 }} onClick={() => {
            selectWorkspace(workspace.id); setError(""); closeDropdown();
          }}><Building2 size={14} aria-hidden="true" /><span>{workspace.name}</span></m.button>
          <div className="workspace-option-actions">
            <m.button type="button" aria-label={`Edit ${workspace.name}`} title="Edit workspace" data-dropdown-item="" data-motion-control="" whileTap={{ scale: 0.92 }} onClick={() => { setAction({ kind: "rename", workspace }); closeDropdown(); }}><Pencil size={13} /></m.button>
            <m.button type="button" aria-label={`Delete ${workspace.name}`} title="Delete workspace" data-dropdown-item="" data-motion-control="" whileTap={{ scale: 0.92 }} onClick={() => { setAction({ kind: "delete", workspace }); closeDropdown(); }}><Trash2 color="#f87171" size={13} /></m.button>
          </div>
        </div>)}</div>
        <m.button type="button" className="workspace-create" data-dropdown-item="" data-motion-control="" whileTap={{ scale: 0.99 }} onClick={() => { closeDropdown(); setCreating(true); }}><Plus size={14} /> Create new workspace</m.button>
      </AnimatedDropdown>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
    {creating && <WorkspaceNameDialog onSave={async (name) => { await createWorkspace(name); setError(""); }} onClose={() => { setCreating(false); trigger.current?.focus(); }} />}
    {action && <WorkspaceActionDialog action={action} userId={userId} onClose={() => { setAction(null); trigger.current?.focus(); }} />}
  </>;
}

export function WorkspaceManagement({ userId }: { userId: string }) {
  const { selected } = useWorkspaces(userId);
  const [action, setAction] = useState<WorkspaceAction | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  if (!selected) return null;
  return <>
    <div className="workspace-management">
      <button type="button" className="button secondary" onClick={(event) => { trigger.current = event.currentTarget; setAction({ kind: "rename", workspace: selected }); }}><Pencil size={13} /> Rename workspace</button>
      <button type="button" className="button secondary" aria-label={`Delete ${selected.name}`} title="Delete workspace" onClick={(event) => { trigger.current = event.currentTarget; setAction({ kind: "delete", workspace: selected }); }}><Trash2 color="#f87171" size={14} />Delete workspace</button>
    </div>
    <p className="fine-print">Workspaces and settings are private to your account and synced across devices.</p>
    {action && <WorkspaceActionDialog action={action} userId={userId} onClose={() => { setAction(null); trigger.current?.focus(); }} />}
  </>;
}

function WorkspaceActionDialog({ action, userId, onClose }: { action: WorkspaceAction; userId?: string; onClose: () => void }) {
  const { renameWorkspace, deleteWorkspace } = useWorkspaces(userId);
  if (action.kind === "rename") return <WorkspaceNameDialog workspace={action.workspace} onSave={(name) => renameWorkspace(action.workspace.id, name)} onClose={onClose} />;
  return <DeleteWorkspaceDialog workspace={action.workspace} onDelete={() => deleteWorkspace(action.workspace.id)} onClose={onClose} />;
}

function DeleteWorkspaceDialog({ workspace, onDelete, onClose }: { workspace: Workspace; onDelete: () => Promise<void>; onClose: () => void }) {
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent || busy) return;
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not delete workspace.");
    } finally { setBusy(false); }
  }
  return <Modal title="Delete workspace?" description={`Permanently delete “${workspace.name}” from your account? This action cannot be undone.`} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <p className="fine-print">This permanently deletes this workspace, its settings, conversations, messages, and usage history across devices. Your Supabase account is not deleted. Workspaces with connected repositories cannot be deleted. Sandbox checkpoints expire separately.</p>
      <label className="workspace-delete-consent"><input name="consent" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />I understand and want to delete this workspace.</label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="workspace-dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="button danger" disabled={busy || !consent}><Trash2 color="#f87171" size={14} />{busy ? "Deleting…" : "Delete workspace"}</button></div>
    </form>
  </Modal>;
}

function WorkspaceNameDialog({ workspace, onSave, onClose }: { workspace?: Workspace; onSave: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(workspace?.name ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const workspaceName = name.trim();
    if (!workspaceName || busy) { setError("Enter a workspace name."); return; }
    setBusy(true);
    try {
      await onSave(workspaceName);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save workspace.");
    } finally { setBusy(false); }
  }
  return <Modal title={workspace ? "Rename workspace" : "Create new workspace"} description="Choose a name for your private, account-synced workspace." onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <label>Workspace name<input name="workspaceName" placeholder="e.g. Product team" value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={80} required autoFocus /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="workspace-dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !name.trim() || Boolean(workspace && name.trim() === workspace.name)}>{busy ? "Saving…" : workspace ? "Save changes" : "Create"}</button></div>
    </form>
  </Modal>;
}
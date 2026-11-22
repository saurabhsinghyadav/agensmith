"use client";

import { useId, useState, type FormEvent } from "react";
import { Check, ChevronRight, Cpu, LockKeyhole, MessageSquare, RotateCcw, Save, Settings2, ShieldCheck, SlidersHorizontal, Terminal, UserRound } from "lucide-react";
import { defaultChatPreferences, useChatPreferences, type ChatPreferences } from "@/components/chat-preferences";
import { useWorkspaces } from "@/components/workspace-provider";
import { AccountSecurity } from "@/components/account-security";
import { AnimatedSelect } from "@/components/ui/animated-select";
import { m } from "motion/react";
import { SelectedWorkspaceName, WorkspaceManagement } from "@/components/workspace-switcher";
import type { DashboardData } from "@/lib/agensmith/contracts";
import styles from "@/components/workspace-settings.module.css";

type SettingsProps = {
  user: DashboardData["user"];
  configuration: DashboardData["chat"];
  limits: DashboardData["settings"];
  onSignIn: () => void;
  onSignOut: () => void;
  onUserUpdated: (user: NonNullable<DashboardData["user"]>) => void;
};
const numberFormat = new Intl.NumberFormat("en");
const accountDateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function WorkspaceSettings({ user, configuration, limits, onSignIn, onSignOut, onUserUpdated }: SettingsProps) {
  const preferences = useChatPreferences();
  const { saveSettings } = useWorkspaces();
  const [saving, setSaving] = useState(false);
  const [overrides, setOverrides] = useState<Partial<ChatPreferences>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const descriptionId = useId();
  const draft = { ...preferences, ...overrides };
  const hasChanges = draft.defaultMode !== preferences.defaultMode || draft.responseStyle !== preferences.responseStyle || draft.sendShortcut !== preferences.sendShortcut || draft.autoScroll !== preferences.autoScroll;

  function updatePreference<Key extends keyof ChatPreferences>(key: Key, value: ChatPreferences[Key]) {
    setOverrides((current) => ({ ...current, [key]: value }));
    setMessage("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await saveSettings(draft);
      setOverrides({});
      setMessage("Workspace preferences saved across devices.");
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Your preferences could not be saved.");
    } finally { setSaving(false); }
  }

  function discard() {
    setOverrides({});
    setMessage("");
    setError("");
  }

  return <div className={styles.settings}>
    <header className={styles.heading}>
      <div><span className="eyebrow"><Settings2 size={12} /> YOUR WORKSPACE, YOUR WAY</span><h1>Settings</h1><p>Small adjustments. A workflow that feels like yours.</p></div>
      <span className={styles.scopeBadge}><LockKeyhole size={12} /> {user?.provider === "supabase" ? "Account secured by Supabase" : "Local development settings"}</span>
    </header>
    <div className={styles.layout}>
      <form className={styles.preferences} onSubmit={save} aria-label="Chat preferences">
        <section className={`panel ${styles.card}`} aria-labelledby={`${descriptionId}-ai`}>
          <div className={styles.cardHeading}><span className={styles.sectionIcon}><SlidersHorizontal size={18} /></span><div><h2 id={`${descriptionId}-ai`}>AI experience</h2><p>Choose how your next conversation begins.</p></div></div>
          <fieldset className={styles.modeFieldset}>
            <legend>Default chat mode</legend>
            <p>Used for new chats. Existing conversations keep their selected mode.</p>
            <div className={styles.modeChoices}>
              <m.button type="button" aria-pressed={draft.defaultMode === "ask"} data-motion-control="" whileTap={{ scale: 0.98 }} onClick={() => updatePreference("defaultMode", "ask")}><MessageSquare size={18} /><strong>Ask</strong><span>Talk through ideas, code, and questions. No tools run.</span><Check className={styles.selectionCheck} size={13} /></m.button>
              <m.button type="button" aria-pressed={draft.defaultMode === "sandbox"} data-motion-control="" whileTap={{ scale: 0.98 }} onClick={() => updatePreference("defaultMode", "sandbox")}><Terminal size={18} /><strong>Sandbox</strong><span>Experiment with code and tools in an isolated workspace.</span><Check className={styles.selectionCheck} size={13} /></m.button>
            </div>
          </fieldset>
          <label className={styles.settingRow}><span className={styles.settingCopy}><strong>Response length</strong><span>How much explanation you prefer. Workspace limits still apply.</span></span><AnimatedSelect className={styles.settingSelect} label="Response length" value={draft.responseStyle} onChange={(value) => updatePreference("responseStyle", value)} options={[{ value: "concise", label: "Concise" }, { value: "balanced", label: "Balanced" }, { value: "detailed", label: "Detailed" }]} /></label>
        </section>
        <section className={`panel ${styles.card}`} aria-labelledby={`${descriptionId}-conversation`}>
          <div className={styles.cardHeading}><span className={styles.sectionIcon}><MessageSquare size={18} /></span><div><h2 id={`${descriptionId}-conversation`}>Conversation</h2><p>Make the everyday interactions feel right.</p></div></div>
          <label className={styles.settingRow}><span className={styles.settingCopy}><strong>Send shortcut</strong><span>Shift + Enter always adds a new line.</span></span><AnimatedSelect className={styles.settingSelect} label="Send shortcut" value={draft.sendShortcut} onChange={(value) => updatePreference("sendShortcut", value)} options={[{ value: "enter", label: "Enter" }, { value: "modifier-enter", label: "⌘ / Ctrl + Enter" }]} /></label>
          <label className={styles.settingRow}><span className={styles.settingCopy}><strong>Follow new replies</strong><span>Scroll with incoming responses. You can still scroll up to pause.</span></span><input className={styles.toggle} type="checkbox" role="switch" checked={draft.autoScroll} onChange={(event) => updatePreference("autoScroll", event.target.checked)} /></label>
        </section>
        <div className={styles.saveBar}>
          <div className={styles.saveStatus} role="status">{hasChanges ? <><span className={styles.unsavedDot} /> Unsaved changes</> : message ? <><Check size={13} /> {message}</> : <><ShieldCheck size={13} /> Your preferences are up to date</>}</div>
          <div className={styles.saveActions}><button type="button" className="button secondary" disabled={saving || !hasChanges} onClick={discard}>Cancel</button><button type="submit" className="button primary" disabled={saving || !hasChanges}><Save size={13} />{saving ? "Saving…" : "Save changes"}</button></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className={styles.resetRow}><span>Preferences apply only to this workspace and sync across devices.</span><button type="button" className="text-button" disabled={saving} onClick={() => { setOverrides({ ...defaultChatPreferences }); setMessage("Default preferences selected."); setError(""); }}><RotateCcw size={12} /> Reset to defaults</button></div>
      </form>
      <aside className={styles.details} aria-label="Account and workspace information">
        <section className={`panel ${styles.card}`}>
          <div className={styles.cardHeading}><span className={styles.sectionIcon}><UserRound size={18} /></span><div><h2>Account & workspace</h2><p>Your current space and identity.</p></div></div>
          <dl className={styles.detailList}>
            <div><dt>Name</dt><dd>{user?.fullName ?? "Not signed in"}</dd></div>
            <div><dt>Workspace</dt><dd><SelectedWorkspaceName userId={user?.id} /></dd></div>
            <div><dt>Email</dt><dd>{user?.email ?? "Not signed in"}</dd></div>
            <div><dt>Sign-in method</dt><dd>{user?.provider === "local" ? "Local development" : user ? "Supabase account" : "Guest"}</dd></div>
            {user?.provider === "supabase" && <div><dt>Email status</dt><dd>{user.emailVerified ? "Verified" : "Not verified"}</dd></div>}
            {user?.createdAt && <div><dt>Member since (UTC)</dt><dd>{accountDateFormat.format(new Date(user.createdAt))}</dd></div>}
            {user?.lastSignInAt && <div><dt>Last sign-in (UTC)</dt><dd>{accountDateFormat.format(new Date(user.lastSignInAt))}</dd></div>}
          </dl>
          {user && <WorkspaceManagement userId={user.id} />}
          {user?.provider === "supabase" && <AccountSecurity user={user} onUserUpdated={onUserUpdated} />}
          {!user && <button type="button" className="button secondary full-width" onClick={onSignIn}>Sign in <ChevronRight size={13} /></button>}
          {user?.provider === "supabase" && <button type="button" className="button secondary full-width" onClick={onSignOut}>Sign out</button>}
        </section>
        <section className={`panel ${styles.card}`}>
          <div className={styles.cardHeading}><span className={styles.sectionIcon}><Cpu size={18} /></span><div><h2>Your AI</h2><p>Provided by your workspace.</p></div></div>
          <div className={styles.model}><strong>{configuration.modelAlias}</strong><span className={`configuration-badge ${configuration.ready ? "configuration-complete" : ""}`}>{configuration.ready ? "Configured" : "Not configured"}</span></div>
          <p className={styles.cardNote}>Your workspace manages the model and connection. These preferences never change API keys, billing, or security rules.</p>
        </section>
        <section className={`panel ${styles.card}`}>
          <div className={styles.cardHeading}><span className={styles.sectionIcon}><ShieldCheck size={18} /></span><div><h2>Workspace limits</h2><p>Actual project limits. Managed for everyone.</p></div></div>
          <dl className={styles.detailList}>
            <div><dt>Messages per chat</dt><dd>{numberFormat.format(configuration.maxMessages)}</dd></div>
            <div><dt>Characters per message</dt><dd>{numberFormat.format(configuration.maxMessageCharacters)}</dd></div>
            <div><dt>Requests per minute</dt><dd>{numberFormat.format(limits.requestsPerMinute)}</dd></div>
            <div><dt>Reply timeout</dt><dd>{numberFormat.format(limits.requestTimeoutMs / 1000)} seconds</dd></div>
            <div><dt>Sandbox storage</dt><dd>{numberFormat.format(limits.maxWorkspaceBytes / (1024 * 1024))} MiB</dd></div>
            <div><dt>Sandbox session expiry</dt><dd>{numberFormat.format(limits.sessionTtlMs / (60 * 60 * 1000))} hours inactive</dd></div>
          </dl>
          <p className={styles.cardNote}>Conversation history is saved privately in your workspace. Sandbox checkpoints expire separately after inactivity; messages remain available. Tools cannot access host files or the network.</p>
        </section>
      </aside>
    </div>
  </div>;
}
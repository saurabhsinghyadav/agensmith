"use client";

import { useCallback, useEffect, useId, useRef, useState, type ComponentType } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { m, useReducedMotion, type Variants } from "motion/react";
import { Github } from "@/components/ui/github-icon";
import {
  Activity, ArrowDownToLine, ArrowUpRight, /* Bell, */
  Box, /* Braces, */ Check, CheckCheck, ChevronDown, ChevronRight,
  CircleCheck, CircleDot, Code2, /* Command, */ Cpu, ExternalLink,
  FileCode2, FileText, Fingerprint, FolderGit2, GitBranch,
  Hexagon, Layers3, /* LayoutDashboard, */ ListChecks, LoaderCircle, LockKeyhole,
  LogOut, Menu, MessageSquare, Plus, Radio, RefreshCw, Rocket, Route,
  /* Search, */ Settings2, ShieldCheck, Sparkles, Square, Terminal, Workflow,
  X, Zap,
} from "lucide-react";
import { AuthDialog } from "@/components/auth-dialog";
import { BrandLogo } from "@/components/ui/brand";
import { Modal } from "@/components/ui/modal";
import { AnimatedDropdown } from "@/components/ui/animated-dropdown";
import { AnimatedDisclosure } from "@/components/ui/animated-disclosure";
import { itemEntrance, motionEase, staggerEntrance } from "@/components/ui/motion";
import { SelectedWorkspaceName, WorkspaceSwitcher } from "@/components/workspace-switcher";
import { WorkspaceSettings } from "@/components/workspace-settings";
import { WorkspaceUsage } from "@/components/workspace-usage";
import { useWorkspaces } from "@/components/workspace-provider";
import { apiRequest, ProjectDialog, RunDialog } from "@/components/workspace-dialogs";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { PIPELINE, isTerminal, type DashboardData, type RunEvent, type RunView } from "@/lib/agensmith/contracts";

const PlanningChat = dynamic(() => import("@/components/planning-chat").then((module) => module.PlanningChat), { loading: () => <div className="panel generic-empty"><LoaderCircle size={24} className="spin" /><p>Opening your conversation…</p></div> });

type Section = "Overview" | "Chat" | "Pipeline runs" | "Repositories" | "Approvals" | "Usage & insights" | "Settings";
const sectionViews: Record<Section, string> = {
  Overview: "overview",
  Chat: "chat",
  "Pipeline runs": "pipeline-runs",
  Repositories: "repositories",
  Approvals: "approvals",
  "Usage & insights": "usage",
  Settings: "settings",
};
type Icon = ComponentType<{ size?: number; className?: string }>;
const stageIcons: Icon[] = [FileText, Route, Layers3, Code2, ShieldCheck, ListChecks, Rocket];
const statusLabels = { QUEUED: "Queued", RUNNING: "Running", AWAITING_APPROVAL: "Needs approval", COMPLETED: "Completed", FAILED: "Failed", CANCELLED: "Cancelled" };
const sectionEntrance = { opacity: [0.65, 1], y: [8, 0], transition: { duration: 0.32, ease: motionEase } };
const sectionVariants: Variants = {
  Overview: sectionEntrance,
  Chat: sectionEntrance,
  "Pipeline runs": sectionEntrance,
  Repositories: sectionEntrance,
  Approvals: sectionEntrance,
  "Usage & insights": sectionEntrance,
  Settings: sectionEntrance,
};
/* SDLC launch templates are preserved while run creation is hidden.
const templates = [
  { label: "Build a feature", icon: Braces, prompt: "Implement a new feature in this repository. Requirements:\n\nAcceptance criteria:\n- Preserve existing functionality\n- Follow the project's architecture\n- Verify with existing checks" },
  { label: "Fix a bug", icon: Code2, prompt: "Investigate and fix the following bug.\n\nObserved behavior:\n\nExpected behavior:\n\nReproduction steps:\n\nKeep the change focused and explain the root cause." },
  { label: "Improve code quality", icon: Sparkles, prompt: "Inspect this repository and make a focused code quality improvement. Preserve behavior, reuse existing conventions, avoid unnecessary dependencies, and verify the changes." },
];
*/

function compactNumber(value: number) {
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function timestamp(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function StatusBadge({ status }: { status: RunView["status"] }) {
  return <span className={`status-badge status-${status.toLowerCase()}`}><span className="status-dot" />{statusLabels[status]}</span>;
}

function Brand() {
  return <Link href="/" className="brand" aria-label="AgenSmith home"><BrandLogo /></Link>;
}

function Pipeline({ run }: { run?: RunView }) {
  return <div className="pipeline-track">{PIPELINE.map((stage, index) => {
    const Icon = stageIcons[index];
    const status = run?.stages.find((item) => item.key === stage.key)?.status ?? "PENDING";
    return <m.div className={`pipeline-node node-${status.toLowerCase()}`} key={stage.key} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: index * 0.04 }} whileHover={{ y: -3 }}>
      <div className="node-top"><span className="node-index">0{index + 1}</span>{status === "COMPLETED" ? <Check size={12} /> : status === "RUNNING" ? <Radio size={12} /> : <span className="node-small-dot" />}</div>
      <div className={`node-icon node-color-${index}`}><Icon size={21} /></div>
      <strong>{stage.label}</strong><span className="node-description">{stage.description}</span>
      <span className="node-state">{status === "PENDING" ? "Standby" : status.toLowerCase()}</span>
      {index < PIPELINE.length - 1 && <ChevronRight className="node-connector" size={14} />}
    </m.div>;
  })}</div>;
}

export function Dashboard({ initialData }: { initialData: DashboardData }) {
  const { selected } = useWorkspaces();
  if (!selected) return null;
  // Remount workspace-local screens and stop active streams when switching workspaces.
  return <DashboardWorkspace key={selected.id} workspaceId={selected.id} initialData={initialData} />;
}

function DashboardWorkspace({ initialData, workspaceId }: { initialData: DashboardData; workspaceId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(initialData);
  // Read the URL on every navigation, including links from the landing page and browser history.
  const section = (Object.keys(sectionViews) as Section[]).find((label) => sectionViews[label] === searchParams.get("view")) ?? "Chat";
  const chatEntryMode = searchParams.get("mode") === "sandbox" ? "sandbox" : undefined;
  const [chatOpened, setChatOpened] = useState(true);
  const [dialog, setDialog] = useState<"auth" | "project" | "run" | null>(null);
  const [prompt, setPrompt] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [live, setLive] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const profileOpen = Boolean(profileAnchor);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const profileDropdownId = useId();
  const [error, setError] = useState(initialData.error ?? "");
  const [refreshing, setRefreshing] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const selectedRun = data.runs.find((run) => run.id === selectedId) ?? data.runs[0];
  const authConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const databaseConfigured = data.services.find((service) => service.name === "PostgreSQL")?.configured ?? false;
  const pendingApprovals = data.runs.flatMap((run) => run.approvals.filter((approval) => approval.status === "PENDING").map((approval) => ({ run, approval })));
  const activeRuns = data.runs.filter((run) => run.status === "RUNNING" || run.status === "QUEUED");
  const completedRuns = data.runs.filter((run) => run.status === "COMPLETED");
  const configuredServices = data.services.filter((service) => service.configured).length;

  const refresh = useCallback(async () => {
    if (!data.user || !databaseConfigured) return;
    setRefreshing(true);
    try {
      const parameters = `?workspaceId=${encodeURIComponent(workspaceId)}`;
      const [runData, projectData] = await Promise.all([apiRequest<{ runs: RunView[] }>(`/api/runs${parameters}`), apiRequest<{ projects: DashboardData["projects"] }>(`/api/projects${parameters}`)]);
      setData((current) => ({
        ...current,
        projects: projectData.projects,
        runs: runData.runs.map((fresh) => {
          const existing = current.runs.find((run) => run.id === fresh.id);
          return {
            ...fresh,
            stages: fresh.stages.map((stage) => ({ ...stage, output: existing?.stages.find((item) => item.key === stage.key && item.status === stage.status)?.output ?? null })),
            artifacts: fresh.artifacts.map((artifact) => ({ ...artifact, content: existing?.artifacts.find((item) => item.id === artifact.id)?.content ?? "" })),
          };
        }),
      }));
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Workspace could not be refreshed.");
    } finally {
      setRefreshing(false);
    }
  }, [data.user, databaseConfigured, workspaceId]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    if (!data.user || !databaseConfigured) return;
    const initialRefresh = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 15000);
    return () => { clearTimeout(initialRefresh); clearInterval(timer); };
  }, [data.user, databaseConfigured, refresh]);

  const streamRunId = selectedRun?.id;
  useEffect(() => {
    if (!streamRunId || !data.user) return;
    const stream = new EventSource(`/api/runs/${streamRunId}/events`);
    stream.onopen = () => setLive(true);
    stream.onerror = () => setLive(false);
    stream.addEventListener("activity", (event) => {
      const activity = JSON.parse(event.data) as RunEvent;
      setEvents((current) => {
        const next = new Map(current.map((item) => [item.id, item]));
        next.set(activity.id, activity);
        return [...next.values()].sort((left, right) => left.id - right.id).slice(-300);
      });
    });
    stream.addEventListener("snapshot", (event) => {
      const updatedRun = JSON.parse(event.data) as RunView;
      setData((current) => ({ ...current, runs: current.runs.map((run) => run.id === updatedRun.id ? updatedRun : run) }));
    });
    stream.addEventListener("done", () => { setLive(false); stream.close(); });
    return () => { stream.close(); };
  }, [streamRunId, data.user]);

  async function signOut() {
    setProfileAnchor(null);
    try {
      if (data.user?.provider === "local") {
        const response = await fetch("/api/auth/local", { method: "DELETE" });
        if (!response.ok) throw new Error("Local sign-out failed.");
      } else {
        const { error } = await createSupabaseBrowserClient().auth.signOut();
        if (error) throw error;
      }
      setData((current) => ({ ...current, user: null, projects: [], runs: [] }));
      setEvents([]);
      setInspecting(false);
      // Clear the private UI and re-verify server components after removing session cookies.
      router.replace("/login");
      router.refresh();
    } catch {
      setError("Unable to sign out. Try again.");
    }
  }

  function navigate(next: Section) {
    if (next === "Chat") setChatOpened(true);
    const parameters = new URLSearchParams(searchParams.toString());
    parameters.set("view", sectionViews[next]);
    router.push(`/app?${parameters.toString()}`, { scroll: false });
    setMobileNav(false);
    setProfileAnchor(null);
    setQuery("");
    setFilter("all");
  }

  function launch(nextPrompt = prompt) {
    setPrompt(nextPrompt);
    if (!data.user) setDialog("auth");
    else if (!data.projects.length) setDialog("project");
    else setDialog("run");
  }

  function inspect(run: RunView) {
    if (run.id !== selectedRun?.id) {
      setEvents([]);
      setLive(false);
    }
    setSelectedId(run.id);
    setInspecting(true);
    void apiRequest<{ run: RunView }>(`/api/runs/${run.id}`).then(({ run: detail }) => {
      setData((current) => ({ ...current, runs: current.runs.map((item) => item.id === detail.id ? detail : item) }));
    }).catch((error) => setError(error instanceof Error ? error.message : "Could not load run details."));
  }

  async function decide(run: RunView, approvalId: string, decision: "approve" | "reject") {
    await apiRequest(`/api/runs/${run.id}/approve`, { approvalId, decision });
    await refresh();
  }

  const shownRuns = data.runs.filter((run) => `${run.title} ${run.project.name} ${run.id}`.toLowerCase().includes(query.toLowerCase()) && (filter === "all" || run.status === filter));
  const navItems: { label: Section; icon: Icon; count?: number }[] = [
    { label: "Chat", icon: MessageSquare },
    // { label: "Overview", icon: LayoutDashboard },
    // { label: "Pipeline runs", icon: Workflow, count: activeRuns.length },
    { label: "Repositories", icon: FolderGit2 },
    // { label: "Approvals", icon: ShieldCheck, count: pendingApprovals.length },
    { label: "Usage & insights", icon: Activity },
  ];

  return <div className="workspace-shell">
    {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <div className="sidebar-content">
      <Brand />
      <WorkspaceSwitcher key={data.user?.id ?? "guest"} userId={data.user?.id} />
      <div className="nav-label"><SelectedWorkspaceName userId={data.user?.id} /></div>
      <m.nav aria-label="Main navigation" initial="hidden" animate="visible" variants={staggerEntrance}>{navItems.map(({ label, icon: Icon, count }) => <m.button key={label} variants={itemEntrance} whileHover={reduceMotion ? undefined : { x: 3 }} whileTap={reduceMotion ? undefined : { scale: 0.98 }} data-motion-control="" onClick={() => navigate(label)} aria-current={section === label ? "page" : undefined} className={`nav-item ${section === label ? "nav-active" : ""}`}><Icon size={17} /><span>{label}</span>{Boolean(count) && <span className={`nav-count ${label === "Approvals" ? "amber-count" : ""}`}>{count}</span>}</m.button>)}</m.nav>
      <div className="sidebar-projects"><div className="nav-label">YOUR REPOSITORIES<button className="icon-button tiny" aria-label="Connect repository" onClick={() => data.user ? setDialog("project") : setDialog("auth")}><Plus size={14} /></button></div>{data.projects.slice(0, 4).map((project) => <button className="sidebar-repository" key={project.id} onClick={() => navigate("Repositories")}><span className="repository-dot" /><span className="sidebar-repository-name" title={project.name}>{project.name}</span><ChevronRight size={12} /></button>)}{!data.projects.length && <button className="connect-repo-link" onClick={() => data.user ? setDialog("project") : setDialog("auth")}><Plus size={14} /> Connect your first repo</button>}</div>
      </div>
      <div className="sidebar-bottom">
        <div className="agent-card">
          <div className="agent-orb"><Cpu size={18} /></div>
          <div><strong>Intelligence, with guardrails.</strong><p>Pi-powered. Human-governed.</p></div>
          <span className="agent-card-line" />
        </div>
        <button className={`nav-item ${section === "Settings" ? "nav-active" : ""}`} onClick={() => navigate("Settings")}>
            <Settings2 size={17} />Settings
        </button>
        <div className="profile">
          <m.button ref={profileTrigger} type="button" className="profile-trigger" aria-label={data.user ? "Profile options" : "Sign in"} aria-expanded={data.user ? profileOpen : undefined} aria-controls={data.user ? profileDropdownId : undefined} data-motion-control="" whileTap={{ scale: 0.99 }} onClick={(event) => {
            const target = event.currentTarget;
            if (data.user) setProfileAnchor((current) => current ? null : target);
            else setDialog("auth");
          }} onKeyDown={(event) => {
            if (data.user && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); setProfileAnchor(event.currentTarget); }
          }}>
            <span className="profile-avatar" aria-hidden="true">{data.user?.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "AN"}</span>
            <span className="profile-trigger-label">
              <strong title={data.user?.fullName}>{data.user?.fullName ?? "Your workspace"}</strong>
                <small className="profile-email" title={data.user?.email}>{data.user?.email || "Sign in to get started"}</small>
            </span>
            {data.user ? <m.span className="profile-chevron" animate={{ rotate: profileOpen ? 180 : 0 }}><ChevronDown size={15} /></m.span> : <ArrowUpRight size={15} />}
          </m.button>
          <AnimatedDropdown anchor={data.user ? profileAnchor : null} id={profileDropdownId} label="Profile options" className="profile-dropdown" side="top" matchAnchorWidth onClose={() => setProfileAnchor(null)}>
            <div className="profile-details">
              <strong title={data.user?.fullName}>{data.user?.fullName}</strong>
              <small className="profile-email">{data.user?.email}</small>
              <small>{data.user?.provider === "local" ? "Local developer account" : data.user?.emailVerified ? "Verified Supabase account" : "Supabase account · email not verified"}</small>
            </div>
            <m.button type="button" className="profile-logout" data-dropdown-item="" data-motion-control="" whileTap={{ scale: 0.98 }} onClick={() => void signOut()}><LogOut size={15} />Logout</m.button>
          </AnimatedDropdown>
        </div>
      </div>
    </aside>
    <div className={`workspace-main ${section === "Chat" ? "workspace-main-chat" : ""}`}>
      <header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={19} /></button><Hexagon size={15} /><SelectedWorkspaceName userId={data.user?.id} /><ChevronRight size={13} /><strong>{section}</strong></div><div className="topbar-actions">
        {/* <div className="search-box"><Search size={15} /><input ref={searchInput} aria-label="Search runs" placeholder="Search runs…" value={query} onChange={(event) => { setQuery(event.target.value); if (section !== "Overview" && section !== "Pipeline runs") setSection("Pipeline runs"); }} /><kbd><Command size={10} /> K</kbd></div> */}
        {/* <button className="icon-button notification-button" aria-label={`${pendingApprovals.length} pending approvals`} onClick={() => navigate("Approvals")}><Bell size={17} />{pendingApprovals.length > 0 && <span />}</button> */}
        <span className="topbar-divider" /><a className="github-link" href="https://github.com" target="_blank" rel="noreferrer" aria-label="Open GitHub"><Github size={17} /><span>GitHub</span></a></div></header>
      {/* Animate the section label, not its React key, so hidden chat state stays mounted. */}
      <m.main className={`main-content ${section === "Chat" ? "main-content-chat" : ""}`} id="main-content" initial={false} animate={section} variants={sectionVariants}>
        {section !== "Chat" && section !== "Settings" && <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> YOUR AI ENGINEERING WORKSPACE</div><h1>{section === "Overview" ? "Mission control" : section}</h1><p>{section === "Overview" ? "Big ideas. Thoughtful execution. Your AI engineering team, at a glance." : section === "Pipeline runs" ? "Every engineering mission, from first thought to verified handoff." : section === "Repositories" ? "The codebases your AI engineer calls home." : section === "Approvals" ? "Autonomy where it helps. Your judgment where it matters." : section === "Usage & insights" ? "Understand your engineering activity without guessing at costs." : "Your workspace, connected and under your control."}</p></div><div className="heading-actions"><span className={`environment-badge ${configuredServices === 4 ? "environment-ready" : ""}`}><span />{configuredServices === 4 ? "Services configured" : "Setup required"}</span>{/* <button className="button secondary" onClick={() => launch()}><Workflow size={15} /> SDLC run</button> */}</div></div>}
        {error && <div className="notice error-notice" role="alert"><CircleDot size={16} /><span>{error}</span><button className="icon-button tiny" aria-label="Dismiss error" onClick={() => setError("")}><X size={14} /></button></div>}

        {data.user?.provider === "local" && <div className="local-development-banner"><ShieldCheck size={14} /><strong>LOCAL DEVELOPMENT</strong><span>Automatic fake identity · no login required · real AI usage if configured</span></div>}
        {section === "Overview" && <button className="chat-entry" onClick={() => navigate("Chat")}><span><MessageSquare size={17} /><strong>Work through an issue with AgenSmith.</strong></span><span>Open chat <ArrowUpRight size={14} /></span></button>}
        {/* A mode-specific entry starts a fresh chat rather than changing an existing conversation. */}
        {chatOpened && <div className="workspace-chat" hidden={section !== "Chat"}><PlanningChat key={chatEntryMode ?? "default"} entryMode={chatEntryMode} user={data.user} configuration={data.chat} onSignIn={() => setDialog("auth")} onSettings={() => navigate("Settings")} onCreateRun={(requirements) => launch(requirements)} /></div>}

        {(section === "Overview" || section === "Pipeline runs") && <>
          {section === "Overview" && <>
            {/* SDLC composer, launch buttons, and keyboard shortcut are temporarily hidden.
            <section className="launch-panel"><div className="launch-copy"><span className="small-pill"><Sparkles size={12} /> YOUR NEXT ENGINEERING ADVANTAGE</span><h2>You bring the vision.<br /><span>We connect the dots.</span></h2><p>Turn your requirements into a plan, working code,<br className="desktop-break" /> and verified results. One intelligent pipeline.</p><div className="hero-assurance"><ShieldCheck size={13} /> Isolated execution <span /> Human-approved delivery</div></div><div className="launch-composer"><div className="composer-label"><span className="composer-orb"><Sparkles size={15} /></span>What are we building today?<span className="composer-pi">POWERED BY PI</span></div><textarea aria-label="Describe your engineering task" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Build a feature, fix a stubborn bug, or bring your next big idea to life…" rows={3} maxLength={24000} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") launch(); }} /><div className="composer-bottom"><button className="composer-repository" onClick={() => data.user ? (data.projects.length ? setDialog("run") : setDialog("project")) : setDialog("auth")}><FolderGit2 size={14} />{data.projects[0]?.name ?? "Select repository"}<ChevronDown size={12} /></button><button className="launch-button" onClick={() => launch()} aria-label="Create engineering run"><ArrowUpRight size={19} /></button></div><div className="composer-templates">{templates.map((template) => <button key={template.label} onClick={() => launch(template.prompt)}><template.icon size={12} />{template.label}</button>)}</div></div><div className="hero-grid" aria-hidden="true" /></section>
            */}
            <section className="metrics-grid" aria-label="Workspace statistics">{[
              { label: "WORKSPACE RUNS", value: String(data.runs.length).padStart(2, "0"), icon: Workflow, note: "Recent 30 + unfinished runs", color: "violet" },
              { label: "IN PROGRESS", value: String(activeRuns.length).padStart(2, "0"), icon: Radio, note: activeRuns.length ? "Worker-managed execution" : "Ready for your next mission", color: "cyan" },
              { label: "COMPLETED", value: String(completedRuns.length).padStart(2, "0"), icon: CircleCheck, note: "Verified & handoff accepted", color: "green" },
              { label: "NEEDS YOUR INPUT", value: String(pendingApprovals.length).padStart(2, "0"), icon: Fingerprint, note: pendingApprovals.length ? "Review pending approvals" : "You're all caught up", color: "amber" },
            ].map(({ label, value, icon: Icon, note, color }) => <button key={label} className={`metric-card metric-${color}`} onClick={() => { navigate(label === "NEEDS YOUR INPUT" ? "Approvals" : "Pipeline runs"); if (label === "COMPLETED") setFilter("COMPLETED"); if (label === "IN PROGRESS") setFilter("RUNNING"); }}><div className="metric-label">{label}<Icon size={16} /></div><div className="metric-value">{value}<span className="metric-trace" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span></div><div className="metric-note"><span />{note}</div></button>)}</section>
            <section className="panel pipeline-panel"><div className="panel-heading"><div><h2><Workflow size={16} /> The engineering pipeline <span className="subtle-tag">7 STAGES</span></h2><p>A clear path from intent to delivery. Guardrails built into every step.</p></div><span className={`pipeline-mode ${selectedRun?.status === "RUNNING" ? "pipeline-mode-live" : ""}`}><span />{selectedRun?.status === "RUNNING" ? "Run in progress" : "Workflow blueprint"}</span></div><Pipeline run={selectedRun} /><div className="pipeline-footer"><span><LockKeyhole size={12} /> Each run gets its own isolated environment</span><span><GitBranch size={12} /> Build ↔ Verify feedback loop <span className="footer-divider" /><ShieldCheck size={12} /> Explicit approval gates</span></div></section>
          </>}
          <div className={section === "Overview" ? "dashboard-lower-grid" : ""}><section className="panel runs-panel"><div className="panel-heading"><div><h2><Terminal size={16} />{section === "Overview" ? "Recent runs" : "Engineering runs"}<span className="count-tag">{data.runs.length}</span></h2><p>Your ideas, in motion.</p></div><div className="panel-tools"><button className="icon-button" aria-label="Refresh runs" disabled={refreshing || !data.user} onClick={() => void refresh()}><RefreshCw size={14} className={refreshing ? "spin" : ""} /></button>{section === "Overview" && <button className="text-button" onClick={() => navigate("Pipeline runs")}>View all <ArrowUpRight size={13} /></button>}</div></div><div className="run-filters">{[{ label: "All runs", value: "all" }, { label: "Running", value: "RUNNING" }, { label: "Completed", value: "COMPLETED" }, { label: "Needs approval", value: "AWAITING_APPROVAL" }].map((item) => <button key={item.value} className={filter === item.value ? "filter-active" : ""} onClick={() => setFilter(item.value)}>{item.label}</button>)}</div>{shownRuns.length ? <div className="table-scroll"><table className="runs-table"><thead><tr><th>RUN / REPOSITORY</th><th>STATUS</th><th>STAGE</th><th>CREATED</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{shownRuns.map((run) => <tr key={run.id}><td><button className="run-title" onClick={() => inspect(run)}><span className="run-row-icon"><Code2 size={15} /></span><span><strong>{run.title}</strong><small><Github size={10} /> {run.project.name}<span>·</span>{run.id.slice(-7)}</small></span></button></td><td><StatusBadge status={run.status} /></td><td><span className="table-stage">{run.currentStage}</span></td><td className="table-date">{new Date(run.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</td><td><button className="icon-button" aria-label={`Inspect ${run.title}`} onClick={() => inspect(run)}><ArrowUpRight size={15} /></button></td></tr>)}</tbody></table></div> : <div className="empty-runs"><div className="empty-orbit"><span /><span /><div><Terminal size={25} /></div><i><Sparkles size={11} /></i></div><h3>{query || filter !== "all" ? "No matching missions" : "Your first mission starts here"}</h3><p>{query || filter !== "all" ? "Try a different search or status filter." : "Give your AI engineer a goal. Follow every step from plan to verified code."}</p>{/* <button className="button secondary" onClick={() => launch()}><Plus size={14} /> Create your first run <ArrowRight size={13} /></button> */}<div className="empty-assurance"><Check size={11} /> No repository changes without approval</div></div>}<div className="panel-footnote"><span className="status-dot" />{data.user ? "Owner-scoped workspace data" : "Sign in to load your workspace"}<span className="push-right">{data.runs.length} runs</span></div></section>
          {section === "Overview" && <aside className="right-column"><section className="panel readiness-panel"><div className="panel-heading"><h2><Zap size={15} /> Workspace readiness</h2><span className="readiness-fraction">{configuredServices}<span>/4</span></span></div><div className="readiness-bar"><span style={{ width: `${configuredServices * 25}%` }} /></div><p className="readiness-description">{configuredServices === 4 ? "Services configured. Start the worker to execute approved runs." : "Connect your foundation. Then let your ideas take flight."}</p><div className="service-list">{data.services.map((service, index) => { const Icon = [Fingerprint, Box, Cpu, ShieldCheck][index]; return <button key={service.name} onClick={() => navigate("Settings")}><span className={`service-icon ${service.configured ? "service-configured" : ""}`}><Icon size={15} /></span><span>{service.name}</span>{service.configured ? <Check size={13} className="green-text" /> : <span className="service-pending">Set up <ChevronRight size={10} /></span>}</button>; })}</div><button className="button secondary full-width" onClick={() => navigate("Settings")}>Configure workspace <ArrowUpRight size={13} /></button></section><section className="safety-card"><div className="safety-card-icon"><ShieldCheck size={20} /></div><div><h3>Autonomous. Not unchecked.</h3><p>Isolated execution, auditable actions, and you in control of what ships.</p></div><span className="safety-bottom"><span /> HUMAN IN THE LOOP</span></section></aside>}</div>
          {section === "Overview" && <section className="panel activity-panel"><div className="panel-heading"><h2><Activity size={16} /> Activity stream <span className="subtle-tag">{selectedRun ? selectedRun.id.slice(-7) : "WORKSPACE"}</span></h2><span className={`live-label ${live ? "is-live" : ""}`}><span />{live ? "Live connection" : "Waiting for activity"}</span></div><div className="terminal-body">{events.length ? events.slice(-5).map((event) => <div className="terminal-row" key={event.id}><time>{timestamp(event.createdAt)}</time><span className={`event-type event-${event.type}`}>{event.type}</span><p>{event.message.slice(0, 240)}</p></div>) : <><div className="terminal-row"><span className="terminal-chevron">›</span><p>AgenSmith mission control initialized.</p><span className="terminal-ready">READY</span></div><div className="terminal-row muted"><span className="terminal-chevron">›</span><p>Launch a run to stream stage transitions, tool activity, and verification evidence.</p></div><div className="terminal-row"><span className="terminal-chevron">›</span><span className="terminal-cursor" /></div></>}</div></section>}
        </>}

        {section === "Repositories" && <section className="panel"><div className="panel-heading"><h2><FolderGit2 size={16} /> Connected repositories <span className="count-tag">{data.projects.length}</span></h2><button className="button secondary" onClick={() => data.user ? setDialog("project") : setDialog("auth")}><Plus size={14} /> Connect repository</button></div>{data.projects.length ? <div className="repository-grid">{data.projects.map((project) => <article className="repository-card" key={project.id}><div className="repository-card-top"><span className="large-icon"><Github size={23} /></span><span className="subtle-tag">PUBLIC GITHUB</span></div><h3>{project.name}</h3><a href={project.repositoryUrl} target="_blank" rel="noreferrer">{project.repositoryUrl.replace("https://github.com/", "")}<ExternalLink size={12} /></a><div className="repository-card-footer"><span><GitBranch size={13} />{project.branch}</span>{/* <button className="text-button" onClick={() => launch()}>New run <ArrowUpRight size={13} /></button> */}</div></article>)}</div> : <EmptyState icon={FolderGit2} title="A home for your engineering missions" description="Connect a public GitHub repository. AgenSmith will inspect an isolated copy, never your host workspace." action="Connect repository" onAction={() => data.user ? setDialog("project") : setDialog("auth")} />}</section>}

        {section === "Approvals" && <section className="panel"><div className="panel-heading"><h2><ShieldCheck size={16} /> Human checkpoints <span className="count-tag">{pendingApprovals.length}</span></h2><span className="subtle-tag">EXPLICIT CONSENT</span></div>{pendingApprovals.length ? <div className="approval-list">{pendingApprovals.map(({ run, approval }) => <div className="approval-card" key={approval.id}><span className="approval-icon"><Fingerprint size={22} /></span><div><span className="eyebrow">{approval.kind === "EXECUTION" ? "SANDBOX EXECUTION" : "REVIEW HANDOFF"}</span><h3>{run.title}</h3><p>{approval.kind === "EXECUTION" ? "Allow isolated code edits and checks. Model usage may incur costs. No remote push or deployment." : "Review the patch and evidence before accepting the handoff. No merge or deployment will occur."}</p><small><Github size={12} />{run.project.name}</small></div><button className="button secondary" onClick={() => inspect(run)}>Review request <ArrowUpRight size={14} /></button></div>)}</div> : <EmptyState icon={CheckCheck} title="Nothing waiting on you" description="Execution requests and final handoffs appear here. Sensitive actions never proceed silently." />}</section>}

        {section === "Usage & insights" && <WorkspaceUsage workspaceId={workspaceId} />}

        {section === "Settings" && <WorkspaceSettings key={data.user?.id ?? "guest"} user={data.user} configuration={data.chat} limits={data.settings} onSignIn={() => setDialog("auth")} onSignOut={() => void signOut()} onUserUpdated={(user) => setData((current) => ({ ...current, user }))} />}
        <footer className="page-footer"><span><Workflow size={13} /> ENGINEERED FOR WHAT’S NEXT.</span><span>Pi agent harness <i /> LiteLLM gateway <i /> Human oversight</span></footer>
      </m.main>
    </div>
    {dialog === "auth" && <AuthDialog configured={authConfigured} localAvailable={data.localAuthAvailable} onClose={() => setDialog(null)} />}
    {dialog === "project" && <ProjectDialog workspaceId={workspaceId} onClose={() => setDialog(null)} onCreated={(project) => { setData((current) => ({ ...current, projects: [project, ...current.projects.filter((item) => item.id !== project.id)] })); navigate("Repositories"); }} />}
    {dialog === "run" && <RunDialog workspaceId={workspaceId} projects={data.projects} initialPrompt={prompt} onClose={() => setDialog(null)} onCreated={(run) => { setData((current) => ({ ...current, runs: [run, ...current.runs] })); setSelectedId(run.id); setEvents([]); setInspecting(true); setPrompt(""); }} />}
    {inspecting && selectedRun && <RunInspector run={selectedRun} events={events} live={live} onClose={() => setInspecting(false)} onDecision={(approvalId, decision) => decide(selectedRun, approvalId, decision)} onCancel={async () => { await apiRequest(`/api/runs/${selectedRun.id}/cancel`, {}); await refresh(); }} />}
  </div>;
}

function EmptyState({ icon: Icon, title, description, action, onAction }: { icon: Icon; title: string; description: string; action?: string; onAction?: () => void }) {
  return <div className="generic-empty"><span className="generic-empty-icon"><Icon size={27} /></span><h3>{title}</h3><p>{description}</p>{action && <button className="button secondary" onClick={onAction}><Plus size={14} />{action}</button>}</div>;
}

function RunInspector({ run, events, live, onClose, onDecision, onCancel }: { run: RunView; events: RunEvent[]; live: boolean; onClose: () => void; onDecision: (approvalId: string, decision: "approve" | "reject") => Promise<void>; onCancel: () => Promise<void> }) {
  const [tab, setTab] = useState("overview");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = run.approvals.find((approval) => approval.status === "PENDING");
  async function action(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await operation(); } catch (error) { setError(error instanceof Error ? error.message : "Action failed."); } finally { setBusy(false); }
  }
  function download(name: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <Modal title={run.title} description={`${run.project.name} · ${run.project.branch} · ${run.id}`} onClose={onClose} wide>
    <div className="inspector-summary"><StatusBadge status={run.status} /><span><Cpu size={13} />{compactNumber(run.inputTokens + run.outputTokens)} tokens</span><span><Terminal size={13} />{run.toolCalls} tool calls</span><span className={`live-label ${live ? "is-live" : ""}`}><span />{live ? "Live" : "Recorded"}</span></div>
    <div className="inspector-tabs" role="tablist" aria-label="Run details">{["overview", "activity", "artifacts"].map((item) => <button key={item} role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{item}{item === "artifacts" && <span>{run.artifacts.length}</span>}</button>)}</div>
    <div className="inspector-content">
      {tab === "overview" && <><h3 className="detail-label">REQUIREMENTS</h3><p className="requirements-text">{run.prompt}</p><h3 className="detail-label">STAGE EVIDENCE</h3><div className="stage-evidence">{PIPELINE.map((stage, index) => { const stored = run.stages.find((item) => item.key === stage.key); const Icon = stageIcons[index]; return <AnimatedDisclosure key={stage.key} summary={<><Icon size={15} /><strong>{stage.label}</strong><span className={`stage-evidence-status evidence-${stored?.status.toLowerCase()}`}>{stored?.status.toLowerCase() ?? "pending"}</span></>}><pre>{stored?.output ?? "Evidence will appear when this stage executes."}</pre></AnimatedDisclosure>; })}</div>{run.error && <div className="notice error-notice">{run.error}</div>}</>}
      {tab === "activity" && <div className="inspector-events" aria-live="polite">{events.length ? events.map((event) => <div className="inspector-event" key={event.id}><div><time>{timestamp(event.createdAt)}</time><span className={`event-type event-${event.type}`}>{event.type}</span>{event.stage && <span>{event.stage}</span>}</div><pre>{event.message}</pre></div>) : <EmptyState icon={Activity} title="Waiting for execution" description="Approval decisions, tool activity, and stage evidence will appear here." />}</div>}
      {tab === "artifacts" && <div className="artifact-list">{run.artifacts.length ? run.artifacts.map((artifact) => <AnimatedDisclosure className="artifact" key={artifact.id} summary={<><FileCode2 size={16} /><strong>{artifact.name}</strong><span className="subtle-tag">{artifact.kind}</span></>}><pre>{artifact.content || "Open the live run connection to load artifact content."}</pre><button className="button secondary" disabled={!artifact.content} onClick={() => download(artifact.name, artifact.content)}><ArrowDownToLine size={13} />Download artifact</button></AnimatedDisclosure>) : <EmptyState icon={FileCode2} title="Evidence, not just promises" description="Stage reports, verification logs, and the final patch are captured here as the run progresses." />}</div>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {pending && run.status === "AWAITING_APPROVAL" && <div className="approval-gate"><div><ShieldCheck size={21} /><span><strong>{pending.kind === "EXECUTION" ? "Approve isolated execution?" : "Accept the review handoff?"}</strong><p>{pending.kind === "EXECUTION" ? "Allows sandbox edits and checks. Model and sandbox costs may apply." : "Review the artifacts first. Accepting does not push, merge, or deploy."}</p></span></div><div className="approval-gate-actions"><button className="button secondary" disabled={busy} onClick={() => void action(() => onDecision(pending.id, "reject"))}>Reject</button><button className="button primary" disabled={busy} onClick={() => void action(() => onDecision(pending.id, "approve"))}>{busy ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}{pending.kind === "EXECUTION" ? "Approve execution" : "Accept handoff"}</button></div></div>}
    {!isTerminal(run.status) && !pending && <div className="inspector-footer"><span><LockKeyhole size={13} />Cancellation is checked by the worker every 5 seconds.</span><button className="button danger" disabled={busy} onClick={() => void action(onCancel)}><Square size={12} />Cancel run</button></div>}
  </Modal>;
}
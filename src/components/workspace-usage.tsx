"use client";

import { useEffect, useState } from "react";
import { Activity, CircleCheck, Cpu, RefreshCw, Terminal, Timer } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import type { UsageView } from "@/lib/agensmith/workspace-contracts";

const numberFormat = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function WorkspaceUsage({ workspaceId }: { workspaceId: string }) {
  const [usage, setUsage] = useState<UsageView | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await apiRequest<{ usage: UsageView }>(`/api/workspaces/${workspaceId}/usage`);
        if (cancelled) return;
        setUsage(result.usage);
        setError("");
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : "Could not load workspace usage.");
      } finally { if (!cancelled) setRefreshing(false); }
    }
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("agensmith-usage-updated", refresh);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener("agensmith-usage-updated", refresh); };
  }, [workspaceId, revision]);

  if (!usage) return <section className="panel generic-empty" role={error ? "alert" : "status"}><Activity size={24} /><p>{error || "Loading workspace usage…"}</p>{error && <button className="button secondary" onClick={() => setRevision((current) => current + 1)}>Retry</button>}</section>;

  const metrics = [
    { label: "Chat requests", value: numberFormat.format(usage.requests), icon: Activity, detail: `${usage.completed} completed · ${usage.failed} failed or cancelled · ${usage.pending} pending` },
    { label: "Observed chat tokens", value: numberFormat.format(usage.inputTokens + usage.outputTokens), icon: Cpu, detail: `${numberFormat.format(usage.inputTokens)} input · ${numberFormat.format(usage.outputTokens)} output` },
    { label: "Chat tool executions", value: numberFormat.format(usage.toolCalls), icon: Terminal, detail: "Recorded by the server during actual execution" },
    { label: "Average reply time", value: usage.averageDurationMs === null ? "—" : `${(usage.averageDurationMs / 1000).toFixed(1)}s`, icon: Timer, detail: "Across finalized generation attempts" },
    { label: "Pipeline runs", value: numberFormat.format(usage.pipeline.runs), icon: CircleCheck, detail: `${usage.pipeline.completed} completed · tracked separately from chat` },
    { label: "Observed pipeline tokens", value: numberFormat.format(usage.pipeline.inputTokens + usage.pipeline.outputTokens), icon: Cpu, detail: `${numberFormat.format(usage.pipeline.toolCalls)} pipeline tool executions` },
  ];

  return <>
    <div className="panel-heading"><span className="subtle-tag">LAST {usage.periodDays} DAYS · THIS WORKSPACE · UTC</span><button className="button secondary" disabled={refreshing} onClick={() => { setRefreshing(true); setRevision((current) => current + 1); }}><RefreshCw size={14} className={refreshing ? "spin" : ""} />Refresh</button></div>
    {error && <p className="form-error" role="alert">{error} Previously loaded totals are shown.</p>}
    <div className="usage-grid">{metrics.map(({ label, value, icon: Icon, detail }) => <div className="panel usage-metric" key={label}><Icon size={21} /><span>{label}</span><strong>{value}</strong><p>{detail}</p></div>)}</div>
    <section className="panel"><div className="panel-heading"><h2><Activity size={16} /> Chat activity by day</h2><span className="subtle-tag">OBSERVED, NOT BILLED</span></div>{usage.daily.length ? <div className="table-scroll"><table className="runs-table"><thead><tr><th>DATE (UTC)</th><th>REQUESTS</th><th>INPUT TOKENS</th><th>OUTPUT TOKENS</th></tr></thead><tbody>{usage.daily.map((day) => <tr key={day.date}><td>{day.date}</td><td>{numberFormat.format(day.requests)}</td><td>{numberFormat.format(day.inputTokens)}</td><td>{numberFormat.format(day.outputTokens)}</td></tr>)}</tbody></table></div> : <div className="generic-empty"><Activity size={24} /><h3>No activity yet</h3><p>Start a conversation in this workspace to see actual usage here.</p></div>}</section>
    <section className="panel"><div className="panel-heading"><h2><Cpu size={16} /> Chat usage by model alias</h2></div>{usage.models.length ? <div className="table-scroll"><table className="runs-table"><thead><tr><th>MODEL ALIAS</th><th>REQUESTS</th><th>INPUT TOKENS</th><th>OUTPUT TOKENS</th></tr></thead><tbody>{usage.models.map((model) => <tr key={model.model}><td>{model.model}</td><td>{numberFormat.format(model.requests)}</td><td>{numberFormat.format(model.inputTokens)}</td><td>{numberFormat.format(model.outputTokens)}</td></tr>)}</tbody></table></div> : <p className="panel-footnote">Model usage appears after your first request.</p>}</section>
    <div className="notice"><Activity size={18} /><span>Token usage was reported for {usage.reportedRequests} of {usage.requests} chat requests. Interrupted calls may have unreported tokens. Retries that replay a saved reply do not add a model request; regenerations do. LiteLLM remains authoritative for spend and budgets, and OpenRouter for upstream billing. No costs are estimated here.</span></div>
  </>;
}
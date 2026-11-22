"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api-client";
import { readBrowserStorage } from "@/lib/browser-storage";
import type { WorkspacePreferences, WorkspaceView } from "@/lib/agensmith/workspace-contracts";

type WorkspaceStore = {
  userId: string;
  saved: { workspaces: WorkspaceView[]; selectedId: string };
  selected: WorkspaceView | undefined;
  ready: boolean;
  error: string;
  selectWorkspace: (id: string) => void;
  createWorkspace: (name: string) => Promise<void>;
  renameWorkspace: (id: string, name: string) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  saveSettings: (settings: WorkspacePreferences) => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceStore | null>(null);

export function useOptionalWorkspace() {
  return useContext(WorkspaceContext);
}

export function useWorkspaces(userId?: string) {
  const context = useOptionalWorkspace();
  if (!context || (userId && context.userId !== userId)) throw new Error("Workspace provider is unavailable.");
  return context;
}

export function WorkspaceProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [workspaces, setWorkspaces] = useState<WorkspaceView[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const selectionKey = `agensmith:selected-workspace:${userId}`;
  const selected = workspaces.find((workspace) => workspace.id === selectedId) ?? workspaces[0];

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ workspaces: WorkspaceView[] }>("/api/workspaces").then((data) => {
      if (cancelled) return;
      setWorkspaces(data.workspaces);
      setSelectedId(readBrowserStorage(selectionKey));
      setReady(true);
    }).catch((error) => {
      if (cancelled) return;
      setError(error instanceof Error ? error.message : "Could not load your workspaces.");
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [selectionKey]);

  function selectWorkspace(id: string) {
    if (!workspaces.some((workspace) => workspace.id === id)) return;
    setSelectedId(id);
    // Only the active selection is browser-local; workspace data is server-owned.
    try { localStorage.setItem(selectionKey, id); } catch { /* Selection still works without browser storage. */ }
  }

  async function createWorkspace(name: string) {
    const { workspace } = await apiRequest<{ workspace: WorkspaceView }>("/api/workspaces", { name });
    setWorkspaces((current) => [...current, workspace]);
    setSelectedId(workspace.id);
    try { localStorage.setItem(selectionKey, workspace.id); } catch { /* Nonessential preference. */ }
  }

  async function renameWorkspace(id: string, name: string) {
    const { workspace } = await apiRequest<{ workspace: WorkspaceView }>(`/api/workspaces/${id}`, { name }, "PATCH");
    setWorkspaces((current) => current.map((item) => item.id === id ? workspace : item));
  }

  async function deleteWorkspace(id: string) {
    await apiRequest(`/api/workspaces/${id}`, undefined, "DELETE");
    setWorkspaces((current) => current.filter((workspace) => workspace.id !== id));
  }

  async function saveSettings(settings: WorkspacePreferences) {
    if (!selected) throw new Error("Create a workspace first.");
    const { workspace } = await apiRequest<{ workspace: WorkspaceView }>(`/api/workspaces/${selected.id}/settings`, settings);
    setWorkspaces((current) => current.map((item) => item.id === workspace.id ? workspace : item));
  }

  return <WorkspaceContext.Provider value={{ userId, saved: { workspaces, selectedId: selected?.id ?? "" }, selected, ready, error, selectWorkspace, createWorkspace, renameWorkspace, deleteWorkspace, saveSettings }}>{children}</WorkspaceContext.Provider>;
}
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import type { SavedConversation, SessionSummary } from "@/lib/agensmith/workspace-contracts";

type SessionPage = { sessions: SessionSummary[]; nextCursor: string | null };

export function useSessionHistory(workspaceId?: string) {
  const [conversations, setConversations] = useState<SessionSummary[]>([]);
  const [selected, setSelected] = useState<SavedConversation>();
  const [activeId, setActiveId] = useState(() => crypto.randomUUID());
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [storageError, setStorageError] = useState("");
  const requestVersion = useRef(0);
  const path = `/api/workspaces/${workspaceId}/sessions`;

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    apiRequest<SessionPage>(path).then((page) => {
      if (cancelled) return;
      setConversations((current) => [...current, ...page.sessions.filter((session) => !current.some((item) => item.id === session.id))]);
      setCursor(page.nextCursor);
    }).catch((error) => { if (!cancelled) setStorageError(error instanceof Error ? error.message : "Could not load conversations."); });
    return () => { cancelled = true; requestVersion.current += 1; };
  }, [workspaceId, path]);

  const refreshConversation = useCallback(async (id: string) => {
    if (!workspaceId) return;
    try {
      const { session } = await apiRequest<{ session: SavedConversation }>(`${path}/${id}`);
      setConversations((current) => [session, ...current.filter((item) => item.id !== session.id)].sort((left, right) => right.updatedAt - left.updatedAt));
      setSelected((current) => current?.id === session.id ? session : current);
      setStorageError("");
    } catch (error) { setStorageError(error instanceof Error ? error.message : "Could not reload saved conversation."); }
  }, [workspaceId, path]);

  const saveConversation = useCallback((conversation: SavedConversation) => {
    // The server commits messages and metrics; the browser only refreshes its view.
    void refreshConversation(conversation.id);
    window.dispatchEvent(new Event("agensmith-usage-updated"));
  }, [refreshConversation]);

  async function selectConversation(id: string) {
    const version = ++requestVersion.current;
    setLoading(true);
    try {
      const { session } = await apiRequest<{ session: SavedConversation }>(`${path}/${id}`);
      if (version !== requestVersion.current) return;
      setSelected(session);
      setActiveId(id);
      // Reopening the active chat must also replace the SDK's initial message state.
      setSelectionVersion((current) => current + 1);
      setStorageError("");
    } catch (error) { if (version === requestVersion.current) setStorageError(error instanceof Error ? error.message : "Could not open conversation."); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const page = await apiRequest<SessionPage>(`${path}?cursor=${encodeURIComponent(cursor)}`);
      setConversations((current) => [...current, ...page.sessions.filter((session) => !current.some((item) => item.id === session.id))]);
      setCursor(page.nextCursor);
    } catch (error) { setStorageError(error instanceof Error ? error.message : "Could not load more conversations."); }
    finally { setLoading(false); }
  }

  function startConversation() {
    requestVersion.current += 1;
    setSelected(undefined);
    setActiveId(crypto.randomUUID());
    setStorageError("");
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("Permanently delete this conversation and its server checkpoint? Usage totals will be retained.")) return;
    setLoading(true);
    try {
      await apiRequest("/api/chat", { workspaceId, conversationId: id }, "DELETE");
      setConversations((current) => current.filter((item) => item.id !== id));
      if (activeId === id) startConversation();
      setStorageError("");
    } catch (error) { setStorageError(error instanceof Error ? error.message : "Could not delete conversation."); }
    finally { setLoading(false); }
  }

  return { conversations, selected, activeId, selectionVersion, loading, storageError, saveConversation, selectConversation, startConversation, deleteConversation, hasMore: Boolean(cursor), loadMore };
}
"use client";

import { useOptionalWorkspace } from "@/components/workspace-provider";
import { defaultWorkspacePreferences, type WorkspacePreferences } from "@/lib/agensmith/workspace-contracts";

export type ChatPreferences = WorkspacePreferences;
export const defaultChatPreferences = defaultWorkspacePreferences;

export function useChatPreferences() {
  return useOptionalWorkspace()?.selected?.settings ?? defaultChatPreferences;
}
import "server-only";
import { ApiError } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import type { Workspace, WorkspaceSettings } from "@/generated/prisma/client";
import type { WorkspaceView } from "@/lib/agensmith/workspace-contracts";
import { defaultWorkspacePreferences } from "@/lib/agensmith/workspace-contracts";

export function serializeWorkspace(workspace: Workspace & { settings: WorkspaceSettings | null }): WorkspaceView {
  const settings = workspace.settings;
  return {
    id: workspace.id,
    name: workspace.name,
    settings: settings ? {
      defaultMode: settings.defaultMode,
      responseStyle: settings.responseStyle,
      sendShortcut: settings.sendShortcut === "modifier_enter" ? "modifier-enter" : "enter",
      autoScroll: settings.autoScroll,
    } : defaultWorkspacePreferences,
  };
}

export async function requireWorkspace(ownerId: string, workspaceId: string) {
  const workspace = await getDatabase().workspace.findFirst({ where: { id: workspaceId, ownerId }, include: { settings: true } });
  if (!workspace) throw new ApiError(404, "Workspace not found.");
  return workspace;
}
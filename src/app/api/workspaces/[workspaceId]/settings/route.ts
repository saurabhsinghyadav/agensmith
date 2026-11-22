import { z } from "zod";
import { ApiError, apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { workspaceSettingsSchema } from "@/lib/agensmith/workspace-contracts";
import { serializeWorkspace } from "@/lib/agensmith/workspaces";

type Context = { params: Promise<{ workspaceId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const workspaceId = z.uuid().parse((await context.params).workspaceId);
    const input = await readBody(request, workspaceSettingsSchema);
    const settings = { ...input, sendShortcut: input.sendShortcut === "modifier-enter" ? "modifier_enter" as const : "enter" as const };
    const workspace = await getDatabase().$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (!await transaction.workspace.findFirst({ where: { id: workspaceId, ownerId: user.id } })) throw new ApiError(404, "Workspace not found.");
      await transaction.workspaceSettings.upsert({ where: { workspaceId }, update: settings, create: { workspaceId, ...settings } });
      return transaction.workspace.findUniqueOrThrow({ where: { id: workspaceId }, include: { settings: true } });
    });
    return Response.json({ workspace: serializeWorkspace(workspace) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
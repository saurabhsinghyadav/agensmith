import { z } from "zod";
import { ApiError, apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { workspaceNameSchema } from "@/lib/agensmith/workspace-contracts";
import { serializeWorkspace } from "@/lib/agensmith/workspaces";

type Context = { params: Promise<{ workspaceId: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const workspaceId = z.uuid().parse((await context.params).workspaceId);
    const { name } = await readBody(request, workspaceNameSchema);
    const workspace = await getDatabase().$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (!await transaction.workspace.findFirst({ where: { id: workspaceId, ownerId: user.id } })) throw new ApiError(404, "Workspace not found.");
      if (await transaction.workspace.findFirst({ where: { ownerId: user.id, id: { not: workspaceId }, name: { equals: name, mode: "insensitive" } } })) throw new ApiError(409, "A workspace with this name already exists.");
      return transaction.workspace.update({ where: { id: workspaceId, ownerId: user.id }, data: { name }, include: { settings: true } });
    });
    return Response.json({ workspace: serializeWorkspace(workspace) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const workspaceId = z.uuid().parse((await context.params).workspaceId);
    await getDatabase().$transaction(async (transaction) => {
      // The same owner lock is used by chat preparation and project creation.
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (!await transaction.workspace.findFirst({ where: { id: workspaceId, ownerId: user.id } })) throw new ApiError(404, "Workspace not found.");
      if (await transaction.chatSession.count({ where: { workspaceId, leaseExpiresAt: { gt: new Date() } } })) throw new ApiError(409, "Wait for active replies to finish before deleting this workspace.");
      if (await transaction.project.count({ where: { workspaceId } })) throw new ApiError(409, "This workspace has connected repositories. Remove or move them before deleting it.");
      await transaction.workspace.delete({ where: { id: workspaceId, ownerId: user.id } });
    });
    return new Response(null, { status: 204 });
  } catch (error) { return apiError(error); }
}
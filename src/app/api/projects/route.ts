import { z } from "zod";
import { ApiError, apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { requireWorkspace } from "@/lib/agensmith/workspaces";
import { getDatabase } from "@/lib/db";
import { projectSchema } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const workspaceId = z.uuid().parse(new URL(request.url).searchParams.get("workspaceId"));
    await requireWorkspace(user.id, workspaceId);
    const projects = await getDatabase().project.findMany({ where: { ownerId: user.id, workspaceId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, name: true, repositoryUrl: true, branch: true } });
    return Response.json({ projects }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await readBody(request, projectSchema);
    const project = await getDatabase().$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (!await transaction.workspace.findFirst({ where: { id: input.workspaceId, ownerId: user.id } })) throw new ApiError(404, "Workspace not found.");
      return transaction.project.upsert({
        where: { workspaceId_repositoryUrl_branch: { workspaceId: input.workspaceId, repositoryUrl: input.repositoryUrl, branch: input.branch } },
        update: { name: input.name },
        create: { ...input, ownerId: user.id },
        select: { id: true, name: true, repositoryUrl: true, branch: true },
      });
    });
    return Response.json({ project }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
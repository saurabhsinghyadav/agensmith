import { ApiError, apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { workspaceNameSchema } from "@/lib/agensmith/workspace-contracts";
import { serializeWorkspace } from "@/lib/agensmith/workspaces";

export async function GET() {
  try {
    const user = await requireUser();
    const workspaces = await getDatabase().workspace.findMany({ where: { ownerId: user.id }, include: { settings: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100 });
    return Response.json({ workspaces: workspaces.map(serializeWorkspace) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { name } = await readBody(request, workspaceNameSchema);
    const workspace = await getDatabase().$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (await transaction.workspace.count({ where: { ownerId: user.id } }) >= 100) throw new ApiError(429, "You can create up to 100 workspaces.");
      if (await transaction.workspace.findFirst({ where: { ownerId: user.id, name: { equals: name, mode: "insensitive" } } })) throw new ApiError(409, "A workspace with this name already exists.");
      return transaction.workspace.create({ data: { ownerId: user.id, name, settings: { create: {} } }, include: { settings: true } });
    });
    return Response.json({ workspace: serializeWorkspace(workspace) }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
import { z } from "zod";
import { ApiError, apiError, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { requireWorkspace } from "@/lib/agensmith/workspaces";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const user = await requireUser();
    const workspaceId = z.uuid().parse((await context.params).workspaceId);
    await requireWorkspace(user.id, workspaceId);
    const cursor = z.uuid().nullable().parse(new URL(request.url).searchParams.get("cursor"));
    // The cursor must belong to this workspace, not an arbitrary global session.
    const anchor = cursor ? await getDatabase().chatSession.findFirst({ where: { id: cursor, workspaceId }, select: { id: true, updatedAt: true } }) : null;
    if (cursor && !anchor) throw new ApiError(400, "This history page changed. Reload the conversation list.");
    const sessions = await getDatabase().chatSession.findMany({
      where: { workspaceId, ...(anchor ? { OR: [{ updatedAt: { lt: anchor.updatedAt } }, { updatedAt: anchor.updatedAt, id: { lt: anchor.id } }] } : {}) },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 21,
      select: { id: true, title: true, mode: true, updatedAt: true },
    });
    const page = sessions.slice(0, 20);
    return Response.json({ sessions: page.map((session) => ({ ...session, updatedAt: session.updatedAt.getTime() })), nextCursor: sessions.length > 20 ? page.at(-1)!.id : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
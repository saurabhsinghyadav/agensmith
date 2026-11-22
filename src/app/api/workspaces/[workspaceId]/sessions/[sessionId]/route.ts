import { z } from "zod";
import { ApiError, apiError, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { storedMessageSchema } from "@/lib/agensmith/workspace-contracts";

type Context = { params: Promise<{ workspaceId: string; sessionId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const user = await requireUser();
    const parameters = await context.params;
    const workspaceId = z.uuid().parse(parameters.workspaceId);
    const sessionId = z.uuid().parse(parameters.sessionId);
    const session = await getDatabase().chatSession.findFirst({
      where: { id: sessionId, workspaceId, workspace: { ownerId: user.id } },
      include: { messages: { orderBy: { position: "asc" }, take: 80 } },
    });
    if (!session) throw new ApiError(404, "Conversation not found.");
    return Response.json({ session: { id: session.id, title: session.title, mode: session.mode, updatedAt: session.updatedAt.getTime(), messages: session.messages.map((message) => storedMessageSchema.parse({ id: message.id, role: message.role, parts: message.parts })) } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
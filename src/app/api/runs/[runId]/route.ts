import { apiError, requireUser } from "@/lib/api";
import { getOwnedRun, serializeRun } from "@/lib/agensmith/runs";

export async function GET(_request: Request, context: { params: Promise<{ runId: string }> }) {
  try {
    const user = await requireUser();
    const { runId } = await context.params;
    return Response.json({ run: serializeRun(await getOwnedRun(runId, user.id)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
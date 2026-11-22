import { apiError, assertSameOrigin, requireUser } from "@/lib/api";
import { cancelRun } from "@/lib/agensmith/runs";

export async function POST(request: Request, context: { params: Promise<{ runId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { runId } = await context.params;
    await cancelRun(runId, user.id);
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
import { apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { decideApproval } from "@/lib/agensmith/runs";
import { approvalSchema } from "@/lib/validation";

export async function POST(request: Request, context: { params: Promise<{ runId: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { runId } = await context.params;
    await decideApproval(runId, user.id, await readBody(request, approvalSchema));
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
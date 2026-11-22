import { z } from "zod";
import { apiError, assertSameOrigin, readBody, requireUser } from "@/lib/api";
import { requireWorkspace } from "@/lib/agensmith/workspaces";
import { createRun, listOwnedRuns } from "@/lib/agensmith/runs";
import { runSchema } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const workspaceId = z.uuid().parse(new URL(request.url).searchParams.get("workspaceId"));
    await requireWorkspace(user.id, workspaceId);
    return Response.json({ runs: await listOwnedRuns(user.id, workspaceId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await readBody(request, runSchema);
    return Response.json({ run: await createRun(user.id, input) }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
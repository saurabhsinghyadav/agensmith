import { setTimeout as delay } from "node:timers/promises";
import { apiError, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { getOwnedRun, serializeRun } from "@/lib/agensmith/runs";
import { isTerminal } from "@/lib/agensmith/contracts";

export async function GET(request: Request, context: { params: Promise<{ runId: string }> }) {
  try {
    const user = await requireUser();
    const { runId } = await context.params;
    await getOwnedRun(runId, user.id);
    const requestedCursor = Number(request.headers.get("last-event-id") ?? new URL(request.url).searchParams.get("after") ?? 0);
    let cursor = Number.isSafeInteger(requestedCursor) && requestedCursor >= 0 ? requestedCursor : 0;
    let cancelled = false;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let updatedAt = "";
        const deadline = Date.now() + 50000;
        function send(type: string, data: unknown, eventId?: number) {
          if (!cancelled && !request.signal.aborted) controller.enqueue(encoder.encode(`${eventId ? `id: ${eventId}\n` : ""}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
        }
        try {
          while (!cancelled && !request.signal.aborted && Date.now() < deadline) {
            const run = await getDatabase().run.findFirst({ where: { id: runId, ownerId: user.id }, select: { updatedAt: true, status: true } });
            if (!run) break;
            const events = await getDatabase().event.findMany({ where: { runId, id: { gt: cursor } }, orderBy: { id: "asc" }, take: 100 });
            for (const event of events) {
              send("activity", event, event.id);
              cursor = event.id;
            }
            if (updatedAt !== run.updatedAt.toISOString()) {
              updatedAt = run.updatedAt.toISOString();
              send("snapshot", serializeRun(await getOwnedRun(runId, user.id)));
            }
            if (isTerminal(run.status) && events.length < 100) {
              send("done", { status: run.status });
              break;
            }
            if (events.length === 100) continue;
            send("heartbeat", { connected: true });
            await delay(2000, undefined, { signal: request.signal });
          }
        } catch {
          if (!request.signal.aborted && !cancelled) send("stream-error", { message: "Live connection interrupted. Reconnecting…" });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "private, no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" } });
  } catch (error) {
    return apiError(error);
  }
}
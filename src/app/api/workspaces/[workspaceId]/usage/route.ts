import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { apiError, requireUser } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import { requireWorkspace } from "@/lib/agensmith/workspaces";
import type { UsageView } from "@/lib/agensmith/workspace-contracts";

type Context = { params: Promise<{ workspaceId: string }> };
type Totals = { requests: bigint; completed: bigint; failed: bigint; pending: bigint; inputTokens: bigint; outputTokens: bigint; toolCalls: bigint; reportedRequests: bigint; averageDurationMs: number | null };

export async function GET(_request: Request, context: Context) {
  try {
    const user = await requireUser();
    const workspaceId = z.uuid().parse((await context.params).workspaceId);
    await requireWorkspace(user.id, workspaceId);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const filter = Prisma.sql`"workspaceId" = ${workspaceId}::uuid AND "createdAt" >= ${since}`;
    const database = getDatabase();
    const [totals, daily, models, pipeline, completedRuns] = await database.$transaction([
      database.$queryRaw<Totals[]>(Prisma.sql`SELECT COUNT(*) AS requests, COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed,
        COUNT(*) FILTER (WHERE status IN ('FAILED', 'CANCELLED') OR (status = 'PENDING' AND "createdAt" < NOW() - INTERVAL '5 minutes')) AS failed,
        COUNT(*) FILTER (WHERE status = 'PENDING' AND "createdAt" >= NOW() - INTERVAL '5 minutes') AS pending,
        COALESCE(SUM("inputTokens"), 0)::bigint AS "inputTokens", COALESCE(SUM("outputTokens"), 0)::bigint AS "outputTokens",
        COALESCE(SUM("toolCalls"), 0)::bigint AS "toolCalls", COUNT(*) FILTER (WHERE "usageReported") AS "reportedRequests",
        AVG("durationMs")::double precision AS "averageDurationMs" FROM "UsageEvent" WHERE ${filter}`),
      database.$queryRaw<{ date: string; requests: bigint; inputTokens: bigint; outputTokens: bigint }[]>(Prisma.sql`SELECT to_char("createdAt", 'YYYY-MM-DD') AS date, COUNT(*) AS requests,
        COALESCE(SUM("inputTokens"), 0)::bigint AS "inputTokens", COALESCE(SUM("outputTokens"), 0)::bigint AS "outputTokens"
        FROM "UsageEvent" WHERE ${filter} GROUP BY 1 ORDER BY 1`),
      database.$queryRaw<{ model: string; requests: bigint; inputTokens: bigint; outputTokens: bigint }[]>(Prisma.sql`SELECT model, COUNT(*) AS requests,
        COALESCE(SUM("inputTokens"), 0)::bigint AS "inputTokens", COALESCE(SUM("outputTokens"), 0)::bigint AS "outputTokens"
        FROM "UsageEvent" WHERE ${filter} GROUP BY model ORDER BY requests DESC LIMIT 50`),
      database.run.aggregate({ where: { ownerId: user.id, project: { workspaceId }, createdAt: { gte: since } }, _count: true, _sum: { inputTokens: true, outputTokens: true, toolCalls: true } }),
      database.run.count({ where: { ownerId: user.id, project: { workspaceId }, createdAt: { gte: since }, status: "COMPLETED" } }),
    ], { isolationLevel: "RepeatableRead" });
    const total = totals[0];
    const usage: UsageView = {
      periodDays: 30, requests: Number(total.requests), completed: Number(total.completed), failed: Number(total.failed), pending: Number(total.pending),
      inputTokens: Number(total.inputTokens), outputTokens: Number(total.outputTokens), toolCalls: Number(total.toolCalls), reportedRequests: Number(total.reportedRequests), averageDurationMs: total.averageDurationMs,
      daily: daily.map((day) => ({ date: day.date, requests: Number(day.requests), inputTokens: Number(day.inputTokens), outputTokens: Number(day.outputTokens) })),
      models: models.map((model) => ({ model: model.model, requests: Number(model.requests), inputTokens: Number(model.inputTokens), outputTokens: Number(model.outputTokens) })),
      pipeline: { runs: pipeline._count, completed: completedRuns, inputTokens: pipeline._sum.inputTokens ?? 0, outputTokens: pipeline._sum.outputTokens ?? 0, toolCalls: pipeline._sum.toolCalls ?? 0 },
    };
    return Response.json({ usage }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
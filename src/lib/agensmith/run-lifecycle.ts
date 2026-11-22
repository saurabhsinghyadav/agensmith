import { Prisma, type Run } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { redact } from "@/lib/workspace/sandbox";
import config from "../../../agensmith.config";

export async function withLease<T>(runId: string, leaseOwner: string, operation: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return getDatabase().$transaction(async (transaction) => {
    const rows = await transaction.$queryRaw<{ id: string }[]>`SELECT id FROM "Run" WHERE id = ${runId} AND status = 'RUNNING' AND "leaseOwner" = ${leaseOwner} AND "leaseExpiresAt" > NOW() FOR UPDATE`;
    if (!rows.length) throw new Error("Execution lease lost or run cancelled.");
    return operation(transaction);
  });
}

export async function claimRun(leaseOwner: string): Promise<Run | null> {
  // Serialize the tiny claim transaction so owner concurrency is correct across replicas.
  // Execution itself remains concurrent across different owners.
  return getDatabase().$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(714029)`;
    const rows = await transaction.$queryRaw<Run[]>`
    UPDATE "Run" SET status = 'RUNNING', "leaseOwner" = ${leaseOwner},
      "leaseExpiresAt" = NOW() + ${config.worker.leaseMs} * INTERVAL '1 millisecond', "startedAt" = NOW(),
      "updatedAt" = NOW(), attempts = attempts + 1
    WHERE id = (
      SELECT candidate.id FROM "Run" candidate
      WHERE candidate.status = 'QUEUED' AND NOT EXISTS (
        SELECT 1 FROM "Run" active WHERE active."ownerId" = candidate."ownerId" AND active.status = 'RUNNING'
      ) ORDER BY candidate."createdAt" ASC FOR UPDATE SKIP LOCKED LIMIT 1
    ) RETURNING *`;
    return rows[0] ?? null;
  });
}

export async function recordEvent(runId: string, leaseOwner: string, type: string, message: string, stage?: string) {
  await withLease(runId, leaseOwner, async (transaction) => {
    await transaction.event.create({ data: { runId, type, message: redact(message), stage } });
  });
}

export async function failRun(runId: string, leaseOwner: string, message: string) {
  await withLease(runId, leaseOwner, async (transaction) => {
    await transaction.stage.updateMany({ where: { runId, status: "RUNNING" }, data: { status: "FAILED", finishedAt: new Date() } });
    await transaction.run.update({ where: { id: runId }, data: { status: "FAILED", error: redact(message, 2000), finishedAt: new Date(), leaseOwner: null, leaseExpiresAt: null } });
    await transaction.event.create({ data: { runId, type: "error", message: redact(message, 2000) } });
  });
}

export async function recoverStaleRuns() {
  // Do not replay a partially executed coding stage: its effects may not be idempotent.
  await getDatabase().$transaction(async (transaction) => {
    const stale = await transaction.$queryRaw<{ id: string }[]>`SELECT id FROM "Run" WHERE status = 'RUNNING' AND "leaseExpiresAt" < NOW() FOR UPDATE SKIP LOCKED LIMIT 20`;
    for (const { id } of stale) {
      await transaction.run.update({ where: { id }, data: { status: "FAILED", error: "Worker heartbeat expired. Execution stopped; inspect the audit trail before starting another run.", finishedAt: new Date(), leaseOwner: null, leaseExpiresAt: null } });
      await transaction.stage.updateMany({ where: { runId: id, status: "RUNNING" }, data: { status: "FAILED", finishedAt: new Date() } });
      await transaction.event.create({ data: { runId: id, type: "error", message: "Stale worker lease recovered. Automatic replay is disabled to prevent duplicate side effects. The sandbox has a hard 20-minute lifetime." } });
    }
  });
}
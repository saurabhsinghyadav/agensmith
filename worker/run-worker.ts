import "dotenv/config";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { getDatabase } from "../src/lib/db";
import { claimRun, failRun, recoverStaleRuns } from "../src/lib/agensmith/run-lifecycle";
import { executeRun } from "../src/lib/agensmith/orchestrator";
import { assertRuntimeConfigured } from "../src/lib/workspace/sandbox";
import config from "../agensmith.config";

const workerId = randomUUID();
const shutdown = new AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function main() {
  assertRuntimeConfigured();
  const database = getDatabase();
  console.info(`[agensmith] Worker ${workerId} ready.`);
  while (!shutdown.signal.aborted) {
    try {
      await recoverStaleRuns();
      const run = await claimRun(workerId);
      if (!run) {
        await delay(config.worker.pollMs, undefined, { signal: shutdown.signal });
        continue;
      }
      const execution = new AbortController();
      const signal = AbortSignal.any([shutdown.signal, execution.signal, AbortSignal.timeout(config.pipeline.maxRunMs)]);
      const heartbeat = (async () => {
        while (!signal.aborted) {
          await delay(config.worker.heartbeatMs, undefined, { signal });
          const result = await database.run.updateMany({ where: { id: run.id, status: "RUNNING", leaseOwner: workerId, leaseExpiresAt: { gt: new Date() } }, data: { leaseExpiresAt: new Date(Date.now() + config.worker.leaseMs) } });
          if (!result.count) execution.abort();
        }
      })().catch(() => execution.abort());
      try {
        await executeRun(run, workerId, signal);
      } catch (error) {
        const message = shutdown.signal.aborted ? "Worker shut down. Run stopped safely; start a new run after reviewing the audit trail." : error instanceof Error ? error.message : "Execution failed.";
        await failRun(run.id, workerId, message).catch(() => {
          // Cancellation, approval pause or lease loss already owns the terminal transition.
        });
      } finally {
        execution.abort();
        await heartbeat;
      }
    } catch {
      if (!shutdown.signal.aborted) {
        console.error("[agensmith] Worker cycle failed. Check database connectivity.");
        await delay(5000, undefined, { signal: shutdown.signal }).catch(() => {});
      }
    }
  }
  await database.$disconnect();
}

main().catch(() => {
  console.error("[agensmith] Worker cannot start. Configure PostgreSQL, LiteLLM and the isolated sandbox credentials.");
  process.exitCode = 1;
});
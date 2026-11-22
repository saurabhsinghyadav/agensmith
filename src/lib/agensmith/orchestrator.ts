import type { Run } from "@/generated/prisma/client";
import { getDatabase } from "@/lib/db";
import { createAgentRuntime } from "@/lib/agensmith/agent-runtime";
import { recordEvent, withLease } from "@/lib/agensmith/run-lifecycle";
import type { StageKey } from "@/lib/agensmith/contracts";
import { redact } from "@/lib/workspace/sandbox";
import config from "../../../agensmith.config";

export async function executeRun(run: Run, leaseOwner: string, signal: AbortSignal) {
  const project = await getDatabase().project.findUniqueOrThrow({ where: { id: run.projectId } });
  const runtime = await createAgentRuntime({ runId: run.id, projectId: project.id, repositoryUrl: project.repositoryUrl, branch: project.branch, leaseOwner, signal });

  async function startStage(key: StageKey) {
    await withLease(run.id, leaseOwner, async (transaction) => {
      await transaction.run.update({ where: { id: run.id }, data: { currentStage: key } });
      await transaction.stage.update({ where: { runId_key: { runId: run.id, key } }, data: { status: "RUNNING", startedAt: new Date(), finishedAt: null } });
      await transaction.event.create({ data: { runId: run.id, stage: key, type: "stage", message: `${key.charAt(0).toUpperCase() + key.slice(1)} started.` } });
    });
  }

  async function finishStage(key: StageKey, output: string) {
    await withLease(run.id, leaseOwner, async (transaction) => {
      await transaction.stage.update({ where: { runId_key: { runId: run.id, key } }, data: { status: "COMPLETED", output: redact(output), finishedAt: new Date() } });
      await transaction.artifact.upsert({ where: { runId_name: { runId: run.id, name: `${key}.md` } }, create: { runId: run.id, name: `${key}.md`, kind: "report", content: redact(output) }, update: { content: redact(output) } });
      // Updating the run invalidates the SSE snapshot after stage/artifact changes.
      await transaction.run.update({ where: { id: run.id }, data: { updatedAt: new Date() } });
      await transaction.event.create({ data: { runId: run.id, stage: key, type: "stage", message: `${key.charAt(0).toUpperCase() + key.slice(1)} completed.` } });
    });
  }

  async function agentStage(key: StageKey, instruction: string) {
    await startStage(key);
    const output = await runtime.runStage(key, instruction);
    await finishStage(key, output);
    return output;
  }

  try {
    await recordEvent(run.id, leaseOwner, "worker", `Worker claimed run. Limits: ${config.pipeline.maxRunMs / 60000} minutes, ${config.pipeline.maxToolCalls} tool calls, ${config.pipeline.maxObservedTokens} observed tokens; ${config.pipeline.verificationRepairAttempts} verification repair attempt(s).`);
    const task = `Task: ${run.title}\n\nRequirements:\n${run.prompt}`;
    await agentStage("intake", `${task}\n\nNormalize acceptance criteria, constraints and blocking questions. Read-only. Do not modify files.`);
    await agentStage("plan", "Inspect ./repository and produce an ordered implementation plan with dependencies and risks. Read-only.");
    await agentStage("design", "Inspect relevant existing code and produce a minimal design/change plan. Reuse conventions. Read-only.");
    await agentStage("build", "Implement the task in ./repository following the plan. Do not commit, push, merge or deploy. Document the changes and limitations.");
    await startStage("verify");
    let verification = await runtime.verify();
    for (let repairAttempt = 0; !verification.passed && repairAttempt < config.pipeline.verificationRepairAttempts; repairAttempt += 1) {
      await recordEvent(run.id, leaseOwner, "verification", verification.output, "verify");
      await withLease(run.id, leaseOwner, async (transaction) => {
        await transaction.run.update({ where: { id: run.id }, data: { verificationTry: { increment: 1 } } });
        await transaction.stage.update({ where: { runId_key: { runId: run.id, key: "verify" } }, data: { status: "PENDING" } });
      });
      await agentStage("build", `Verification failed. Repair only the failures below. Do not remove checks or weaken assertions to make them pass.\n${verification.output}`);
      await startStage("verify");
      verification = await runtime.verify();
    }
    await withLease(run.id, leaseOwner, async (transaction) => {
      await transaction.artifact.upsert({ where: { runId_name: { runId: run.id, name: "verification.txt" } }, create: { runId: run.id, name: "verification.txt", kind: "verification", content: redact(verification.output) }, update: { content: redact(verification.output) } });
    });
    if (!verification.passed) throw new Error(`Verification did not pass after ${config.pipeline.verificationRepairAttempts} repair attempt(s).\n${verification.output}`);
    await finishStage("verify", verification.output);
    await agentStage("review", `Review the implementation against acceptance criteria. Report risks, missing coverage and unresolved questions. Read-only. Verification evidence:\n${verification.output}`);
    const patch = await runtime.capturePatch();
    await withLease(run.id, leaseOwner, async (transaction) => {
      await transaction.artifact.create({ data: { runId: run.id, name: "changes.patch", kind: "patch", content: patch || "No repository changes were produced." } });
      await transaction.approval.create({ data: { runId: run.id, kind: "HANDOFF" } });
      await transaction.run.update({ where: { id: run.id }, data: { status: "AWAITING_APPROVAL", currentStage: "deliver", leaseOwner: null, leaseExpiresAt: null } });
      await transaction.event.create({ data: { runId: run.id, type: "approval", stage: "deliver", message: "Review package ready. Inspect reports and patch before accepting the handoff. No push, merge or deployment will occur." } });
    });
  } finally {
    await runtime.destroy();
  }
}
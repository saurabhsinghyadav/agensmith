import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api";
import { getDatabase } from "@/lib/db";
import type { RunView } from "@/lib/agensmith/contracts";
import config from "../../../agensmith.config";

export const runInclude = {
  project: true,
  stages: { orderBy: { position: "asc" as const } },
  approvals: { orderBy: { createdAt: "asc" as const } },
  artifacts: true,
} satisfies Prisma.RunInclude;

export const runSummaryInclude = {
  project: { select: { id: true, name: true, repositoryUrl: true, branch: true } },
  stages: { orderBy: { position: "asc" as const }, select: { key: true, position: true, status: true } },
  approvals: { select: { id: true, kind: true, status: true } },
  artifacts: { select: { id: true, name: true, kind: true } },
} satisfies Prisma.RunInclude;

type StoredRun = Prisma.RunGetPayload<{ include: typeof runInclude }> | Prisma.RunGetPayload<{ include: typeof runSummaryInclude }>;

export function serializeRun(run: StoredRun): RunView {
  return {
    id: run.id,
    title: run.title,
    prompt: run.prompt,
    status: run.status,
    currentStage: run.currentStage,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    toolCalls: run.toolCalls,
    error: run.error,
    project: { id: run.project.id, name: run.project.name, repositoryUrl: run.project.repositoryUrl, branch: run.project.branch },
    stages: run.stages.map((stage) => ({ key: stage.key, position: stage.position, status: stage.status, output: "output" in stage ? stage.output : null })),
    approvals: run.approvals.map(({ id, kind, status }) => ({ id, kind, status })),
    artifacts: run.artifacts.map((artifact) => ({ id: artifact.id, name: artifact.name, kind: artifact.kind, content: "content" in artifact ? artifact.content : "" })),
  };
}

export async function listOwnedRuns(ownerId: string, workspaceId: string) {
  const [recent, unfinished] = await Promise.all([
    getDatabase().run.findMany({ where: { ownerId, project: { workspaceId } }, orderBy: { createdAt: "desc" }, take: 30, include: runSummaryInclude }),
    getDatabase().run.findMany({ where: { ownerId, project: { workspaceId }, status: { in: ["QUEUED", "RUNNING", "AWAITING_APPROVAL"] } }, orderBy: { createdAt: "desc" }, take: 5, include: runSummaryInclude }),
  ]);
  // Never hide an older pending approval behind the recent-history window.
  const uniqueRuns = new Map([...recent, ...unfinished].map((run) => [run.id, run]));
  return [...uniqueRuns.values()].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime()).map(serializeRun);
}

export async function getOwnedRun(id: string, ownerId: string) {
  const run = await getDatabase().run.findFirst({ where: { id, ownerId }, include: runInclude });
  if (!run) throw new ApiError(404, "Run not found.");
  return run;
}

export async function createRun(ownerId: string, input: { workspaceId: string; projectId: string; title: string; prompt: string }) {
  const { workspaceId, ...runInput } = input;
  return getDatabase().$transaction(async (transaction) => {
    // Serialize submissions per owner across API replicas, without adding Redis.
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
    const project = await transaction.project.findFirst({ where: { id: input.projectId, ownerId, workspaceId, workspace: { ownerId } } });
    if (!project) throw new ApiError(404, "Project not found.");
    const activeRuns = await transaction.run.count({ where: { ownerId, status: { in: ["QUEUED", "RUNNING", "AWAITING_APPROVAL"] } } });
    if (activeRuns >= config.pipeline.maxActiveRunsPerOwner) throw new ApiError(429, `You can have up to ${config.pipeline.maxActiveRunsPerOwner} unfinished runs. Complete or cancel an existing run first.`);
    const recentRuns = await transaction.run.count({ where: { ownerId, createdAt: { gte: new Date(Date.now() - 3600000) } } });
    if (recentRuns >= config.pipeline.maxRunsPerHour) throw new ApiError(429, "Hourly run limit reached. Try again later.");
    const run = await transaction.run.create({
      data: {
        ...runInput,
        ownerId,
        stages: { create: config.pipeline.stages.map((stage, position) => ({ key: stage.key, position })) },
        approvals: { create: { kind: "EXECUTION" } },
        events: { create: { type: "approval", message: "Run created. Approval is required before isolated repository execution." } },
      },
      include: runInclude,
    });
    return serializeRun(run);
  });
}

export async function cancelRun(id: string, ownerId: string) {
  await getOwnedRun(id, ownerId);
  await getDatabase().$transaction(async (transaction) => {
    const result = await transaction.run.updateMany({
      where: { id, ownerId, status: { in: ["QUEUED", "RUNNING", "AWAITING_APPROVAL"] } },
      data: { status: "CANCELLED", finishedAt: new Date() },
    });
    if (!result.count) throw new ApiError(409, "This run has already finished.");
    await transaction.approval.updateMany({ where: { runId: id, status: "PENDING" }, data: { status: "REJECTED", decidedBy: ownerId, decidedAt: new Date() } });
    await transaction.stage.updateMany({ where: { runId: id, status: { in: ["PENDING", "RUNNING"] } }, data: { status: "SKIPPED", finishedAt: new Date() } });
    await transaction.event.create({ data: { runId: id, type: "cancelled", message: "Cancellation requested. The worker will terminate active sandbox execution." } });
  });
}

export async function decideApproval(id: string, ownerId: string, input: { approvalId: string; decision: "approve" | "reject" }) {
  await getDatabase().$transaction(async (transaction) => {
    // Row lock makes competing approval/cancellation requests atomic.
    await transaction.$queryRaw`SELECT id FROM "Run" WHERE id = ${id} AND "ownerId" = ${ownerId}::uuid FOR UPDATE`;
    const run = await transaction.run.findFirst({ where: { id, ownerId } });
    if (!run) throw new ApiError(404, "Run not found.");
    if (run.status !== "AWAITING_APPROVAL") throw new ApiError(409, "This run is not waiting for approval.");
    const approval = await transaction.approval.findFirst({ where: { id: input.approvalId, runId: id, status: "PENDING" } });
    if (!approval) throw new ApiError(409, "This approval has already been resolved.");
    const approved = input.decision === "approve";
    const delivered = approved && approval.kind === "HANDOFF";
    await transaction.approval.update({ where: { id: approval.id }, data: { status: approved ? "APPROVED" : "REJECTED", decidedBy: ownerId, decidedAt: new Date() } });
    await transaction.run.update({ where: { id }, data: { status: !approved ? "CANCELLED" : delivered ? "COMPLETED" : "QUEUED", finishedAt: !approved || delivered ? new Date() : null } });
    if (!approved) await transaction.stage.updateMany({ where: { runId: id, status: "PENDING" }, data: { status: "SKIPPED", finishedAt: new Date() } });
    if (delivered) await transaction.stage.update({ where: { runId_key: { runId: id, key: "deliver" } }, data: { status: "COMPLETED", finishedAt: new Date(), output: "Review handoff accepted. No remote push, merge or deployment was performed." } });
    await transaction.event.create({ data: { runId: id, type: "approval", message: `${approval.kind === "HANDOFF" ? "Review handoff" : "Sandbox execution"} ${approved ? "approved" : "rejected"}.${delivered ? " Run completed without remote Git or deployment actions." : ""}` } });
  });
}
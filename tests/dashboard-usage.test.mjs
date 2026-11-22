import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { installServerMocks, ownerId, routeContext, workspaceId } from "./helpers/server.mjs";

const { database, getCurrentUser, reset } = installServerMocks();
mock.module(new URL("../src/lib/auth/local-development.ts", import.meta.url), { namedExports: { isLocalDevelopmentAllowed: async () => false } });
mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url), { namedExports: { isAuthConfigured: () => false } });
mock.module(new URL("../src/lib/workspace/docker-chat.ts", import.meta.url), { namedExports: { getChatConfigurationIssue: () => "Configure the test gateway." } });
const { getDashboardData } = await import("../src/lib/agensmith/dashboard.ts");
const { GET } = await import("../src/app/api/workspaces/[workspaceId]/usage/route.ts");
beforeEach(reset);

describe("dashboard serialization", () => {
  it("does not preload account-wide projects or expose server configuration", async () => {
    const data = await getDashboardData();
    assert.deepEqual(data.projects, []);
    assert.deepEqual(data.runs, []);
    assert.equal(data.chat.ready, false);
    assert.equal(data.chat.setupMessage, "Configure the test gateway.");
    assert.deepEqual(Object.keys(data.settings).sort(), ["maxWorkspaceBytes", "requestTimeoutMs", "requestsPerMinute", "sessionTtlMs"]);
    assert.doesNotMatch(JSON.stringify(data), /postgresql:|apiKey|oidcToken|PublishableKey/);
    assert.equal(database.run.findMany.mock.callCount(), 0);
  });
});

describe("workspace usage reporting", () => {
  it("requires an authenticated owner of the requested workspace", async () => {
    getCurrentUser.mock.mockImplementation(async () => null);
    assert.equal((await GET(new Request("http://localhost:3000/api"), routeContext())).status, 401);
    reset();
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    assert.equal((await GET(new Request("http://localhost:3000/api"), routeContext())).status, 404);
    assert.equal(database.$transaction.mock.callCount(), 0);
  });
  it("serializes database bigint counters and null aggregate sums safely", async () => {
    database.$queryRaw.mock.mockImplementationOnce(async () => [{ requests: 3n, completed: 1n, failed: 1n, pending: 1n, inputTokens: 20n, outputTokens: 30n, toolCalls: 2n, reportedRequests: 2n, averageDurationMs: 100 }], 0);
    database.$queryRaw.mock.mockImplementationOnce(async () => [{ date: "2026-01-01", requests: 3n, inputTokens: 20n, outputTokens: 30n }], 1);
    database.$queryRaw.mock.mockImplementationOnce(async () => [{ model: "provider/model", requests: 3n, inputTokens: 20n, outputTokens: 30n }], 2);
    database.run.aggregate.mock.mockImplementation(async () => ({ _count: 0, _sum: { inputTokens: null, outputTokens: null, toolCalls: null } }));
    database.run.count.mock.mockImplementation(async () => 0);
    const response = await GET(new Request("http://localhost:3000/api"), routeContext());
    assert.equal(response.status, 200);
    const { usage } = await response.json();
    assert.equal(usage.requests, 3);
    assert.equal(usage.daily[0].requests, 3);
    assert.equal(usage.models[0].inputTokens, 20);
    assert.deepEqual(usage.pipeline, { runs: 0, completed: 0, inputTokens: 0, outputTokens: 0, toolCalls: 0 });
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(database.run.aggregate.mock.calls[0].arguments[0].where.project, { workspaceId });
    assert.equal(database.run.aggregate.mock.calls[0].arguments[0].where.ownerId, ownerId);
    assert.equal(database.$transaction.mock.calls[0].arguments[1].isolationLevel, "RepeatableRead");
  });
});
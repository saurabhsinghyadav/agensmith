import { mock } from "node:test";
import config from "../../agensmith.config.ts";

export const ownerId = "00000000-0000-4000-8000-000000000001";
export const workspaceId = "00000000-0000-4000-8000-000000000002";
export const sessionId = "00000000-0000-4000-8000-000000000003";
export const projectId = "cjld2cjxh0000qzrmn831i7rn";
export const user = { id: ownerId, email: "member@example.com", provider: "supabase" };
export const workspace = { id: workspaceId, ownerId, name: "Engineering", settings: null };

export function installServerMocks() {
  const database = {};
  const methods = ["findFirst", "findUnique", "findUniqueOrThrow", "findMany", "count", "create", "update", "updateMany", "upsert", "delete", "deleteMany", "aggregate"];
  for (const model of ["workspace", "workspaceSettings", "project", "run", "stage", "approval", "event", "chatSession", "chatMessage", "usageEvent"]) {
    database[model] = Object.fromEntries(methods.map((method) => [method, mock.fn(async () => undefined)]));
  }
  database.$executeRaw = mock.fn(async () => 1);
  database.$queryRaw = mock.fn(async () => []);
  database.$transaction = mock.fn(async (operation) => typeof operation === "function" ? operation(database) : Promise.all(operation));
  const getCurrentUser = mock.fn(async () => user);
  const syncDatabaseUser = mock.fn(async () => undefined);
  mock.module(new URL("../../src/lib/db.ts", import.meta.url), { namedExports: { getDatabase: () => database } });
  mock.module(new URL("../../src/lib/auth/server.ts", import.meta.url), { namedExports: { getCurrentUser } });
  mock.module(new URL("../../src/lib/auth/sync-user.ts", import.meta.url), { namedExports: { syncDatabaseUser } });

  function reset() {
    for (const model of ["workspace", "workspaceSettings", "project", "run", "stage", "approval", "event", "chatSession", "chatMessage", "usageEvent"]) {
      for (const method of methods) {
        database[model][method].mock.resetCalls();
        database[model][method].mock.mockImplementation(async () => undefined);
      }
    }
    database.$queryRaw.mock.resetCalls();
    database.$queryRaw.mock.mockImplementation(async () => []);
    database.$executeRaw.mock.resetCalls();
    database.$transaction.mock.resetCalls();
    getCurrentUser.mock.resetCalls();
    getCurrentUser.mock.mockImplementation(async () => user);
    syncDatabaseUser.mock.resetCalls();
    syncDatabaseUser.mock.mockImplementation(async () => undefined);
    // A fake value passes configuration checks; the real database module is mocked.
    config.database.url = "postgresql://test.invalid/offline";
    database.workspace.findFirst.mock.mockImplementation(async () => workspace);
  }
  reset();
  return { database, getCurrentUser, syncDatabaseUser, reset };
}

export function jsonRequest(path, body, options = {}) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { origin: "http://localhost:3000", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...options,
  });
}

export function routeContext(parameters = {}) {
  return { params: Promise.resolve({ workspaceId, sessionId, runId: "run-1", ...parameters }) };
}

export function storedRun(overrides = {}) {
  return {
    id: "run-1", ownerId, title: "Implement a feature", prompt: "Add a useful feature with validation.",
    status: "AWAITING_APPROVAL", currentStage: "intake",
    createdAt: new Date("2026-01-01T00:00:00Z"), startedAt: null, finishedAt: null,
    inputTokens: 0, outputTokens: 0, toolCalls: 0, error: null,
    project: { id: projectId, name: "Example", repositoryUrl: "https://github.com/example/project", branch: "main", workspaceId },
    stages: [], approvals: [], artifacts: [], ...overrides,
  };
}
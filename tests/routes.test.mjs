import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { installServerMocks, jsonRequest, ownerId, projectId, routeContext, sessionId, storedRun, workspace, workspaceId } from "./helpers/server.mjs";

const { database, getCurrentUser, reset } = installServerMocks();
const workspaces = await import("../src/app/api/workspaces/route.ts");
const workspaceDetail = await import("../src/app/api/workspaces/[workspaceId]/route.ts");
const settings = await import("../src/app/api/workspaces/[workspaceId]/settings/route.ts");
const sessions = await import("../src/app/api/workspaces/[workspaceId]/sessions/route.ts");
const sessionDetail = await import("../src/app/api/workspaces/[workspaceId]/sessions/[sessionId]/route.ts");
const projects = await import("../src/app/api/projects/route.ts");
const runs = await import("../src/app/api/runs/route.ts");
const cancel = await import("../src/app/api/runs/[runId]/cancel/route.ts");
const approve = await import("../src/app/api/runs/[runId]/approve/route.ts");
const health = await import("../src/app/api/health/route.ts");
beforeEach(reset);

const mutations = [
  ["create workspace", workspaces.POST], ["rename workspace", workspaceDetail.PATCH],
  ["delete workspace", workspaceDetail.DELETE], ["save settings", settings.POST],
  ["create project", projects.POST], ["create run", runs.POST],
  ["cancel run", cancel.POST], ["approve run", approve.POST],
];

describe("API route security boundaries", () => {
  for (const [name, handler] of mutations) {
    it(`rejects cross-origin ${name} before querying data`, async () => {
      const response = await handler(jsonRequest("/api", {}, { headers: { origin: "https://attacker.example" } }), routeContext());
      assert.equal(response.status, 403);
      assert.equal(getCurrentUser.mock.callCount(), 0);
      assert.equal(database.$transaction.mock.callCount(), 0);
    });
    it(`rejects anonymous ${name}`, async () => {
      getCurrentUser.mock.mockImplementation(async () => null);
      assert.equal((await handler(jsonRequest("/api", {}), routeContext())).status, 401);
      assert.equal(database.$transaction.mock.callCount(), 0);
    });
  }
  for (const [name, handler] of [["workspaces", workspaces.GET], ["projects", projects.GET], ["runs", runs.GET], ["sessions", sessions.GET], ["session detail", sessionDetail.GET]]) {
    it(`rejects anonymous reads of ${name}`, async () => {
      getCurrentUser.mock.mockImplementation(async () => null);
      assert.equal((await handler(new Request("http://localhost:3000/api"), routeContext())).status, 401);
    });
  }
  it("publishes only a minimal public liveness response", async () => {
    const response = await health.GET();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok", service: "agensmith" });
    assert.equal(getCurrentUser.mock.callCount(), 0);
  });
});

describe("workspace routes", () => {
  it("lists only the current owner's workspaces and supplies default settings", async () => {
    database.workspace.findMany.mock.mockImplementation(async () => [workspace]);
    const response = await workspaces.GET();
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(database.workspace.findMany.mock.calls[0].arguments[0].where, { ownerId });
    assert.equal((await response.json()).workspaces[0].settings.defaultMode, "ask");
  });
  it("creates a trimmed workspace with default settings in a transaction", async () => {
    database.workspace.count.mock.mockImplementation(async () => 0);
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    database.workspace.create.mock.mockImplementation(async () => workspace);
    const response = await workspaces.POST(jsonRequest("/api/workspaces", { name: " Engineering " }));
    assert.equal(response.status, 201);
    assert.deepEqual(database.workspace.create.mock.calls[0].arguments[0].data, { ownerId, name: "Engineering", settings: { create: {} } });
    assert.equal(database.$executeRaw.mock.callCount(), 1);
  });
  it("rejects duplicate workspace names and the workspace limit", async () => {
    database.workspace.count.mock.mockImplementation(async () => 0);
    assert.equal((await workspaces.POST(jsonRequest("/api/workspaces", { name: "Engineering" }))).status, 409);
    database.workspace.count.mock.mockImplementation(async () => 100);
    assert.equal((await workspaces.POST(jsonRequest("/api/workspaces", { name: "New" }))).status, 429);
    assert.equal(database.workspace.create.mock.callCount(), 0);
  });
  it("validates workspace input before writing", async () => {
    assert.equal((await workspaces.POST(jsonRequest("/api/workspaces", { name: " " }))).status, 400);
    assert.equal(database.$transaction.mock.callCount(), 0);
  });
  it("renames only an owned workspace", async () => {
    database.workspace.findFirst.mock.mockImplementationOnce(async () => workspace, 0);
    database.workspace.findFirst.mock.mockImplementationOnce(async () => null, 1);
    database.workspace.update.mock.mockImplementation(async () => ({ ...workspace, name: "Renamed" }));
    const response = await workspaceDetail.PATCH(jsonRequest("/api", { name: "Renamed" }, { method: "PATCH" }), routeContext());
    assert.equal(response.status, 200);
    assert.deepEqual(database.workspace.update.mock.calls[0].arguments[0].where, { id: workspaceId, ownerId });
  });
  it("blocks deletion with active replies or connected repositories", async () => {
    database.chatSession.count.mock.mockImplementation(async () => 1);
    assert.equal((await workspaceDetail.DELETE(jsonRequest("/api", undefined, { method: "DELETE" }), routeContext())).status, 409);
    database.chatSession.count.mock.mockImplementation(async () => 0);
    database.project.count.mock.mockImplementation(async () => 1);
    assert.equal((await workspaceDetail.DELETE(jsonRequest("/api", undefined, { method: "DELETE" }), routeContext())).status, 409);
    assert.equal(database.workspace.delete.mock.callCount(), 0);
  });
  it("deletes an idle, empty workspace and returns no content", async () => {
    database.chatSession.count.mock.mockImplementation(async () => 0);
    database.project.count.mock.mockImplementation(async () => 0);
    const response = await workspaceDetail.DELETE(jsonRequest("/api", undefined, { method: "DELETE" }), routeContext());
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
    assert.deepEqual(database.workspace.delete.mock.calls[0].arguments[0].where, { id: workspaceId, ownerId });
  });
  it("translates shortcut settings between API and database enum values", async () => {
    const preferences = { defaultMode: "sandbox", responseStyle: "detailed", sendShortcut: "modifier-enter", autoScroll: false };
    database.workspace.findUniqueOrThrow.mock.mockImplementation(async () => ({ ...workspace, settings: { ...preferences, sendShortcut: "modifier_enter" } }));
    const response = await settings.POST(jsonRequest("/api", preferences), routeContext());
    assert.equal(response.status, 200);
    assert.equal(database.workspaceSettings.upsert.mock.calls[0].arguments[0].update.sendShortcut, "modifier_enter");
    assert.deepEqual((await response.json()).workspace.settings, preferences);
  });
  it("does not save settings for an unowned workspace", async () => {
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    assert.equal((await settings.POST(jsonRequest("/api", {}), routeContext())).status, 404);
    assert.equal(database.workspaceSettings.upsert.mock.callCount(), 0);
  });
});

describe("conversation history routes", () => {
  it("paginates a stable 20-session page with a cursor and epoch timestamps", async () => {
    const records = Array.from({ length: 21 }, (_, index) => ({ id: `session-${index}`, title: "Chat", mode: "ask", updatedAt: new Date("2026-01-01") }));
    database.chatSession.findMany.mock.mockImplementation(async () => records);
    const response = await sessions.GET(new Request("http://localhost:3000/api"), routeContext());
    const payload = await response.json();
    assert.equal(payload.sessions.length, 20);
    assert.equal(payload.nextCursor, "session-19");
    assert.equal(payload.sessions[0].updatedAt, new Date("2026-01-01").getTime());
    assert.deepEqual(database.chatSession.findMany.mock.calls[0].arguments[0].where, { workspaceId });
  });
  it("rejects cursors that are not in the authorized workspace", async () => {
    database.chatSession.findFirst.mock.mockImplementation(async () => null);
    const response = await sessions.GET(new Request(`http://localhost:3000/api?cursor=${sessionId}`), routeContext());
    assert.equal(response.status, 400);
    assert.deepEqual(database.chatSession.findFirst.mock.calls[0].arguments[0].where, { id: sessionId, workspaceId });
    assert.equal(database.chatSession.findMany.mock.callCount(), 0);
  });
  it("loads a conversation only through owner and workspace predicates", async () => {
    database.chatSession.findFirst.mock.mockImplementation(async () => ({ id: sessionId, title: "Chat", mode: "ask", updatedAt: new Date("2026-01-01"), messages: [{ id: "one", role: "user", parts: [{ type: "text", text: "Hello" }] }] }));
    const response = await sessionDetail.GET(new Request("http://localhost:3000/api"), routeContext());
    assert.equal(response.status, 200);
    assert.deepEqual(database.chatSession.findFirst.mock.calls[0].arguments[0].where, { id: sessionId, workspaceId, workspace: { ownerId } });
    assert.equal((await response.json()).session.messages.length, 1);
  });
  it("hides missing conversations and rejects invalid route IDs", async () => {
    assert.equal((await sessionDetail.GET(new Request("http://localhost:3000/api"), routeContext())).status, 404);
    assert.equal((await sessionDetail.GET(new Request("http://localhost:3000/api"), routeContext({ sessionId: "bad" }))).status, 400);
  });
});

describe("project and run routes", () => {
  it("lists projects only after workspace ownership is verified", async () => {
    database.project.findMany.mock.mockImplementation(async () => []);
    const response = await projects.GET(new Request(`http://localhost:3000/api/projects?workspaceId=${workspaceId}`));
    assert.equal(response.status, 200);
    assert.deepEqual(database.project.findMany.mock.calls[0].arguments[0].where, { ownerId, workspaceId });
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  });
  it("rejects missing workspace IDs and unowned workspace reads", async () => {
    assert.equal((await projects.GET(new Request("http://localhost:3000/api/projects"))).status, 400);
    database.workspace.findFirst.mock.mockImplementation(async () => null);
    assert.equal((await runs.GET(new Request(`http://localhost:3000/api/runs?workspaceId=${workspaceId}`))).status, 404);
    assert.equal(database.run.findMany.mock.callCount(), 0);
  });
  it("upserts a validated project inside its owned workspace", async () => {
    const project = { id: projectId, name: "Example", repositoryUrl: "https://github.com/example/project", branch: "main" };
    database.project.upsert.mock.mockImplementation(async () => project);
    const response = await projects.POST(jsonRequest("/api/projects", { workspaceId, name: project.name, repositoryUrl: project.repositoryUrl }));
    assert.equal(response.status, 201);
    assert.deepEqual(database.project.upsert.mock.calls[0].arguments[0].create, { workspaceId, ownerId, name: project.name, repositoryUrl: project.repositoryUrl, branch: "main" });
  });
  it("returns a created run and rejects invalid run input", async () => {
    database.project.findFirst.mock.mockImplementation(async () => ({ id: projectId }));
    database.run.count.mock.mockImplementation(async () => 0);
    database.run.create.mock.mockImplementation(async () => storedRun());
    const input = { workspaceId, projectId, title: "Implement a feature", prompt: "Implement a useful feature with validation." };
    assert.equal((await runs.POST(jsonRequest("/api/runs", input))).status, 201);
    assert.equal((await runs.POST(jsonRequest("/api/runs", { ...input, prompt: "short" }))).status, 400);
    assert.equal(database.run.create.mock.callCount(), 1);
  });
  it("validates approval decisions at the HTTP boundary", async () => {
    const response = await approve.POST(jsonRequest("/api", { approvalId: projectId, decision: "skip" }), routeContext());
    assert.equal(response.status, 400);
    assert.equal(database.$transaction.mock.callCount(), 0);
  });
});
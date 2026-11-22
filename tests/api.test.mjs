import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { z } from "zod";
import config from "../agensmith.config.ts";
import { installServerMocks, jsonRequest, user } from "./helpers/server.mjs";

const { getCurrentUser, syncDatabaseUser, reset } = installServerMocks();
const { ApiError, apiError, assertSameOrigin, readBody, requireUser } = await import("../src/lib/api.ts");
beforeEach(reset);

describe("API authentication", () => {
  it("rejects anonymous requests", async () => {
    getCurrentUser.mock.mockImplementation(async () => null);
    await assert.rejects(requireUser(), { status: 401 });
    assert.equal(syncDatabaseUser.mock.callCount(), 0);
  });
  it("synchronizes the authenticated database user", async () => {
    assert.deepEqual(await requireUser(), user);
    assert.deepEqual(syncDatabaseUser.mock.calls[0].arguments, [user]);
  });
  it("rejects database-backed requests without a configured connection", async () => {
    config.database.url = "";
    await assert.rejects(requireUser(), { status: 503 });
  });
  it("allows account operations without database access", async () => {
    config.database.url = "";
    assert.deepEqual(await requireUser({ database: false }), user);
    assert.equal(syncDatabaseUser.mock.callCount(), 0);
  });
});

describe("same-origin protection", () => {
  it("accepts exactly the configured origin", () => assert.doesNotThrow(() => assertSameOrigin(jsonRequest("/api", {}))));
  for (const origin of [undefined, "null", "https://localhost:3000", "http://localhost:3000.attacker.example"]) {
    it(`rejects origin ${origin}`, () => {
      const headers = origin === undefined ? {} : { origin };
      assert.throws(() => assertSameOrigin(new Request("http://localhost:3000/api", { headers })), { status: 403 });
    });
  }
});

describe("bounded JSON body parsing", () => {
  const schema = z.object({ name: z.string().min(1) }).strict();
  it("parses and validates JSON", async () => assert.deepEqual(await readBody(jsonRequest("/api", { name: "Example" }), schema), { name: "Example" }));
  it("rejects missing and malformed bodies", async () => {
    await assert.rejects(readBody(new Request("http://localhost:3000"), schema), { status: 400 });
    await assert.rejects(readBody(new Request("http://localhost:3000", { method: "POST", body: "{" }), schema), { status: 400 });
  });
  it("rejects schema violations", async () => {
    await assert.rejects(readBody(jsonRequest("/api", { name: "" }), schema), z.ZodError);
  });
  it("accepts an exactly-at-limit body and rejects one byte more", async () => {
    const body = JSON.stringify({ name: "x".repeat(config.app.requestBodyBytes - 11) });
    assert.equal(Buffer.byteLength(body), config.app.requestBodyBytes);
    await readBody(new Request("http://localhost:3000", { method: "POST", body }), schema);
    await assert.rejects(readBody(new Request("http://localhost:3000", { method: "POST", body: `${body} ` }), schema), { status: 413 });
  });
  it("counts bytes across streamed chunks and cancels oversized input", async () => {
    let cancelled = false;
    let index = 0;
    const chunks = [new Uint8Array(config.app.requestBodyBytes), new Uint8Array([32])];
    const body = new ReadableStream({
      pull(controller) { controller.enqueue(chunks[index++]); },
      cancel() { cancelled = true; },
    });
    const request = new Request("http://localhost:3000", { method: "POST", body, duplex: "half" });
    await assert.rejects(readBody(request, schema), { status: 413 });
    assert.equal(cancelled, true);
  });
  it("decodes UTF-8 characters split between chunks", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ name: "Résumé 💡" }));
    const body = new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close(); } });
    assert.deepEqual(await readBody(new Request("http://localhost:3000", { method: "POST", body, duplex: "half" }), schema), { name: "Résumé 💡" });
  });
});

describe("safe API error responses", () => {
  it("preserves intentional HTTP errors", async () => {
    const response = apiError(new ApiError(409, "Conflict"));
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "Conflict" });
  });
  it("maps validation errors to 400", async () => {
    const result = z.string().safeParse(42);
    assert.equal(apiError(result.error).status, 400);
  });
  it("never returns unexpected provider or database exception details", async (context) => {
    const logger = context.mock.method(console, "error", () => {});
    for (const error of [new Error("postgresql://secret-password@db/private"), "private-provider-token"]) {
      const response = apiError(error);
      assert.equal(response.status, 500);
      assert.doesNotMatch(await response.text(), /secret-password|private-provider-token/);
    }
    assert.equal(logger.mock.callCount(), 2);
    assert.doesNotMatch(JSON.stringify(logger.mock.calls), /secret-password|private-provider-token/);
  });
});
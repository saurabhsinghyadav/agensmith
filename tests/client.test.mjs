import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { apiRequest } from "../src/lib/api-client.ts";
import { readBrowserStorage } from "../src/lib/browser-storage.ts";

describe("browser API client", () => {
  it("defaults to uncached GET without a JSON body", async (context) => {
    const fetcher = context.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
    assert.deepEqual(await apiRequest("/api/workspaces"), { ok: true });
    assert.deepEqual(fetcher.mock.calls[0].arguments, ["/api/workspaces", { method: "GET", headers: undefined, body: undefined, cache: "no-store" }]);
  });
  it("serializes POST bodies and supports explicit HTTP methods", async (context) => {
    const fetcher = context.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
    await apiRequest("/api/workspaces", { name: "Example" });
    assert.equal(fetcher.mock.calls[0].arguments[1].method, "POST");
    assert.equal(fetcher.mock.calls[0].arguments[1].headers["Content-Type"], "application/json");
    assert.equal(fetcher.mock.calls[0].arguments[1].body, '{"name":"Example"}');
    await apiRequest("/api/workspaces/one", { name: "Next" }, "PATCH");
    assert.equal(fetcher.mock.calls[1].arguments[1].method, "PATCH");
  });
  it("handles 204 responses without attempting JSON parsing", async (context) => {
    context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
    assert.equal(await apiRequest("/api/workspaces/one", undefined, "DELETE"), undefined);
  });
  it("returns provider-safe error messages and supplies a fallback", async (context) => {
    const fetcher = context.mock.method(globalThis, "fetch", async () => Response.json({ error: "Workspace not found." }, { status: 404 }));
    await assert.rejects(apiRequest("/api/missing"), /Workspace not found/);
    fetcher.mock.mockImplementation(async () => Response.json({}, { status: 500 }));
    await assert.rejects(apiRequest("/api/missing"), /The request failed/);
  });
  it("propagates network failures", async (context) => {
    context.mock.method(globalThis, "fetch", async () => { throw new Error("Offline"); });
    await assert.rejects(apiRequest("/api/workspaces"), /Offline/);
  });
});

describe("browser storage migration", () => {
  function storage(context, entries) {
    const values = new Map(entries);
    const getItem = context.mock.fn((key) => values.get(key) ?? null);
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem } });
    context.after(() => {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else delete globalThis.localStorage;
    });
    return { values, getItem };
  }

  it("reads values using the requested AgenSmith key", (context) => {
      const { getItem } = storage(context, [["agensmith:history", "current"]]);
      assert.equal(readBrowserStorage("agensmith:history"), "current");
      assert.deepEqual(getItem.mock.calls[0].arguments, ["agensmith:history"]);
    });
  
    it("returns an empty value when the key is missing", (context) => {
      storage(context, []);
      assert.equal(readBrowserStorage("agensmith:history"), "");
    });
  
    it("keeps an intentionally empty stored value", (context) => {
      storage(context, [["agensmith:history", ""]]);
      assert.equal(readBrowserStorage("agensmith:history"), "");
    });
  
    it("returns an empty value when browser storage is blocked", (context) => {
      storage(context, []);
      globalThis.localStorage.getItem = () => { throw new Error("Storage blocked"); };
      assert.equal(readBrowserStorage("agensmith:history"), "");
    });
  });
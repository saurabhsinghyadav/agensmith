import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { installServerMocks, jsonRequest, ownerId, user } from "./helpers/server.mjs";

const { getCurrentUser, reset } = installServerMocks();
const account = { id: ownerId, email: user.email, user_metadata: {}, created_at: "2026-01-01" };
const auth = { signInWithPassword: mock.fn(), updateUser: mock.fn() };
mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url), { namedExports: { createSupabaseServerClient: async () => ({ auth }) } });
const { POST } = await import("../src/app/api/account/route.ts");
const input = () => ({ action: "password", currentEmail: user.email, currentPassword: "old-password", newPassword: "new-password", confirmPassword: "new-password" });
let nextUser = 0;
beforeEach(() => {
  reset();
  // Each test has an independent rate-limit owner without resetting module state.
  nextUser += 1;
  const id = `account-user-${nextUser}`;
  getCurrentUser.mock.mockImplementation(async () => ({ ...user, id }));
  auth.signInWithPassword.mock.resetCalls();
  auth.updateUser.mock.resetCalls();
  auth.signInWithPassword.mock.mockImplementation(async () => ({ data: { user: { ...account, id } }, error: null }));
  auth.updateUser.mock.mockImplementation(async () => ({ data: { user: { ...account, id } }, error: null }));
});

describe("account update API", () => {
  it("requires authentication and rejects local identities", async () => {
    getCurrentUser.mock.mockImplementation(async () => null);
    assert.equal((await POST(jsonRequest("/api/account", input()))).status, 401);
    getCurrentUser.mock.mockImplementation(async () => ({ ...user, provider: "local" }));
    assert.equal((await POST(jsonRequest("/api/account", input()))).status, 403);
    assert.equal(auth.signInWithPassword.mock.callCount(), 0);
  });
  it("rejects cross-origin changes", async () => {
    assert.equal((await POST(jsonRequest("/api/account", input(), { headers: { origin: "https://attacker.example" } }))).status, 403);
    assert.equal(auth.signInWithPassword.mock.callCount(), 0);
  });
  it("re-verifies current credentials before updating a password", async () => {
    const response = await POST(jsonRequest("/api/account", input()));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(auth.signInWithPassword.mock.calls[0].arguments, [{ email: user.email, password: "old-password" }]);
    assert.deepEqual(auth.updateUser.mock.calls[0].arguments, [{ password: "new-password", current_password: "old-password" }]);
    assert.doesNotMatch(JSON.stringify(await response.json()), /old-password|new-password/);
  });
  it("rejects a submitted email that would switch accounts", async () => {
    const response = await POST(jsonRequest("/api/account", { ...input(), currentEmail: "another@example.com" }));
    assert.equal(response.status, 400);
    assert.equal(auth.signInWithPassword.mock.callCount(), 0);
  });
  it("rejects verification responses for a different user", async () => {
    auth.signInWithPassword.mock.mockImplementation(async () => ({ data: { user: { ...account, id: "other" } }, error: null }));
    assert.equal((await POST(jsonRequest("/api/account", input()))).status, 400);
    assert.equal(auth.updateUser.mock.callCount(), 0);
  });
  it("does not leak provider verification errors", async () => {
    auth.signInWithPassword.mock.mockImplementation(async () => ({ data: {}, error: { code: "invalid_credentials", message: "private-provider-diagnostic" } }));
    const response = await POST(jsonRequest("/api/account", input()));
    assert.equal(response.status, 400);
    assert.doesNotMatch(await response.text(), /private-provider-diagnostic/);
    assert.equal(auth.updateUser.mock.callCount(), 0);
  });
  for (const [code, status] of [["over_request_rate_limit", 429], ["weak_password", 400], ["same_password", 400], ["reauthentication_needed", 400]]) {
    it(`handles provider update error ${code} safely`, async () => {
      auth.updateUser.mock.mockImplementation(async () => ({ data: {}, error: { code, message: "private-provider-diagnostic" } }));
      const response = await POST(jsonRequest("/api/account", input()));
      assert.equal(response.status, status);
      assert.doesNotMatch(await response.text(), /private-provider-diagnostic/);
    });
  }
  it("uses an application-owned callback for email confirmation", async () => {
    const response = await POST(jsonRequest("/api/account", { action: "email", currentEmail: user.email, currentPassword: "old-password", newEmail: "next@example.com" }));
    assert.equal(response.status, 200);
    assert.deepEqual(auth.updateUser.mock.calls[0].arguments, [{ email: "next@example.com" }, { emailRedirectTo: "http://localhost:3000/auth/callback?next=%2Fapp" }]);
    assert.match((await response.json()).message, /confirmation/);
  });
  it("rejects unexpected updated identities", async () => {
    auth.updateUser.mock.mockImplementation(async () => ({ data: { user: account }, error: null }));
    assert.equal((await POST(jsonRequest("/api/account", input()))).status, 502);
  });
  it("limits repeated account changes even after provider failures", async () => {
    auth.signInWithPassword.mock.mockImplementation(async () => ({ data: {}, error: { code: "invalid_credentials" } }));
    for (let index = 0; index < 5; index++) assert.equal((await POST(jsonRequest("/api/account", input()))).status, 400);
    assert.equal((await POST(jsonRequest("/api/account", input()))).status, 429);
    assert.equal(auth.signInWithPassword.mock.callCount(), 5);
  });
});
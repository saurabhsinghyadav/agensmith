import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import config from "../agensmith.config.ts";
import { getSafeAuthRedirect } from "../src/lib/auth/redirect.ts";
import { toAppUser } from "../src/lib/auth/user.ts";

let requestHeaders = new Headers({ host: "localhost:3000" });
mock.module("next/headers", { namedExports: { headers: async () => requestHeaders } });
const { createLocalSessionToken, getLocalDevelopmentUser, isLocalDevelopmentAllowed } = await import("../src/lib/auth/local-development.ts");

beforeEach(() => {
  config.app.url = "http://localhost:3000";
  config.auth.localDevelopment.enabled = true;
  config.auth.supabaseUrl = "";
  config.auth.supabasePublishableKey = "";
  requestHeaders = new Headers({ host: "localhost:3000" });
});

describe("safe authentication redirects", () => {
  for (const value of [null, undefined, "", "https://attacker.example/app", "//attacker.example/app", "/\\attacker.example/app", "/login", "/application", "/app/../../login", "/app\n", " /app"]) {
    it(`rejects unsafe destination ${JSON.stringify(value)}`, () => assert.equal(getSafeAuthRedirect(value), "/app"));
  }
  for (const value of ["/app", "/app/projects?workspace=one#details", "/try", "/reset-password"]) {
    it(`allows application route ${value}`, () => assert.equal(getSafeAuthRedirect(value), value));
  }
  it("removes every authentication parameter while preserving ordinary query data", () => {
    assert.equal(getSafeAuthRedirect("/app?code=secret&code=again&token_hash=secret&type=recovery&error=bad&error_description=secret&workspace=one#chat"), "/app?workspace=one#chat");
  });
});

describe("safe user serialization", () => {
  const account = { id: "user-1", email: "member@example.com", user_metadata: {}, created_at: "2026-01-01", access_token: "private", app_metadata: { role: "admin" } };
  it("only returns the public application user fields", () => {
    assert.deepEqual(toAppUser(account), { id: "user-1", email: "member@example.com", fullName: "member", provider: "supabase", emailVerified: false, pendingEmail: null, createdAt: "2026-01-01", lastSignInAt: null });
  });
  for (const [user_metadata, fullName] of [[{ full_name: " First ", name: "Second" }, "First"], [{ full_name: 42, name: " Second " }, "Second"], [{ display_name: "Display" }, "Display"], [{ first_name: "Ada", last_name: "Lovelace" }, "Ada Lovelace"], [{ full_name: "x".repeat(150) }, "x".repeat(100)]]) {
    it(`normalizes display metadata ${JSON.stringify(user_metadata)}`, () => assert.equal(toAppUser({ ...account, user_metadata }).fullName, fullName));
  }
  it("handles missing email, verification and pending email changes", () => {
    assert.equal(toAppUser({ ...account, email: undefined }).fullName, "Workspace member");
    assert.equal(toAppUser({ ...account, email_confirmed_at: "2026-01-01", new_email: "new@example.com" }).emailVerified, true);
    assert.equal(toAppUser({ ...account, new_email: "new@example.com" }).pendingEmail, "new@example.com");
    assert.equal(toAppUser({ ...account, new_email: account.email }).pendingEmail, null);
  });
});

describe("loopback-only development identity", () => {
  it("allows the exact local host with a loopback forwarding chain", async () => {
    requestHeaders.set("x-forwarded-for", "127.0.0.1, ::1, ::ffff:127.0.0.1");
    assert.equal(await isLocalDevelopmentAllowed(), true);
    assert.equal((await getLocalDevelopmentUser()).provider, "local");
  });
  it("refuses disabled development authentication", async () => {
    config.auth.localDevelopment.enabled = false;
    assert.equal(await getLocalDevelopmentUser(), null);
  });
  it("gives configured Supabase authentication precedence", async () => {
    config.auth.supabaseUrl = "https://project.supabase.co";
    config.auth.supabasePublishableKey = "public-test-key";
    assert.equal(await isLocalDevelopmentAllowed(), false);
  });
  for (const host of ["attacker.example:3000", "127.0.0.1:3000", "localhost:3000.attacker.example", ""]) {
    it(`rejects untrusted or mismatched host ${host}`, async () => {
      requestHeaders.set("host", host);
      assert.equal(await isLocalDevelopmentAllowed(), false);
    });
  }
  it("rejects remote forwarding and standardized Forwarded headers", async () => {
    requestHeaders.set("x-forwarded-for", "127.0.0.1, 203.0.113.1");
    assert.equal(await isLocalDevelopmentAllowed(), false);
    requestHeaders.delete("x-forwarded-for");
    requestHeaders.set("forwarded", "for=127.0.0.1");
    assert.equal(await isLocalDevelopmentAllowed(), false);
  });
  it("refuses a non-loopback application URL", async () => {
    config.app.url = "https://app.example.com";
    assert.equal(await isLocalDevelopmentAllowed(), false);
  });
  it("creates a stable random process-local token", () => {
    const token = createLocalSessionToken();
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal(createLocalSessionToken(), token);
  });
});
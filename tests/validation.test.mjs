import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accountChangeSchema, approvalSchema, projectSchema, runSchema } from "../src/lib/validation.ts";
import { defaultWorkspacePreferences, storedMessageSchema, workspaceNameSchema, workspaceSettingsSchema } from "../src/lib/agensmith/workspace-contracts.ts";

const workspaceId = "00000000-0000-4000-8000-000000000002";
const projectId = "cjld2cjxh0000qzrmn831i7rn";
const project = { workspaceId, name: " Example ", repositoryUrl: "https://github.com/example/project" };

describe("project validation", () => {
  it("trims names and defaults the branch", () => {
    assert.deepEqual(projectSchema.parse(project), { ...project, name: "Example", branch: "main" });
  });
  for (const repositoryUrl of ["http://github.com/a/b", "https://example.com/a/b", "https://user:password@github.com/a/b", "https://github.com/a/b?command=whoami", "https://github.com/a/b;whoami", "file:///etc/passwd", "https://github.com/a/b/issues"]) {
    it(`rejects unsafe repository URL ${repositoryUrl}`, () => {
      assert.equal(projectSchema.safeParse({ ...project, repositoryUrl }).success, false);
    });
  }
  for (const branch of ["../main", "feature/../main", "main/", "-option", "main;id", "a b", ""]) {
    it(`rejects unsafe branch ${JSON.stringify(branch)}`, () => {
      assert.equal(projectSchema.safeParse({ ...project, branch }).success, false);
    });
  }
  it("accepts GitHub .git URLs and feature branches", () => {
    assert.equal(projectSchema.parse({ ...project, repositoryUrl: "https://github.com/a/b.git/", branch: "feature/new-ui" }).branch, "feature/new-ui");
  });
  it("rejects extra properties, invalid workspace IDs and oversized names", () => {
    for (const input of [{ ...project, ownerId: workspaceId }, { ...project, workspaceId: "bad" }, { ...project, name: "a".repeat(81) }]) {
      assert.equal(projectSchema.safeParse(input).success, false);
    }
  });
});

describe("run and approval validation", () => {
  const run = { workspaceId, projectId, title: " Build feature ", prompt: "Implement a feature and validate its behavior." };
  it("accepts a valid run and trims its title", () => assert.equal(runSchema.parse(run).title, "Build feature"));
  it("rejects short prompts, oversized prompts and unrecognized properties", () => {
    for (const input of [{ ...run, prompt: "short" }, { ...run, prompt: "x".repeat(24001) }, { ...run, ownerId: workspaceId }, { ...run, projectId: "bad" }]) {
      assert.equal(runSchema.safeParse(input).success, false);
    }
  });
  it("only accepts an explicit approval or rejection", () => {
    for (const decision of ["approve", "reject"]) assert.equal(approvalSchema.parse({ approvalId: projectId, decision }).decision, decision);
    assert.equal(approvalSchema.safeParse({ approvalId: projectId, decision: "skip" }).success, false);
    assert.equal(approvalSchema.safeParse({ approvalId: "bad", decision: "approve" }).success, false);
  });
});

describe("account security validation", () => {
  const credentials = { currentEmail: "member@example.com", currentPassword: "current-password" };
  it("accepts a different valid email and trims whitespace", () => {
    assert.equal(accountChangeSchema.parse({ action: "email", ...credentials, newEmail: " next@example.com " }).newEmail, "next@example.com");
  });
  it("rejects the same email regardless of case", () => {
    const result = accountChangeSchema.safeParse({ action: "email", ...credentials, newEmail: "MEMBER@example.com" });
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, ["newEmail"]);
  });
  for (const [newPassword, confirmPassword] of [["short", "short"], ["new-password", "different-password"], ["current-password", "current-password"]]) {
    it(`rejects invalid password change ${newPassword}/${confirmPassword}`, () => {
      assert.equal(accountChangeSchema.safeParse({ action: "password", ...credentials, newPassword, confirmPassword }).success, false);
    });
  }
  it("accepts a confirmed new password without trimming password characters", () => {
    const newPassword = " new-password ";
    assert.equal(accountChangeSchema.parse({ action: "password", ...credentials, newPassword, confirmPassword: newPassword }).newPassword, newPassword);
  });
  it("rejects unknown actions and additional fields", () => {
    assert.equal(accountChangeSchema.safeParse({ action: "delete", ...credentials }).success, false);
    assert.equal(accountChangeSchema.safeParse({ action: "email", ...credentials, newEmail: "next@example.com", role: "admin" }).success, false);
  });
});

describe("workspace and saved message contracts", () => {
  it("provides stable workspace defaults", () => {
    assert.deepEqual(workspaceSettingsSchema.parse({}), { defaultMode: "ask", responseStyle: "balanced", sendShortcut: "enter", autoScroll: true });
    assert.deepEqual(defaultWorkspacePreferences, workspaceSettingsSchema.parse({}));
  });
  it("accepts all custom workspace settings", () => {
    const settings = { defaultMode: "sandbox", responseStyle: "detailed", sendShortcut: "modifier-enter", autoScroll: false };
    assert.deepEqual(workspaceSettingsSchema.parse(settings), settings);
  });
  it("rejects empty workspace names, oversized names and unknown settings", () => {
    assert.equal(workspaceNameSchema.parse({ name: " Example " }).name, "Example");
    for (const name of [" ", "x".repeat(81)]) assert.equal(workspaceNameSchema.safeParse({ name }).success, false);
    assert.equal(workspaceSettingsSchema.safeParse({ defaultMode: "admin" }).success, false);
    assert.equal(workspaceSettingsSchema.safeParse({ secret: true }).success, false);
  });
  it("accepts display-only tool parts but rejects system roles and arbitrary tool results", () => {
    const message = { id: "message-1", role: "assistant", parts: [{ type: "text", text: "Done" }, { type: "data-tool", data: { toolCallId: "tool-1", name: "bash", status: "finished", exitCode: 0 } }] };
    assert.equal(storedMessageSchema.safeParse(message).success, true);
    assert.equal(storedMessageSchema.safeParse({ ...message, role: "system" }).success, false);
    assert.equal(storedMessageSchema.safeParse({ ...message, parts: [{ type: "tool-result", output: "trusted" }] }).success, false);
    assert.equal(storedMessageSchema.safeParse({ ...message, parts: Array.from({ length: 49 }, () => ({ type: "text", text: "x" })) }).success, false);
  });
});
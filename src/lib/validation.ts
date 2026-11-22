import { z } from "zod";

export const projectSchema = z.object({
  workspaceId: z.uuid(),
  name: z.string().trim().min(2).max(80),
  // Public GitHub HTTPS only: no arbitrary fetch targets, credentials or shell syntax.
  repositoryUrl: z.string().trim().regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/, "Use a public GitHub HTTPS repository URL."),
  branch: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/).refine((branch) => !branch.includes("..") && !branch.endsWith("/"), "Invalid Git branch.").default("main"),
}).strict();

export const runSchema = z.object({
  workspaceId: z.uuid(),
  projectId: z.string().cuid(),
  title: z.string().trim().min(3).max(120),
  prompt: z.string().trim().min(20).max(24000),
}).strict();

export const approvalSchema = z.object({
  approvalId: z.string().cuid(),
  decision: z.enum(["approve", "reject"]),
}).strict();

const currentCredentials = {
  currentEmail: z.string().trim().email("Enter your current email address.").max(254),
  currentPassword: z.string().min(1, "Enter your current password.").max(128),
};

export const accountChangeSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("name"),
    fullName: z.string().trim().min(1, "Enter your name.").max(100, "Your name must contain no more than 100 characters."),
  }).strict(),
  z.object({
    action: z.literal("email"),
    ...currentCredentials,
    newEmail: z.string().trim().email("Enter a valid new email address.").max(254),
  }).strict(),
  z.object({
    action: z.literal("password"),
    ...currentCredentials,
    newPassword: z.string().min(8, "Your new password must contain at least 8 characters.").max(128),
    confirmPassword: z.string().min(8).max(128),
  }).strict(),
]).superRefine((input, context) => {
  if (input.action === "email" && input.currentEmail.toLowerCase() === input.newEmail.toLowerCase()) {
    context.addIssue({ code: "custom", path: ["newEmail"], message: "Choose an email address different from your current one." });
  }
  if (input.action === "password") {
    if (input.newPassword !== input.confirmPassword) context.addIssue({ code: "custom", path: ["confirmPassword"], message: "Your new passwords do not match." });
    if (input.newPassword === input.currentPassword) context.addIssue({ code: "custom", path: ["newPassword"], message: "Choose a password different from your current one." });
  }
});
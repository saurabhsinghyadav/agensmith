BEGIN;

CREATE TYPE "ChatMode" AS ENUM ('ask', 'sandbox');
CREATE TYPE "ResponseStyle" AS ENUM ('concise', 'balanced', 'detailed');
CREATE TYPE "SendShortcut" AS ENUM ('enter', 'modifier-enter');
CREATE TYPE "ChatRole" AS ENUM ('user', 'assistant');
CREATE TYPE "UsageStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED');

CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE TABLE "Workspace" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Workspace_name_check" CHECK (length(trim("name")) > 0)
);
CREATE UNIQUE INDEX "Workspace_ownerId_name_key" ON "Workspace"("ownerId", "name");
CREATE INDEX "Workspace_ownerId_createdAt_idx" ON "Workspace"("ownerId", "createdAt");

CREATE TABLE "WorkspaceSettings" (
    "workspaceId" UUID NOT NULL,
    "defaultMode" "ChatMode" NOT NULL DEFAULT 'ask',
    "responseStyle" "ResponseStyle" NOT NULL DEFAULT 'balanced',
    "sendShortcut" "SendShortcut" NOT NULL DEFAULT 'enter',
    "autoScroll" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkspaceSettings_pkey" PRIMARY KEY ("workspaceId")
);

CREATE TABLE "ChatSession" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "mode" "ChatMode" NOT NULL DEFAULT 'ask',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "activeRequestId" UUID,
    "leaseExpiresAt" TIMESTAMP(3),
    CONSTRAINT "ChatSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ChatSession_lease_check" CHECK (("activeRequestId" IS NULL) = ("leaseExpiresAt" IS NULL))
);
CREATE INDEX "ChatSession_workspaceId_updatedAt_id_idx" ON "ChatSession"("workspaceId", "updatedAt" DESC, "id");

CREATE TABLE "ChatMessage" (
    "sessionId" UUID NOT NULL,
    "id" VARCHAR(128) NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "ChatRole" NOT NULL,
    "parts" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("sessionId", "id"),
    CONSTRAINT "ChatMessage_position_check" CHECK ("position" >= 0)
);
CREATE UNIQUE INDEX "ChatMessage_sessionId_position_key" ON "ChatMessage"("sessionId", "position");

CREATE TABLE "UsageEvent" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "sessionId" UUID,
    "model" VARCHAR(128) NOT NULL,
    "mode" "ChatMode" NOT NULL,
    "status" "UsageStatus" NOT NULL DEFAULT 'PENDING',
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "toolCalls" INTEGER NOT NULL DEFAULT 0,
    "usageReported" BOOLEAN NOT NULL DEFAULT false,
    "durationMs" INTEGER,
    "costUsd" DECIMAL(18,8),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UsageEvent_nonnegative_check" CHECK (
        "inputTokens" >= 0 AND "outputTokens" >= 0 AND "toolCalls" >= 0
        AND ("durationMs" IS NULL OR "durationMs" >= 0)
        AND ("costUsd" IS NULL OR "costUsd" >= 0)
    )
);
CREATE INDEX "UsageEvent_workspaceId_createdAt_idx" ON "UsageEvent"("workspaceId", "createdAt");
CREATE INDEX "UsageEvent_workspaceId_model_createdAt_idx" ON "UsageEvent"("workspaceId", "model", "createdAt");
CREATE INDEX "UsageEvent_sessionId_idx" ON "UsageEvent"("sessionId");
CREATE INDEX "UsageEvent_status_createdAt_idx" ON "UsageEvent"("status", "createdAt");

ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceSettings" ADD CONSTRAINT "WorkspaceSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatSession" ADD CONSTRAINT "ChatSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ChatSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve existing projects and runs without guessing which new workspace owns them.
ALTER TABLE "Project" ADD COLUMN "workspaceId" UUID;
DROP INDEX "Project_ownerId_repositoryUrl_branch_key";
CREATE UNIQUE INDEX "Project_workspaceId_repositoryUrl_branch_key" ON "Project"("workspaceId", "repositoryUrl", "branch");
CREATE INDEX "Project_workspaceId_createdAt_idx" ON "Project"("workspaceId", "createdAt");
ALTER TABLE "Project" ADD CONSTRAINT "Project_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Run_projectId_createdAt_idx" ON "Run"("projectId", "createdAt");

-- Sync the five allowlisted profile fields at signup and confirmed profile changes.
-- No passwords, tokens, auth metadata, or last-sign-in timestamps enter public tables.
CREATE FUNCTION public.sync_agensmith_auth_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        -- A workspace with repositories intentionally blocks deletion until handled explicitly.
        DELETE FROM public."User" WHERE "id" = OLD.id;
        RETURN OLD;
    END IF;
    INSERT INTO public."User" ("id", "name", "email", "createdAt", "updatedAt")
    VALUES (
        NEW.id,
        left(coalesce(nullif(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(NEW.raw_user_meta_data ->> 'name'), ''), nullif(split_part(NEW.email, '@', 1), ''), 'Workspace member'), 100),
        nullif(lower(trim(NEW.email)), ''),
        NEW.created_at AT TIME ZONE 'UTC',
        CURRENT_TIMESTAMP
    ) ON CONFLICT ("id") DO UPDATE SET
        "name" = EXCLUDED."name", "email" = EXCLUDED."email", "updatedAt" = CURRENT_TIMESTAMP
    WHERE public."User"."name" IS DISTINCT FROM EXCLUDED."name" OR public."User"."email" IS DISTINCT FROM EXCLUDED."email";
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_agensmith_auth_user() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER agensmith_auth_user_sync AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sync_agensmith_auth_user();
CREATE TRIGGER agensmith_auth_user_delete AFTER DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sync_agensmith_auth_user();

-- Include accounts created before this migration, even if email confirmation is pending.
INSERT INTO public."User" ("id", "name", "email", "createdAt", "updatedAt")
SELECT id,
    left(coalesce(nullif(trim(raw_user_meta_data ->> 'full_name'), ''), nullif(trim(raw_user_meta_data ->> 'name'), ''), nullif(split_part(email, '@', 1), ''), 'Workspace member'), 100),
    nullif(lower(trim(email)), ''), created_at AT TIME ZONE 'UTC', CURRENT_TIMESTAMP
FROM auth.users
ON CONFLICT ("id") DO NOTHING;

-- All access is through authenticated, owner-scoped backend routes. No browser policies.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Workspace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkspaceSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ChatSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ChatMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "User", "Workspace", "WorkspaceSettings", "ChatSession", "ChatMessage", "UsageEvent" FROM anon, authenticated;

COMMIT;
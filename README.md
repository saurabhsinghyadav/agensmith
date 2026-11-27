# AgenSmith

**AgenSmith is an AI engineering workspace built around Pi Agent Harness.** It combines workspace-scoped AI chat, configurable model routing, and isolated code execution in a persistent workspace.

> This README describes the implementation in this repository snapshot. For a clean machine setup, follow [`SETUP.md`](./SETUP.md).

## Contents

- [Live Demo](#live-demo)
- [What AgenSmith does](#what-agensmith-does)
- [Current capabilities](#current-capabilities)
- [Coming soon](#coming-soon)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Repository layout](#repository-layout)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Environment configuration](#environment-configuration)
- [How chat works](#how-chat-works)
- [Database and persistence](#database-and-persistence)
- [Security model](#security-model)
- [Development commands](#development-commands)
- [API surface](#api-surface)
- [Current limitations and implementation notes](#current-limitations-and-implementation-notes)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)

## Live Demo

<p align="center">
  <a href="https://agensmith-saurabh.dynv6.net">
    <img
      src="https://s.wordpress.com/mshots/v1/https%3A%2F%2Fagensmith-saurabh.dynv6.net?w=1200"
      alt="AgenSmith live website preview"
      width="100%"
    />
  </a>
</p>

<p align="center">
  <strong>
    <a href="https://agensmith-saurabh.dynv6.net">🚀 Visit AgenSmith — Live Demo</a>
  </strong>
</p>

Explore AgenSmith, an AI engineering workspace built around Pi Agent Harness. Visit the live application to experience its interface and currently available features.

## What AgenSmith does

AgenSmith provides a persistent workspace for AI-assisted software engineering. Users can organize work into workspaces, manage connected repository details, chat with an AI engineer, and use a restricted execution sandbox for small experiments.

The currently available product experience is centered on workspace-based AI chat with two modes:

1. **Ask** — interactive text-based assistance for explanations, planning, design discussion, and code questions.
2. **Sandbox** — tool-enabled chat in a temporary isolated Linux environment. Its `/workspace` contents are checkpointed between successful turns for that conversation.

For installation and configuration on a new computer, follow [`SETUP.md`](./SETUP.md).

## Current capabilities

### Product and workspace

- Next.js App Router application with a responsive dashboard and landing/authentication pages.
- Supabase email/password authentication and optional GitHub OAuth through Supabase.
- A loopback-only local development identity for isolated UI development when Supabase Auth is not configured.
- Owner-scoped workspaces with workspace settings.
- Repository records scoped to a workspace, including GitHub URL and branch.
- Workspace usage and activity views.

### AI chat

- Pi Agent Harness is the agent runtime for chat.
- **Ask mode** is text-only and has no tools or repository access.
- **Sandbox mode** enables the Pi tools `read`, `write`, `edit`, `bash`, `grep`, `glob`, and `ls` inside an isolated Linux Docker container.
- Chat model choices are configured through `AGENSMITH_CHAT_MODELS`; there is no implicit built-in model catalogue.
- `Auto` selection uses deterministic local intent rules to select from the configured model allowlist. It does not make an extra model call or fall back to a paid provider automatically.
- Conversation history is stored in the application database; Pi resume/checkpoint state and sandbox workspace snapshots are stored separately on private persistent disk.
- Successful Sandbox turns checkpoint `/workspace`; failed or cancelled turns retain the last successful checkpoint.
- Per-request limits cover message size/history, response size, runtime, tool calls, observed tokens, and checkpoint/workspace size.

### Coming soon

**SDLC Automation is coming soon.** The upcoming feature is previewed on the AgenSmith landing page and is not yet available for use in the dashboard. Its planned experience will bring a structured software-development lifecycle into AgenSmith. No setup or configuration is required for the currently available chat features.

## Architecture

```text
Browser
  │
  ▼
Next.js 16 application (App Router / Route Handlers)
  ├── Supabase Auth (identity)
  ├── Prisma 7 + PostgreSQL (application data)
  └── Workspace chat
        └── Pi Agent Harness
              └── LiteLLM virtual key / chat model alias
                    └── OpenRouter

        Sandbox mode only:
          └── Docker CLI → isolated Linux container
                └── checkpointed /workspace snapshot
```

### Responsibilities

| Layer | Responsibility |
| --- | --- |
| Next.js UI and Route Handlers | User experience, authentication boundaries, request validation, workspace APIs, and chat streaming |
| Supabase Auth | User identity, sessions, email confirmation/recovery, optional OAuth |
| Supabase PostgreSQL | Application records and relational workspace/chat data |
| Prisma 7 | Database access, schema, migrations, generated client |
| Pi Agent Harness | Agent sessions, model/tool orchestration, tool lifecycle |
| LiteLLM Proxy | Internal chat model aliases, virtual keys, provider credential isolation, gateway-side usage/spend controls |
| OpenRouter | Upstream model provider |
| Docker | Isolated Linux execution for interactive chat Sandbox mode |

### Model routing

All model requests from the app are routed through the managed LiteLLM gateway. AgenSmith registers a LiteLLM provider in Pi and uses:

- `AGENSMITH_MODEL` for the default internal model alias (normally `agensmith-agent`).
- `AGENSMITH_CHAT_MODELS` for the allowed chat model IDs. Each chat model is mapped to the LiteLLM namespace `chat/<provider/model-id>`.
- `OPENROUTER_API_KEY` only in the LiteLLM container, never in browser code or the AgenSmith application environment used for direct provider access.

The LiteLLM virtual key supplied to AgenSmith should be budget-limited and restricted to the configured chat aliases (and the default alias if required by the gateway configuration). Do not use the LiteLLM master key as `LITELLM_API_KEY`.

## Technology stack

| Area | Technology in this repository |
| --- | --- |
| Language | TypeScript / JavaScript (ES modules) |
| Runtime | Node.js 24 |
| Package manager | pnpm 12.16.1 |
| Frontend | Next.js 16.4.6, React 19.3.0 |
| Styling / motion | Tailwind CSS 4, custom CSS modules, Motion |
| Agent runtime | `@ai-sdk/harness`, `@ai-sdk/harness-pi` |
| AI SDK | AI SDK 7, `@ai-sdk/openai-compatible`, `@ai-sdk/react` |
| Model gateway | LiteLLM Proxy 1.90.2 (Docker image in Compose) |
| Upstream models | OpenRouter |
| Authentication | Supabase Auth, `@supabase/ssr`, `@supabase/supabase-js` |
| Database | Supabase-hosted PostgreSQL |
| ORM / driver | Prisma 7, `@prisma/adapter-pg`, `pg` |
| Validation | Zod 4 |
| Chat execution | Docker Linux container, default image `node:24-bookworm-slim` |
| Tests | Node.js built-in test runner, `tsx`, project test harness |

Exact dependency versions are defined in [`package.json`](./package.json) and [`pnpm-lock.yaml`](./pnpm-lock.yaml). Use the lockfile for reproducible installation.

## Repository layout

```text
agensmith/
├── infra/
│   ├── docker-compose.yml       # LiteLLM + its PostgreSQL; optional local DB profile
│   ├── litellm_config.yaml      # managed model alias and chat wildcard route
│   ├── certs/                   # place Supabase CA certificate here (not committed)
│   └── migrations/              # portable Docker-based Prisma migration runner
├── prisma/
│   ├── migrations/
│   └── schema.prisma
├── public/                      # static assets and AgenSmith logo
├── scripts/
│   ├── database.mjs             # cross-platform migration launcher
│   └── test.mjs                 # Node test-runner launcher
├── src/
│   ├── app/                     # pages, layouts, API routes and auth callbacks
│   ├── components/              # dashboard, chat, workspace and UI components
│   ├── generated/prisma/        # generated Prisma client (created locally)
│   └── lib/
│       ├── agensmith/           # chat, model routing and workspace logic
│       ├── auth/                # Supabase and local-development identity
│       ├── supabase/            # browser/server Supabase clients
│       └── workspace/           # Docker chat sandbox adapter
├── tests/                       # offline unit/in-process integration tests
├── worker/
├── .env.example                 # placeholder environment template
├── agensmith.config.ts          # server configuration and limits
├── eslint.config.ts
├── LICENSE
├── next.config.ts
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── prisma.config.ts
├── README.md
├── SETUP.md
└── tsconfig.json
```

## Requirements

For the complete local application:

- Node.js **24.x**.
- pnpm **12.16.1**.
- Docker Desktop with Linux containers on Windows/macOS, or Docker Engine plus the Compose v2 plugin on Linux.
- A Supabase project for the current database schema/migrations. The migration history depends on Supabase's `auth` schema and roles; plain PostgreSQL is not a drop-in replacement.
- An OpenRouter API key for model inference.
- A Supabase CA certificate for verified TLS database connections/migrations.

See [`SETUP.md`](./SETUP.md) for Windows, macOS, and Linux instructions.

## Quick start

This is a condensed outline. Follow [`SETUP.md`](./SETUP.md) for the full provider, database, TLS, and platform setup.

```sh
# Install dependencies
pnpm install --frozen-lockfile

# Create .env without overwriting an existing file
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.env', fs.constants.COPYFILE_EXCL)"

# After configuring Supabase, LiteLLM and OpenRouter in .env:
pnpm db:deploy
pnpm db:generate

docker pull node:24-bookworm-slim
docker compose --env-file .env -f infra/docker-compose.yml up -d litellm

# Start the app
pnpm dev --port 3000
```

Open <http://127.0.0.1:3000>.

## Environment configuration

Copy `.env.example` to `.env`. Keep `.env` private and never commit real credentials. The template contains comments and a sample chat model allowlist; replace credentials and verify that every configured model is currently available through your OpenRouter account and allowed by the LiteLLM virtual key.

| Variable | Required for | Purpose |
| --- | --- | --- |
| `APP_URL` | Local app/auth | Canonical application origin; must match Supabase URL configuration |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Auth | Supabase project URL; public client configuration |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase Auth | Supabase publishable key; never use the service-role key here |
| `DATABASE_URL` | App/database | Runtime PostgreSQL connection, normally Supabase transaction pooler (port 6543) |
| `DIRECT_URL` | Migrations | Direct or session-pooler PostgreSQL URL; never the transaction pooler |
| `SHADOW_DATABASE_URL` | Creating migrations only | Separate disposable Supabase-compatible shadow database; never production |
| `LITELLM_BASE_URL` | Chat model calls | App-facing LiteLLM URL, normally `http://127.0.0.1:4001/v1` |
| `LITELLM_API_KEY` | Chat model calls | Budget-limited LiteLLM virtual key, not the master key |
| `AGENSMITH_MODEL` | Default model routing | Internal LiteLLM alias, normally `agensmith-agent` |
| `AGENSMITH_CHAT_MODELS` | Chat | Non-empty JSON array of allowed model objects (`id` required; `name` and `description` optional) |
| `AGENSMITH_CHAT_IMAGE` | Chat Sandbox | Docker image; default `node:24-bookworm-slim` |
| `AGENSMITH_CHAT_SESSION_DIR` | Chat persistence | Optional private path for Pi checkpoints; blank uses `~/.agensmith/chat-sessions` |
| `OPENROUTER_API_KEY` | LiteLLM inference | Upstream provider key; only the LiteLLM container should receive it |
| `OPENROUTER_MODEL_ID` | LiteLLM model alias | OpenRouter model ID with the `openrouter/` prefix |
| `LITELLM_PORT` | Local gateway | Host port mapped to LiteLLM's container port 4000; default 4001 |
| `LITELLM_MASTER_KEY` | LiteLLM service | Gateway administrator key; never give this to the app/browser |
| `LITELLM_SALT_KEY` | LiteLLM service | Persistent encryption salt; back it up and do not casually rotate |
| `LITELLM_POSTGRES_PASSWORD` | LiteLLM service | Password for LiteLLM's separate PostgreSQL database |
| `LITELLM_DATABASE_URL` | LiteLLM service | Compose-internal URL to `litellm-database`; not the app database URL |
| `AGENSMITH_DEV_AUTH` | Local UI development | Enables loopback-only local identity only in development and only when Supabase Auth is unconfigured |
| `POSTGRES_PASSWORD` | Optional local DB profile | Password for the optional standalone Compose PostgreSQL utility; not a Supabase replacement |

The runtime app uses `DATABASE_URL`; migrations use `DIRECT_URL`. The `litellm-database` hostname is only resolvable inside the Compose network and must not be used by the host-run Next.js application.

## How chat works

### Ask mode

- Text-only conversation.
- No file, shell, or repository tools.
- Suitable for explanations, design discussion, pasted code, and debugging advice.

### Sandbox mode

- The user explicitly switches to Sandbox mode to enable tools.
- A Linux container is started through the Docker CLI using the configured image.
- Available tools: `read`, `write`, `edit`, `bash`, `grep`, `glob`, and `ls`.
- The sandbox has no network access, no host filesystem mount, no repository checkout, and no application/provider credentials.
- Only `/workspace` is checkpointed after a successful response. `/tmp` and `/home/node` are temporary and reset each turn.
- Failed or cancelled turns do not replace the previous successful checkpoint.
- Workspace snapshot size, checkpoint size, response length, tool calls, steps, time, and observed token use are bounded in `agensmith.config.ts`.



## Database and persistence

Prisma models currently include:

- `User`
- `Workspace` and `WorkspaceSettings`
- `ChatSession`, `ChatMessage`, and `UsageEvent`
- `Project`

The migration history creates/synchronizes user profiles with Supabase Auth, backfills existing Auth users, and establishes owner-scoped application data and Row Level Security policies. Browser roles are not intended to access application tables directly; application data access is performed through authenticated, owner-scoped backend routes.

### Connection types

- `DATABASE_URL`: use the Supabase transaction pooler for app runtime connections (commonly port `6543` with `pgbouncer=true`).
- `DIRECT_URL`: use a direct database endpoint or session pooler (commonly port `5432`) for Prisma migrations. Do not use the transaction pooler.
- `SHADOW_DATABASE_URL`: only for `pnpm db:migrate`; it must point to a separate disposable Supabase-compatible database because Prisma can reset the shadow schema.

The portable migration launcher runs Prisma in a short-lived Linux Docker container on Windows, macOS, and Linux. It mounts the Prisma schema and Supabase CA certificate and passes only migration connection strings to that container. It keeps TLS verification enabled; do not work around certificate errors by disabling verification.

Chat transcript/usage records are database-backed. Pi session resume state and the chat sandbox workspace snapshot are private filesystem checkpoints. For production or multiple app replicas, use persistent private storage and ensure every replica that may serve the same conversation sees the same checkpoint directory.

## Security model

The implementation includes several safety boundaries:

- Supabase Auth for real users; local development identity is restricted to loopback development and is disabled when Supabase Auth is configured.
- Owner-scoped backend queries for workspaces, projects, sessions, and usage.
- Same-origin checks and request-body validation on state-changing API routes.
- Supabase database migrations enable RLS without browser-facing policies and revoke browser-role table privileges for the user/workspace/chat/usage tables. Backend routes enforce owner-scoped access using the server-side database connection.
- Provider credentials stay in LiteLLM; the app receives a restricted virtual key.
- Chat Sandbox uses an isolated Linux container without host mounts, network access, repository checkout, or credentials.

These controls reduce risk but do not make arbitrary public deployment automatically safe. Review the code, Docker daemon access, network exposure, Supabase policies, model budgets, and operational controls before exposing an instance to untrusted users.

## Development commands

Run from the repository root.

| Command | Purpose |
| --- | --- |
| `pnpm dev --port 3000` | Start the Next.js development server on loopback port 3000 |
| `pnpm build` | Generate Prisma client and build the Next.js application |
| `pnpm start --port 3000` | Start the production Next.js server |
| `pnpm lint` | Run ESLint |
| `pnpm typecheck` | Generate Prisma client, run Next type generation, and TypeScript checks |
| `pnpm test` | Run the complete Node test suite |
| `pnpm test:watch` | Run tests in watch mode |
| `pnpm test:coverage` | Run tests with Node coverage output |
| `pnpm db:generate` | Generate Prisma client without connecting to the database |
| `pnpm db:deploy` | Apply committed migrations using the portable Docker migration runner |
| `pnpm db:status` | Check migration status using the portable Docker migration runner |
| `pnpm db:migrate --name <name>` | Create a migration using a development DB and a separate disposable shadow DB |

### Tests

The suite uses Node's built-in test runner and the existing `tsx` dependency. Tests use mocked service boundaries and isolated temporary files; they do not require a running Supabase project, database, Docker daemon, LiteLLM, or OpenRouter service.

```sh
pnpm db:generate
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

Tests are unit and in-process integration tests, not full browser end-to-end or live infrastructure tests. They do not verify live Supabase OAuth/email delivery, actual database migration behavior, Docker execution, upstream model responses, or interactive browser workflows. The coverage command reports loaded source and does not enforce 100% coverage. Some Unix filesystem permission/symlink checks are skipped on Windows.

### Creating a database migration

Use a development Supabase-compatible database as `DIRECT_URL` and a separate disposable Supabase-compatible database as `SHADOW_DATABASE_URL`:

```sh
pnpm db:migrate --name describe_your_change
pnpm db:generate
```

Review the generated SQL before committing. Never use production or the application database as the shadow database. `pnpm db:deploy` is for applying existing migrations, not authoring them.

## API surface

The current Route Handler surface includes:

| Route | Methods / purpose |
| --- | --- |
| `/api/health` | `GET` — liveness response |
| `/api/account` | Account profile/security operations |
| `/api/auth/local` | `POST` / `DELETE` — loopback-only development session |
| `/api/chat` | `POST` — authenticated streaming chat |
| `/api/workspaces` | `GET` / `POST` — list/create owned workspaces |
| `/api/workspaces/[workspaceId]` | Workspace operations |
| `/api/workspaces/[workspaceId]/sessions` | Chat session history operations |
| `/api/workspaces/[workspaceId]/settings` | Workspace settings operations |
| `/api/workspaces/[workspaceId]/usage` | Workspace usage summary |
| `/api/projects` | `GET` / `POST` — list/connect workspace repositories |
| `/auth/callback` | Supabase OAuth callback |
| `/auth/confirm` | Supabase email/token confirmation handler |

For exact request and response contracts, see the route handlers, Zod schemas in `src/lib/validation.ts`, and contracts in `src/lib/agensmith/`.

## Current limitations and implementation notes

- Chat Sandbox is intentionally not connected to a user's real local repository. It is a safe scratch environment, not a general-purpose remote IDE.
- Chat checkpoint storage is filesystem-backed. Ephemeral/serverless filesystems and independent per-replica disks are not suitable without shared persistent storage.
- The included automated suite does not replace live service/infrastructure testing.
- Model availability, free-tier status, provider pricing, and service quotas can change. Confirm current OpenRouter/LiteLLM terms and model availability before relying on them.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Prisma `P1011` / TLS certificate error | Confirm the Supabase CA file is correct and use `pnpm db:status` / `pnpm db:deploy` rather than bypassing TLS verification. |
| Migration `P1001` / cannot reach DB | Check Supabase project status, VPN/firewall, endpoint, and pooler. Use direct/session pooler for `DIRECT_URL`. |
| Migration command rejects port `6543` | `DIRECT_URL` must not use the transaction pooler; use direct or session pooler. |
| Docker is unavailable | Start Docker Desktop/Engine, enable Linux containers, and check `docker version` and `docker compose version`. |
| Docker bind mount denied | Allow the repository drive/folder in Docker Desktop file sharing and verify the Docker context. |
| Auth redirect is incorrect | Align `APP_URL`, browser origin, Supabase Site URL, and redirect allowlist. |
| Chat model call fails | Check LiteLLM container logs, OpenRouter key/model, LiteLLM virtual-key model permissions/budget, and `LITELLM_BASE_URL`. |
| Chat Sandbox fails to start | Check Docker daemon access and pull `node:24-bookworm-slim`. |
| Config fails at startup | Ensure `AGENSMITH_CHAT_MODELS` is valid, non-empty JSON and contains at least one valid provider/model ID. |

Stop local LiteLLM services without deleting their persisted database volume:

```sh
docker compose --env-file .env -f infra/docker-compose.yml down
```

Do not add `--volumes` unless you intentionally want to delete LiteLLM's persisted data.

## Documentation

- [`SETUP.md`](./SETUP.md) — full Windows, macOS, and Linux local setup.

## License

See [`LICENSE`](./LICENSE).

## Author

**Saurabh Singh Yadav**

# AgenSmith — Local Setup Guide

This guide explains how to install and run the current AgenSmith repository on **Windows 10/11, macOS, and Linux**. It follows the implementation in this repository rather than the earlier bootstrap proposal.

For the product overview and architecture, read [`README.md`](./README.md).

## 1. What you need


| Requirement | Version / notes | Why it is needed |
| --- | --- | --- |
| Git | Current stable | Clone/update the repository (optional if using a ZIP) |
| Node.js | **24.x** | Next.js app, scripts, and tests |
| pnpm | **12.16.1** | Package manager pinned in `package.json` |
| Docker | Docker Desktop with Linux containers on Windows/macOS; Docker Engine + Compose v2 on Linux | LiteLLM service/database, Prisma migration container, and chat sandbox |
| Supabase project | Auth + PostgreSQL | Current migrations depend on Supabase Auth schema/roles |
| OpenRouter account/API key | At least one available model | Upstream model inference through LiteLLM |


### Important architecture distinction

- The **Next.js app runs on your host** during local development.
- **LiteLLM and its own PostgreSQL database run in Docker Compose**.
- **Chat Sandbox runs in a separate Linux Docker container** created by the app through the Docker CLI.
- **Prisma migrations run in a short-lived Linux Docker container** to keep TLS behavior consistent across operating systems.

A plain local PostgreSQL server is not a drop-in replacement for the current application database migration history. The migrations create Supabase Auth triggers/use Supabase database roles. A properly configured local Supabase stack may be used, but this guide uses a hosted Supabase project.

## 2. Install prerequisites by operating system

### Windows 10 / Windows 11

1. Install Git for Windows.
2. Install Node.js 24.x (the official Windows installer or a Windows Node version manager such as nvm-windows).
3. Enable Corepack and activate the exact pnpm version:

   ```powershell
   corepack enable
   corepack prepare pnpm@12.16.1 --activate
   ```

4. Install Docker Desktop and enable its **WSL 2 backend**. Use **Linux containers**, not Windows containers. Start Docker Desktop and wait until the engine is running.
5. If the project is stored on a drive other than C:, ensure Docker Desktop can access that drive/folder. Docker Desktop may prompt for file sharing or WSL integration permissions.
6. Open a new PowerShell terminal and verify:

   ```powershell
   node --version
   pnpm --version
   git --version
   docker version
   docker compose version
   ```

Expected major versions: Node `v24.x`, pnpm `12.16.1`, and Docker Compose v2. If `corepack` is unavailable, install pnpm 12.16.1 using the official pnpm installation instructions instead.

**Recommended Windows workflow:** run the Next.js app from PowerShell or from a WSL2 Linux shell consistently. If using WSL2, enable Docker Desktop's WSL integration for that distribution. Do not mix Windows `node_modules` with a WSL/Linux installation; install dependencies separately in the environment where you run the app.

### macOS

1. Install Apple's command-line developer tools if Git is not already available:

   ```sh
   xcode-select --install
   ```

2. Install Node.js 24.x using the official installer or a version manager such as `nvm`.
3. Activate pnpm 12.16.1:

   ```sh
   corepack enable
   corepack prepare pnpm@12.16.1 --activate
   ```

4. Install Docker Desktop for your Mac architecture (Apple silicon or Intel) and start it.
5. Verify:

   ```sh
   node --version
   pnpm --version
   git --version
   docker version
   docker compose version
   ```

### Linux (Ubuntu/Debian example)

1. Install Git and Node.js 24.x using the official Node.js repository, a version manager such as `nvm`, or your preferred trusted package source. Avoid relying on a distribution repository that provides an older Node.js version.
2. Activate pnpm 12.16.1:

   ```sh
   corepack enable
   corepack prepare pnpm@12.16.1 --activate
   ```

3. Install Docker Engine and the Docker Compose v2 plugin using Docker's official instructions for your distribution.
4. Start and enable Docker:

   ```sh
   sudo systemctl enable --now docker
   ```

5. Verify:

   ```sh
   node --version
   pnpm --version
   git --version
   docker version
   docker compose version
   ```

   If you want to run Docker without `sudo`, add your user to the Docker group only after reviewing Docker's security implications. Membership in the Docker group is effectively root-level access on many Linux systems. Otherwise, configure a safe privileged workflow for the Docker commands used by AgenSmith.

## 3. Get the AgenSmith source code

### Option A — Clone from GitHub

Use your repository URL:

```sh
git clone YOUR_AGENSMITH_REPOSITORY_URL agensmith
cd agensmith
```

### Option B — Use the ZIP archive

1. Extract the project ZIP into a development folder.
2. Open a terminal in the extracted `agensmith` directory — the directory containing `package.json`, `pnpm-lock.yaml`, and `.env.example`.
3. Do not run commands from the parent folder.

Check that the correct directory is open:

```sh
node -p "require('./package.json').name"
```

It should print `agensmith`.

## 4. Install Node dependencies

From the repository root:

```sh
pnpm install --frozen-lockfile
```

This installs the exact dependency graph recorded in `pnpm-lock.yaml`. Do not copy `node_modules` from another computer or operating system. Each machine should install its own dependencies.

## 5. Create your local environment file

Create `.env` from `.env.example`. The following Node command works in PowerShell, macOS, and Linux and refuses to overwrite an existing `.env`:

```sh
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.env', fs.constants.COPYFILE_EXCL)"
```

If `.env` already exists, keep it and edit it instead of rerunning the copy command.

Never commit `.env`. It contains database passwords, provider credentials, and gateway keys. The repository's `.gitignore` excludes `.env*` except `.env.example`.

## 6. Create and configure Supabase

The current app uses Supabase Auth for real user identity and Supabase-hosted PostgreSQL for application data.

### 6.1 Create a Supabase project

1. Create a project in the Supabase dashboard.
2. Set a strong database password and store it securely.
3. Wait for the database to finish provisioning.
4. Open the project's **Connect** dialog and note the connection details.

The **database password** is not the Supabase publishable key, secret key, or service-role key. Use the database password only in the PostgreSQL connection URLs.

### 6.2 Configure Auth

In `.env`, set:

```dotenv
NEXT_PUBLIC_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="YOUR_SUPABASE_PUBLISHABLE_KEY"
```

Use the Supabase **publishable** key. Do not put a service-role/secret key in a `NEXT_PUBLIC_` variable.

In Supabase Dashboard → Authentication → URL Configuration:

- Set **Site URL** to `http://127.0.0.1:3000`.
- Add `http://127.0.0.1:3000/auth/callback` to the redirect allowlist. For local development, a callback wildcard such as `http://127.0.0.1:3000/auth/callback**` can be used if required by your Supabase configuration.
- If your email templates use the token-hash confirmation route, also allow the `/auth/confirm` route on the same origin.
- When deploying, add the real HTTPS application origin and exact callback routes. Do not leave broad development wildcards in production.
- Enable email/password authentication and configure email confirmation/password recovery as required.
- If using GitHub sign-in, enable the GitHub provider in Supabase and configure the OAuth app with the callback URL shown by Supabase.

Keep the URL host consistent. `localhost` and `127.0.0.1` are different origins for redirect/cookie purposes. This guide uses `127.0.0.1` throughout.

### 6.3 Configure PostgreSQL URLs

Use the exact host, username, database name, and ports shown by your Supabase project's Connect dialog.

Set:

- `DATABASE_URL` to the **transaction pooler** connection for normal app queries (commonly port `6543`).
- `DIRECT_URL` to the **session pooler** (commonly port `5432`) or a reachable direct database endpoint for migrations.

Example format only — replace every placeholder with your own values:

```dotenv
DATABASE_URL="postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@POOLER_HOST:6543/postgres?pgbouncer=true&sslmode=verify-full&sslrootcert=infra/certs/supabase-ca.crt"
DIRECT_URL="postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=infra/certs/supabase-ca.crt"
```

Important:

- Do not use port `6543` or `pgbouncer=true` in `DIRECT_URL`.
- URL-encode special characters in the database username/password. For example, `@` becomes `%40`, `#` becomes `%23`, and `:` becomes `%3A`.
- Do not paste a Supabase API key where the database password belongs.
- Use the exact pooler host from the Connect dialog. The session pooler is useful where a direct endpoint is not reachable over IPv4.

### 6.4 Install the Supabase CA certificate

1. Download the database CA certificate from the trusted Supabase dashboard/documentation for your project/connection.
2. Create the directory `infra/certs` if it does not exist.
3. Save the certificate as:

   ```text
   infra/certs/supabase-ca.crt
   ```

4. Confirm the file is PEM format and contains a certificate block beginning with `-----BEGIN CERTIFICATE-----`.

The `infra/certs/` directory is ignored by Git. Do not commit private certificates or project-specific trust material. Use forward slashes in the `.env` URL on every OS.

**Do not disable TLS verification** to get around a certificate error. The migration runner and database configuration are designed to verify the certificate.

### 6.5 Apply the database migrations

After setting `DATABASE_URL`, `DIRECT_URL`, and placing the CA certificate:

```sh
pnpm db:deploy
pnpm db:status
pnpm db:generate
```

The first migration command builds a small migration Docker image and downloads the pinned Prisma/dotenv versions. Later runs reuse Docker's build cache. The migration container is short-lived and removed after execution.

The migration launcher:

- Uses `DIRECT_URL` only; it does not silently fall back to the transaction pooler.
- Rejects transaction-pooler URLs for migrations.
- Mounts the Prisma schema and CA certificate into the container.
- Keeps certificate and hostname verification enabled.
- Does not mount the full application directory or `.env` into the migration container.

If this is a new Supabase project, the migrations create the application tables and Supabase Auth integration required by the app. Existing Auth users are backfilled by the migration logic.

## 7. Configure LiteLLM and OpenRouter

AgenSmith does not call OpenRouter directly. LiteLLM is the gateway between AgenSmith/Pi and OpenRouter. OpenRouter credentials belong in the LiteLLM container environment.

### 7.1 Create an OpenRouter API key

Create an API key in your OpenRouter account. Check that the model IDs you plan to use are available to your account and that their pricing/limits match your expectations.

Set these `.env` values:

```dotenv
OPENROUTER_API_KEY="YOUR_OPENROUTER_API_KEY"
# Must use LiteLLM's OpenRouter provider prefix:
OPENROUTER_MODEL_ID="openrouter/YOUR_PROVIDER/YOUR_MODEL"
```

The `.env.example` includes sample model IDs for `AGENSMITH_CHAT_MODELS`. Treat them as examples only; free model availability and identifiers can change.

### 7.2 Generate gateway secrets

Generate separate random values for the LiteLLM master key, salt, and database password. Run this command three times and use a different value each time:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set:

```dotenv
LITELLM_MASTER_KEY="sk-REPLACE_WITH_A_LONG_RANDOM_VALUE"
LITELLM_SALT_KEY="REPLACE_WITH_A_DIFFERENT_LONG_RANDOM_VALUE"
LITELLM_POSTGRES_PASSWORD="REPLACE_WITH_ANOTHER_RANDOM_VALUE"
LITELLM_PORT="4001"
LITELLM_BASE_URL="http://127.0.0.1:4001/v1"
```

Use a master key with the required `sk-` prefix. Preserve the salt key: LiteLLM uses it for encryption, and rotating it without a migration/rotation plan can make stored encrypted values unreadable.

Construct `LITELLM_DATABASE_URL` using the same password as `LITELLM_POSTGRES_PASSWORD`. Because the generated password is hexadecimal, it does not need URL encoding:

```dotenv
LITELLM_DATABASE_URL="postgresql://litellm:THE_SAME_LITELLM_POSTGRES_PASSWORD@litellm-database:5432/litellm"
```

`litellm-database` is the internal Compose service name. It is correct for LiteLLM running inside Docker and is not a hostname that the host-run Next.js app can use.

### 7.3 Start LiteLLM

From the repository root:

```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d litellm
docker compose --env-file .env -f infra/docker-compose.yml ps
```

The Compose configuration starts the dedicated LiteLLM PostgreSQL database and waits for its health check before starting LiteLLM. LiteLLM listens inside the container on port `4000`; the host port defaults to `4001`.

Check logs if it does not become healthy:

```sh
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 litellm
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 litellm-database
```

### 7.4 Create a budget-limited LiteLLM virtual key

AgenSmith must use a **virtual key**, not `LITELLM_MASTER_KEY`.

Use the LiteLLM key-management interface or the authenticated `POST /key/generate` endpoint on your local gateway. The endpoint is normally:

```text
http://127.0.0.1:4001/key/generate
```

Authenticate using the LiteLLM master key in the `Authorization: Bearer ...` header. Create a virtual key with a budget and model permissions restricted to:

- `agensmith-agent`
- Each enabled chat route, named `chat/<provider>/<model>` for the IDs in `AGENSMITH_CHAT_MODELS`

Example request body shape (set a budget appropriate to your account and add the exact chat aliases you enabled):

```json
{
  "models": [
    "agensmith-agent",
    "chat/provider/model-id"
  ],
  "max_budget": 1000
}
```

This is an illustrative payload; check the LiteLLM version's key-generation schema if your gateway rejects an option. Copy the returned virtual key into `.env`:

```dotenv
LITELLM_API_KEY="YOUR_BUDGET_LIMITED_VIRTUAL_KEY"
AGENSMITH_MODEL="agensmith-agent"
```

Do not use the master key for the app. Do not expose either key to browser code. LiteLLM/OpenRouter gateway usage is the authoritative provider spend source; AgenSmith's usage counters are observational application analytics, not a second billing ledger.

### 7.5 Check the chat model allowlist

`AGENSMITH_CHAT_MODELS` must be a valid, non-empty JSON array. Every item needs an `id`; `name` and `description` are optional. Example:

```dotenv
AGENSMITH_CHAT_MODELS='[
  {"id":"provider/model-a:free","name":"Model A","description":"General assistance"},
  {"id":"provider/model-b:free","name":"Model B","description":"Code and reasoning"}
]'
```

The IDs should be OpenRouter model IDs without the `openrouter/` prefix. LiteLLM maps them through the `chat/*` wildcard route. The virtual key must permit the corresponding `chat/<id>` aliases. If you change this list, update the virtual key's model permissions and restart the app.

The default `Auto` routing is deterministic and selects only among configured entries. If its preferred model is not enabled, it selects the first enabled model. It does not automatically switch to a paid provider or model.

## 8. Prepare the chat Docker image

Chat Sandbox mode needs the Docker CLI and a running Linux Docker engine accessible to the Node.js process running Next.js.

Pull the default image once:

```sh
docker pull node:24-bookworm-slim
```

Verify Docker can run it:

```sh
docker run --rm node:24-bookworm-slim node --version
```

On Windows, Docker Desktop must be in Linux-container mode. On macOS and Linux, ensure the Docker engine is running and your user/process has permission to access it.

## 9. Start AgenSmith

Confirm `.env` includes at least:

```dotenv
APP_URL="http://127.0.0.1:3000"
LITELLM_BASE_URL="http://127.0.0.1:4001/v1"
LITELLM_API_KEY="YOUR_BUDGET_LIMITED_VIRTUAL_KEY"
AGENSMITH_MODEL="agensmith-agent"
LITELLM_PORT="4001"
```

Start the development server:

```sh
pnpm dev --port 3000
```

Open:

<http://127.0.0.1:3000>

Keep the terminal open while developing. Stop the server with `Ctrl+C`.

### Authentication choices

**Recommended: real Supabase Auth.** Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, set the Supabase Site URL/redirect allowlist, and use the signup/login flow.

**Local UI development identity.** The template sets `AGENSMITH_DEV_AUTH="true"`. This can enable the deterministic local developer identity only when:

- `NODE_ENV` is `development`;
- `APP_URL` is a loopback URL (`localhost`, `127.0.0.1`, or `[::1]`);
- the request host and forwarded-address checks are loopback-only; and
- Supabase Auth URL/key are not configured.

If both Supabase Auth values are present, Supabase Auth takes precedence and local identity is disabled. Local development identity is not production authentication. **It does not remove the PostgreSQL requirement:** the current application data schema and migration history still require a Supabase-compatible database.

## 10. Use the application

1. Open the local URL.
2. Sign up/sign in with Supabase, or use the local development identity if intentionally configured.
3. Create or select a workspace.
4. Open **Chat**.
5. Use **Ask** for text-only questions and pasted code.
6. Switch to **Sandbox** only when you want the agent to use its isolated Linux tools.
7. Connect a GitHub repository from the Repositories section to associate repository details with your workspace.
8. Review workspace settings, chat history, and Usage & insights.

Remember: Chat Sandbox works in its own isolated scratch workspace. It does not mount or edit your PC's AgenSmith source directory or the connected GitHub repository.



## 11. Run tests and quality checks

These checks can be run without live Supabase, Docker, LiteLLM, or OpenRouter services. Generate the Prisma client first:

```sh
pnpm db:generate
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

Useful test options:

```sh
pnpm test:watch
pnpm test:coverage
pnpm test --test-name-pattern="rejects"
pnpm test tests/auth.test.mjs
```

The suite uses Node's built-in test runner and project mocks. It does not provide browser end-to-end coverage or validate live infrastructure integrations.

## 12. Common platform-specific notes

### Windows notes

- Use PowerShell, Windows Terminal, or WSL2 consistently for a given installation.
- Docker Desktop must run Linux containers; the chat image is Linux-based.
- Allow Docker Desktop to access the project drive/folder. A bind-mount error during migrations often means folder sharing or WSL integration is not configured.
- If `pnpm` is blocked by PowerShell execution policy, use the supported Corepack shim or run the command from `cmd.exe`/WSL2; do not change machine-wide policy without understanding the security impact.
- Use forward slashes in certificate paths embedded in PostgreSQL URLs: `infra/certs/supabase-ca.crt`.
- Restrict access to the checkpoint folder using Windows filesystem ACLs. Do not expose it through a static/public directory.

### macOS notes

- Install the Docker Desktop build that matches Apple silicon or Intel.
- If Docker commands work in Terminal but not from an IDE, check which user/environment launches the Next.js process and whether it can access the Docker socket/context.
- Keep the certificate file in the project-relative path used in `.env`.

### Linux notes

- Ensure the Docker daemon is active and the user running `pnpm dev` can access it.
- Docker group membership is privileged; assess the security implications before adding users.
- The migration Compose file includes a `host.docker.internal` host-gateway mapping for host database scenarios.
- On Unix, chat checkpoint directories are required to have owner-only permissions; the app rejects overly permissive or symlinked checkpoint directories.

## 13. Troubleshooting

### `pnpm` is not recognized

Close and reopen the terminal after enabling Corepack. Verify `corepack --version`, then run:

```sh
corepack enable
corepack prepare pnpm@12.16.1 --activate
```

If Corepack is not included in your Node installation, install the pinned pnpm release using pnpm's official instructions.

### Docker daemon is unavailable

Start Docker Desktop or the Linux Docker service. Then check:

```sh
docker version
docker compose version
docker info
```

If the client section works but the server section fails, the engine is not running or your user cannot access it.

### Prisma migration fails with certificate/TLS error

- Confirm the CA certificate was downloaded from the correct Supabase project/trusted dashboard.
- Confirm it is a PEM certificate and exists at `infra/certs/supabase-ca.crt`.
- Confirm `sslrootcert` points to the correct file and uses forward slashes.
- Use the migration commands in this guide (`pnpm db:deploy`, `pnpm db:status`).
- Do not set `rejectUnauthorized=false`, disable hostname verification, or replace the CA with an arbitrary certificate.

### Prisma cannot reach the database (`P1001`)

- Confirm the Supabase project is active.
- Check VPN, firewall, network access, host and port.
- Confirm `DATABASE_URL` uses the transaction pooler and `DIRECT_URL` uses a direct/session endpoint.
- If the direct endpoint is unreachable over IPv4, try the Supabase session pooler for `DIRECT_URL`.

### `DIRECT_URL` is rejected because of port 6543

Port `6543` is the transaction pooler. Set `DIRECT_URL` to the session pooler or direct endpoint (commonly port `5432`). Remove `pgbouncer=true` from `DIRECT_URL`.

### Supabase login redirects to the wrong address

Use the same origin in all places:

- Browser URL: `http://127.0.0.1:3000`
- `APP_URL`: `http://127.0.0.1:3000`
- Supabase Site URL: `http://127.0.0.1:3000`
- Redirect allowlist: include the callback path on that exact host.

Do not mix `localhost` and `127.0.0.1`.

### LiteLLM starts but chat model calls fail

Check:

1. `OPENROUTER_API_KEY` is valid and set in `.env`.
2. `OPENROUTER_MODEL_ID` uses the `openrouter/` prefix and is available.
3. `LITELLM_MASTER_KEY`, `LITELLM_SALT_KEY`, and `LITELLM_DATABASE_URL` are configured.
4. `LITELLM_API_KEY` is a generated virtual key, not the master key.
5. The virtual key permits `agensmith-agent` and the exact `chat/<model-id>` routes.
6. `AGENSMITH_CHAT_MODELS` is valid JSON and includes the model ID selected in the UI.
7. The base URL uses the host-mapped port, normally `http://127.0.0.1:4001/v1`.

View logs:

```sh
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 litellm
```

### Chat Sandbox fails but Ask mode works

Ask mode does not need Docker tools. Sandbox mode does. Confirm the Docker daemon is accessible from the Next.js process and pull the image:

```sh
docker pull node:24-bookworm-slim
```



### Configuration error mentions `AGENSMITH_CHAT_MODELS`

The variable must be a valid, non-empty JSON array. Preserve the outer single quotes in `.env` and use valid JSON double quotes inside the array. Every entry needs a valid provider/model `id`.

## 14. Stop local services

Stop the Next.js server with `Ctrl+C` in its terminal.

Stop LiteLLM and its database without deleting their persistent volume:

```sh
docker compose --env-file .env -f infra/docker-compose.yml down
```

Do **not** add `--volumes` unless you intentionally want to delete LiteLLM's PostgreSQL data.

## 15. Update the project

If cloned from Git:

```sh
git pull --ff-only
pnpm install --frozen-lockfile
pnpm db:deploy
pnpm db:generate
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

Review changes to `.env.example`, `infra/docker-compose.yml`, Prisma migrations, and `agensmith.config.ts` before updating a running deployment. Back up application data, LiteLLM data, its encryption salt, and private chat checkpoints before production upgrades.

## 16. Official documentation

- [Node.js downloads](https://nodejs.org/en/download)
- [Corepack documentation](https://nodejs.org/api/corepack.html)
- [pnpm installation](https://pnpm.io/installation)
- [Docker Desktop](https://docs.docker.com/desktop/)
- [Docker Engine installation](https://docs.docker.com/engine/install/)
- [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Supabase Auth URL configuration](https://supabase.com/docs/guides/auth/redirect-urls)
- [OpenRouter API keys](https://openrouter.ai/keys)
- [LiteLLM documentation](https://docs.litellm.ai/)

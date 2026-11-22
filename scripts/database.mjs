import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { config as loadEnvironment } from "dotenv";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
loadEnvironment({ path: resolve(projectRoot, ".env"), quiet: true });

function runDocker(argumentsList, environment) {
  const result = spawnSync("docker", argumentsList, {
    cwd: projectRoot,
    env: environment,
    shell: false,
    windowsHide: true,
    stdio: "inherit",
  });

  if (result.error) {
    console.error("[agensmith] Cannot start Docker. Install Docker with Compose v2 and start its Linux engine.");
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  const [action, ...argumentsList] = process.argv.slice(2);
  if (!["deploy", "status", "dev"].includes(action)) {
    throw new Error("Expected a migration action: deploy, status, or dev.");
  }
  if (!process.env.DIRECT_URL) {
    throw new Error("Set DIRECT_URL in .env or the process environment. Migrations never fall back to the transaction pooler.");
  }

  let migrationUrl;
  try {
    migrationUrl = new URL(process.env.DIRECT_URL);
  } catch {
    throw new Error("DIRECT_URL must be a valid PostgreSQL URL. URL-encode special characters in the password.");
  }
  if (!["postgres:", "postgresql:"].includes(migrationUrl.protocol)) {
    throw new Error("DIRECT_URL must use the postgres: or postgresql: protocol.");
  }
  if (migrationUrl.port === "6543" || migrationUrl.searchParams.get("pgbouncer") === "true") {
    throw new Error("Use a direct connection or the session pooler for DIRECT_URL, not the transaction pooler.");
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(migrationUrl.hostname)) {
    throw new Error("Inside Docker, localhost is the migration container. Use host.docker.internal for a host database, or a reachable database hostname.");
  }

  const certificate = migrationUrl.searchParams.get("sslrootcert");
  const certificatePath = resolve(projectRoot, certificate || "infra/certs/supabase-ca.crt");
  if (!existsSync(certificatePath)) {
    throw new Error("The database CA certificate is missing. Set sslrootcert to the downloaded CA file before running migrations.");
  }
  if (!readFileSync(certificatePath, "utf8").includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error("The database CA file must contain a PEM certificate.");
  }
  if (certificate) {
    // Translate host paths, including Windows drive letters, to one private container path.
    migrationUrl.searchParams.set("sslrootcert", "/opt/agensmith/infra/certs/supabase-ca.crt");
  }

  let shadowDatabaseUrl = "";
  if (action === "dev") {
    if (!process.env.SHADOW_DATABASE_URL) {
      throw new Error("Schema development requires SHADOW_DATABASE_URL pointing to a separate disposable Supabase-compatible database. Use db:deploy to apply existing migrations.");
    }
    let shadowUrl;
    try {
      shadowUrl = new URL(process.env.SHADOW_DATABASE_URL);
    } catch {
      throw new Error("SHADOW_DATABASE_URL must be a valid PostgreSQL URL.");
    }
    if (!["postgres:", "postgresql:"].includes(shadowUrl.protocol)
      || shadowUrl.port === "6543" || shadowUrl.searchParams.get("pgbouncer") === "true") {
      throw new Error("SHADOW_DATABASE_URL must use a direct PostgreSQL connection or session pooler.");
    }
    if (["localhost", "127.0.0.1", "[::1]"].includes(shadowUrl.hostname)) {
      throw new Error("Use host.docker.internal or a reachable database hostname for SHADOW_DATABASE_URL.");
    }
    const shadowCertificate = shadowUrl.searchParams.get("sslrootcert");
    if (shadowCertificate) {
      if (resolve(projectRoot, shadowCertificate) !== certificatePath) {
        throw new Error("DIRECT_URL and SHADOW_DATABASE_URL must use the same CA file in this migration container.");
      }
      shadowUrl.searchParams.set("sslrootcert", "/opt/agensmith/infra/certs/supabase-ca.crt");
    }
    // Catch the common destructive mistake before Prisma can reset the shadow schema.
    if (shadowUrl.hostname === migrationUrl.hostname && shadowUrl.port === migrationUrl.port
      && shadowUrl.pathname === migrationUrl.pathname && shadowUrl.username === migrationUrl.username) {
      throw new Error("SHADOW_DATABASE_URL must not point to the development database. Use a separate disposable database/project.");
    }
    shadowDatabaseUrl = shadowUrl.toString();
  }

  const environment = {
    ...process.env,
    DIRECT_URL: migrationUrl.toString(),
    SHADOW_DATABASE_URL: shadowDatabaseUrl,
    MIGRATION_CA_FILE: certificatePath,
    MIGRATION_READ_ONLY: action === "dev" ? "false" : "true",
  };
  const composeArguments = [
    "compose",
    "--project-name", "agensmith-migrations",
    "--file", resolve(projectRoot, "infra/migrations/compose.yml"),
  ];
  const prismaVersion = require("prisma/package.json").version;
  const dotenvVersion = require("dotenv/package.json").version;

  // The tiny build context contains no application files or .env. Unchanged builds are cached.
  runDocker([
    ...composeArguments, "build",
    "--build-arg", `PRISMA_VERSION=${prismaVersion}`,
    "--build-arg", `DOTENV_VERSION=${dotenvVersion}`,
    "migrations",
  ], environment);

  const userArguments = typeof process.getuid === "function"
    ? ["--user", `${process.getuid()}:${process.getgid()}`]
    : [];
  runDocker([
    ...composeArguments, "run", "--rm", "--no-deps",
    ...(action === "dev" ? [] : ["--interactive=false", "--no-TTY"]),
    ...userArguments,
    "migrations", "migrate", action, ...argumentsList,
  ], environment);
}

try {
  main();
} catch (error) {
  console.error(`[agensmith] ${error instanceof Error ? error.message : "Migration setup failed."}`);
  process.exitCode = 1;
}
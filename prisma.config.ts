import "dotenv/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig } from "prisma/config";

function migrationConnectionUrl(value: string) {
  const url = new URL(value);
  const rootCertificate = url.searchParams.get("sslrootcert");
  if (rootCertificate) {
    // Prisma's native schema engine calls the root CA parameter sslcert.
    url.searchParams.set("sslcert", resolve(dirname(fileURLToPath(import.meta.url)), rootCertificate));
    url.searchParams.delete("sslrootcert");
  }
  if (url.searchParams.get("sslmode") === "verify-full") {
    url.searchParams.set("sslmode", "require");
    url.searchParams.set("sslaccept", "strict");
  }
  return url.toString();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Client generation needs no live database; the migration launcher requires DIRECT_URL.
    url: migrationConnectionUrl(process.env.DIRECT_URL || "postgresql://localhost:5432/agensmith"),
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: migrationConnectionUrl(process.env.SHADOW_DATABASE_URL) }
      : {}),
  },
});
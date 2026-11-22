import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import config from "../../agensmith.config";

const globalDatabase = globalThis as unknown as { agenSmithDatabase?: PrismaClient };

export function getDatabase() {
  if (!config.database.url) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (!globalDatabase.agenSmithDatabase) {
    const adapter = new PrismaPg({
      connectionString: config.database.url,
      max: config.database.poolSize,
      connectionTimeoutMillis: config.database.connectionTimeoutMs,
      idleTimeoutMillis: config.database.idleTimeoutMs,
    });
    globalDatabase.agenSmithDatabase = new PrismaClient({ adapter });
  }

  return globalDatabase.agenSmithDatabase;
}
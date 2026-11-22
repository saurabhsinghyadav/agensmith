import "server-only";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/server";
import { syncDatabaseUser } from "@/lib/auth/sync-user";
import config from "../../agensmith.config";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function requireUser(options: { database?: boolean } = {}) {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "Sign in with Supabase or enable local development sign-in to continue.");
  if (options.database !== false) {
    if (!config.database.url) throw new ApiError(503, "Configure PostgreSQL and apply the schema first.");
    await syncDatabaseUser(user);
  }
  return user;
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const allowedOrigin = new URL(config.app.url).origin;
  if (!origin || origin !== allowedOrigin) throw new ApiError(403, "Cross-origin request rejected.");
}

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  // Read incrementally so chunked requests cannot bypass the size limit.
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "A JSON body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > config.app.requestBodyBytes) {
      await reader.cancel();
      throw new ApiError(413, "Request body is too large.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ApiError(400, "Invalid JSON body.");
  }
  return schema.parse(body);
}

export function apiError(error: unknown) {
  if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return Response.json({ error: error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
  // Never return provider/database messages that might contain credentials.
  console.error("[agensmith] API operation failed", error instanceof Error ? error.name : "UnknownError");
  return Response.json({ error: "The operation failed. Check your service configuration and try again." }, { status: 500 });
}
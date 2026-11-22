export async function GET() {
  // Liveness only. Configuration and database details are never exposed publicly.
  return Response.json({ status: "ok", service: "agensmith" });
}
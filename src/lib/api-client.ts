export async function apiRequest<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (response.status === 204 && response.ok) return undefined as T;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "The request failed. Please try again.");
  return payload;
}
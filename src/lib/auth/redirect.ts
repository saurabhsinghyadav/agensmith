// Keep authentication redirects inside known application routes, never on external origins.
export function getSafeAuthRedirect(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\s\u0000-\u001f]/.test(value)) return "/app";
  try {
    const url = new URL(value, "https://agensmith.invalid");
    if (url.origin !== "https://agensmith.invalid") return "/app";
    if (url.pathname !== "/app" && !url.pathname.startsWith("/app/") && url.pathname !== "/try" && url.pathname !== "/reset-password") return "/app";
    // Never forward authentication credentials to the destination page.
    for (const parameter of ["code", "token_hash", "type", "error", "error_description"]) url.searchParams.delete(parameter);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/app";
  }
}
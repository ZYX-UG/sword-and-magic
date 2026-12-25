// Pages advanced-mode entry. Only these routes invoke it; all game/static
// assets are a byte-for-byte copy of the primary release, served by Pages.
const methods = new Map([
  ["/api/health", "GET"], ["/api/me", "GET"],
  ["/api/register", "POST"], ["/api/login", "POST"], ["/api/logout", "POST"],
  ["/ws", "GET"]
]);
function reject(status) {
  return Response.json({ error: status === 404 ? "not found" : "unavailable" },
    { status, headers: { "Cache-Control": "no-store" } });
}
export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (!env.GAME || !env.PUBLIC_HOST || u.host !== env.PUBLIC_HOST) return reject(404);
    const method = methods.get(u.pathname);
    if (!method) return reject(404);
    if (request.method !== method) return reject(405);
    // Do not rewrite URL, Host, Origin, cookies, or Upgrade. Do not add CORS.
    // Only the canonical host is allowed; preview/static aliases have no authority.
    const origin = request.headers.get("Origin");
    if (origin && origin !== u.origin) return reject(403);
    // Forward the original Response, including the paired socket on a 101.
    return env.GAME.fetch(request);
  }
};

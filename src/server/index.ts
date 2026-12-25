import { AuthBudget } from "./socket-policy";
import { World } from "./world";

export { World };

interface Env {
  WORLD: DurableObjectNamespace;
  ASSETS: Fetcher;
  ADMIN_TOKEN?: string;
}

const VERSION = "0.10.0";
const WORLD_ID = "world";
const SESSION_COOKIE = "sm_session";
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
const PBKDF2_ITERATIONS = 50000;
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fff]{2,16}$/;
const authBudget = new AuthBudget();
const enc = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

async function hashPassword(password: string, saltHex?: string): Promise<{ salt: string; hash: string }> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return { salt: saltHex ?? toHex(salt), hash: toHex(bits) };
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function world(env: Env): any {
  return env.WORLD.get(env.WORLD.idFromName(WORLD_ID));
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders },
  });
}

function getCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function sessionCookie(token: string, request: Request, maxAgeSec: number): string {
  const url = new URL(request.url);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const secure = url.protocol === "https:" && !local ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`;
}

async function readJson(request: Request): Promise<any | null> {
  try {
    const text = await request.text();
    if (text.length > 4096) return null;
    const data = JSON.parse(text);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

async function currentUser(request: Request, env: Env): Promise<{ username: string; tokenHash: string } | null> {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const session = await world(env).getSession(tokenHash);
  if (!session?.username) return null;
  return { username: session.username, tokenHash };
}

async function issueSession(username: string, verifiedHash: string, request: Request, env: Env): Promise<string | null> {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toHex(tokenBytes);
  const tokenHash = await sha256Hex(token);
  if (!await world(env).createSession(tokenHash, username, SESSION_TTL_MS, verifiedHash)) return null;
  return sessionCookie(token, request, Math.floor(SESSION_TTL_MS / 1000));
}

function validPassword(pw: unknown): pw is string {
  return typeof pw === "string" && pw.length >= 6 && pw.length <= 72;
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const origin = request.headers.get("Origin");
  if (method === "POST" && origin && origin !== url.origin) return json({ error: "bad origin" }, 403);
  if (method === "POST" && (path === "/api/login" || path === "/api/register")) {
    const wait = authBudget.take(path === "/api/login" ? "login" : "register",
      request.headers.get("CF-Connecting-IP") || "local", Date.now());
    if (wait) return json({ error: "尝试过于频繁，请稍后再试" }, 429, { "Retry-After": String(wait) });
  }
  const stub = world(env);

  if (path === "/api/health" && method === "GET") return json({ ok: true, version: VERSION });

  if (path === "/api/register" && method === "POST") {
    const body = await readJson(request);
    if (!body) return json({ error: "请求格式错误" }, 400);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = body.password;
    if (!USERNAME_RE.test(username)) return json({ error: "用户名需为 2-16 位中文、字母、数字或下划线" }, 400);
    if (!validPassword(password)) return json({ error: "密码长度需为 6-72 位" }, 400);
    try {
      const existing = await stub.getAuth(username);
      if (existing) return json({ error: "用户名已被注册" }, 409);
      const { salt, hash } = await hashPassword(password);
      const ok = await stub.createUser(username, salt, hash);
      if (!ok) return json({ error: "用户名已被注册" }, 409);
      const cookie = await issueSession(username, hash, request, env);
      if (!cookie) return json({ error: "会话未建立，请重新登录" }, 401);
      return json({ ok: true, username }, 200, { "Set-Cookie": cookie });
    } catch (e) {
      console.error("register error", e);
      return json({ error: "注册失败，请稍后再试" }, 500);
    }
  }

  if (path === "/api/login" && method === "POST") {
    const body = await readJson(request);
    if (!body) return json({ error: "请求格式错误" }, 400);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password || username.length > 32 || password.length > 72) return json({ error: "用户名或密码错误" }, 401);
    try {
      const auth = await stub.getAuth(username);
      if (!auth) {
        // 让不存在的账号也做一次哈希，降低枚举时序差异
        await hashPassword(password, "00000000000000000000000000000000");
        return json({ error: "用户名或密码错误" }, 401);
      }
      const { hash } = await hashPassword(password, auth.salt);
      if (!safeEqual(hash, auth.hash)) return json({ error: "用户名或密码错误" }, 401);
      const cookie = await issueSession(username, hash, request, env);
      if (!cookie) return json({ error: "会话未建立，请重新登录" }, 401);
      return json({ ok: true, username }, 200, { "Set-Cookie": cookie });
    } catch (e) {
      console.error("login error", e);
      return json({ error: "登录失败，请稍后再试" }, 500);
    }
  }

  if (path === "/api/me" && method === "GET") {
    const user = await currentUser(request, env);
    if (!user) return json({ error: "未登录" }, 401);
    return json({ ok: true, username: user.username });
  }

  if (path === "/api/logout" && method === "POST") {
    const token = getCookie(request, SESSION_COOKIE);
    if (token && /^[a-f0-9]{64}$/.test(token)) await stub.deleteSession(await sha256Hex(token));
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", request, 0) });
  }

  if (path === "/api/admin/reset-password" && method === "POST") {
    const configured = env.ADMIN_TOKEN || "";
    if (!configured) return json({ error: "服务器未配置 ADMIN_TOKEN，无法重置密码" }, 503);
    const authz = request.headers.get("Authorization") || "";
    const supplied = authz.startsWith("Bearer ") ? authz.slice(7) : "";
    const a = await sha256Hex(configured);
    const b = await sha256Hex(supplied);
    if (!supplied || !safeEqual(a, b)) return json({ error: "管理员令牌错误" }, 403);
    const body = await readJson(request);
    if (!body) return json({ error: "请求格式错误" }, 400);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = body.newPassword;
    if (!username) return json({ error: "缺少用户名" }, 400);
    if (!validPassword(password)) return json({ error: "新密码长度需为 6-72 位" }, 400);
    try {
      const { salt, hash } = await hashPassword(password);
      const ok = await stub.resetPassword(username, salt, hash);
      if (!ok) return json({ error: "用户不存在" }, 404);
      return json({ ok: true });
    } catch (e) {
      console.error("reset error", e);
      return json({ error: "重置失败" }, 500);
    }
  }

  return json({ error: "not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(request, env, url);
      if (url.pathname === "/ws") {
        const origin = request.headers.get("Origin");
        if (origin) {
          if (origin !== url.origin) return json({ error: "bad origin" }, 403);
        }
        const token = getCookie(request, SESSION_COOKIE);
        if (!token || !/^[a-f0-9]{64}$/.test(token)) return json({ error: "未登录" }, 401);
        const headers = new Headers(request.headers);
        // Never trust an identity from inbound headers. Validate the session in
        // the same DO turn that accepts the socket, not in a preceding RPC.
        headers.delete("x-user");
        headers.set("x-session-hash", await sha256Hex(token));
        return world(env).fetch(new Request(request, { headers }));
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      console.error("worker fetch error", e);
      return json({ error: "服务器内部错误" }, 500);
    }
  },
};

// No static imports from Phaser, the game UI, or its stylesheet.
// The version is compiled in rather than issuing another dynamic Worker request.
import { version } from "../../package.json";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fields = $<HTMLFieldSetElement>("authFields"), form = $<HTMLFormElement>("authForm");
const user = $<HTMLInputElement>("authUser"), pass = $<HTMLInputElement>("authPass");
const message = $("bootStatus"), error = $("authError"), retry = $<HTMLButtonElement>("bootRetry");
const stage = $("bootStage"), help = $<HTMLDetailsElement>("connectionHelp");
const API_TIMEOUT = 12_000, GAME_TIMEOUT = 20_000;
let mode: "login" | "register" = "login";
type Phase = "account" | "submitting" | "uncertain" | "loading" | "playing";
let phase: Phase = "account";
let revision = 0, bootTimer = 0;
let retryAction: (() => void) | null = null;
let checkAbort: AbortController | null = null;

function action(label = "", handler: (() => void) | null = null) {
  retryAction = handler;
  retry.textContent = label;
  retry.hidden = !handler;
  retry.disabled = false;
}
function switchMode(next: typeof mode) {
  mode = next;
  $("tabLogin").classList.toggle("active", next === "login");
  $("tabRegister").classList.toggle("active", next === "register");
  $("authSubmit").textContent = next === "login" ? "进入世界" : "创建账号";
  pass.autocomplete = next === "login" ? "current-password" : "new-password";
  error.textContent = "";
}
function account(note = "") {
  phase = "account";
  stage.textContent = "账号登录";
  fields.hidden = fields.disabled = false;
  error.textContent = "";
  message.textContent = note;
  action();
}
function recovery(note: string) {
  message.textContent = note;
  // A failed dynamic import (or CSS preload) may be cached for this document.
  // A fresh GET reliably retries the current assets using the same HttpOnly session.
  action("重新加载游戏", () => location.reload());
}
function watchStage(label: string, text: string, slow: string) {
  clearTimeout(bootTimer);
  stage.textContent = label;
  message.textContent = text;
  action();
  bootTimer = window.setTimeout(() => { if (phase === "loading") recovery(slow); }, GAME_TIMEOUT);
}
async function launch(name: string) {
  const attempt = ++revision;
  phase = "loading";
  fields.disabled = fields.hidden = true;
  pass.value = "";
  error.textContent = "";
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
  watchStage("下载游戏资源", `${name} 已登录，正在下载游戏资源…`, "游戏资源加载时间较长。可以继续等待，也可重新加载，无需再次注册。");
  let loaded = false;
  try {
    const { startGame } = await import("./main");
    if (attempt !== revision) return;
    loaded = true;
    type Step = "socket" | "snapshot" | "scene";
    let lastStep: Step | undefined;
    function progress(step: Step) {
      if (attempt !== revision || phase !== "loading" || step === lastStep) return;
      lastStep = step;
      if (step === "socket") watchStage("建立实时连接", "资源已就绪，正在连接世界…", "连接世界较慢。可以继续等待，或打开连接帮助。");
      if (step === "snapshot") watchStage("等待角色数据", "已连接，正在同步角色…", "尚未收到角色数据。可以继续等待或重新加载。");
      if (step === "scene")
        watchStage("准备画面", "角色已同步，正在准备画面…", "画面准备较慢。可以继续等待或重新加载。");
    }
    progress("socket");
    startGame(name, {
      progress,
      ready() {
        clearTimeout(bootTimer);
        phase = "playing";
        help.open = false;
        message.textContent = "";
        action();
      },
      connectionFailed(reconnect) {
        lastStep = undefined;
        clearTimeout(bootTimer);
        stage.textContent = "实时连接已断开";
        message.textContent = "与世界的连接中断了。可直接重连，游戏资源已保留。";
        action("重新连接世界", async () => {
          if (attempt !== revision || phase !== "loading") return;
          stage.textContent = "检查登录状态";
          message.textContent = "正在确认当前账号…";
          try {
            const { res, data } = await request("/api/me", new AbortController());
            if (attempt !== revision || phase !== "loading") return;
            if (res.status === 401 || (res.ok && data.username !== name)) {
              recovery("登录已过期或账号已切换。请重新加载并确认账号。");
              return;
            }
            if (!res.ok || !data.ok) throw Error();
            reconnect();
          } catch {
            clearTimeout(bootTimer);
            recovery("无法恢复连接，请检查网络后重新加载。");
          }
        });
      },
      signedOut(reason, retryLogout) {
        ++revision;
        clearTimeout(bootTimer);
        switchMode("login");
        account(reason);
        if (retryLogout) action("重试退出", retryLogout);
      },
    });
  } catch {
    if (attempt !== revision) return;
    clearTimeout(bootTimer);
    stage.textContent = loaded ? "启动游戏失败" : "游戏资源加载失败";
    recovery(loaded ? "游戏未能启动，请重新加载。" : "游戏资源未能加载，请检查网络后重试。无需重新注册。");
  }
}

async function request(path: string, controller: AbortController, init?: RequestInit) {
  const timer = window.setTimeout(() => controller.abort(), API_TIMEOUT);
  try {
    const res = await fetch(path, { ...init, signal: controller.signal });
    const data = await res.json();
    return { res, data };
  } finally { clearTimeout(timer); }
}
async function checkSession(afterSubmission = false) {
  const attempt = ++revision;
  checkAbort?.abort();
  const ctl = checkAbort = new AbortController();
  stage.textContent = "检查登录状态";
  action();
  if (afterSubmission) message.textContent = "正在核对刚才的登录状态…";
  try {
    const { res, data } = await request("/api/me", ctl);
    if (attempt !== revision) return;
    if (res.ok && data.ok && typeof data.username === "string" && data.username) {
      void launch(data.username);
    } else if (res.status === 401) {
      if (afterSubmission) {
        switchMode("login");
        account("没有找到有效登录。如刚才提交过注册，请先用同一账号和密码登录，不要重复注册。");
      } else account();
    } else throw Error("session unavailable");
  } catch {
    if (attempt !== revision) return;
    stage.textContent = "登录状态检查失败";
    message.textContent = afterSubmission
      ? "暂时无法核实刚才的请求。恢复网络后可检查登录状态。"
      : "暂时无法检查已有登录。可重试检查，或使用账号登录。";
    action("检查登录状态", () => { void checkSession(afterSubmission); });
  } finally {
    if (checkAbort === ctl) checkAbort = null;
  }
}
async function submit(ev: SubmitEvent) {
  ev.preventDefault();
  if (phase !== "account") return;
  const name = user.value.trim();
  if (!/^[A-Za-z0-9_\u4e00-\u9fff]{2,16}$/.test(name)) { error.textContent = "用户名需为 2-16 位中文、字母、数字或下划线"; return; }
  if (pass.value.length < 6) { error.textContent = "密码至少 6 位"; return; }
  ++revision; // a slow initial /me cannot override a deliberate sign-in
  checkAbort?.abort();
  phase = "submitting";
  stage.textContent = mode === "login" ? "登录请求" : "注册请求";
  fields.disabled = true;
  error.textContent = "";
  message.textContent = mode === "login" ? "正在登录…" : "正在创建账号…";
  action();
  try {
    const { res, data } = await request("/api/" + mode, new AbortController(), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: name, password: pass.value }),
    });
    if (res.ok && data.ok && typeof data.username === "string" && data.username) {
      void launch(data.username);
    } else if (res.status >= 400 && res.status < 500) {
      account();
      error.textContent = typeof data.error === "string" ? data.error : "请求失败，请检查账号信息";
    } else throw Error("result unknown");
  } catch {
    // A timeout/5xx does NOT mean the server rolled back a registration.
    phase = "uncertain";
    stage.textContent = "等待核实登录状态";
    message.textContent = "暂时无法确认请求是否成功。请检查登录状态，不要重复提交。";
    action("检查登录状态", () => { void checkSession(true); });
  }
}

$("tabLogin").addEventListener("click", () => switchMode("login"));
$("tabRegister").addEventListener("click", () => switchMode("register"));
form.addEventListener("submit", submit);
retry.addEventListener("click", () => {
  const fn = retryAction;
  if (!fn) return;
  retry.disabled = true; retryAction = null;
  fn();
});
$("version").textContent = version;
document.documentElement.dataset.entryReady = "true";
$("entryFallback").hidden = true;
account();
void checkSession();

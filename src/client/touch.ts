// Keep the desktop HUD on fine-pointer devices, even in a narrow window.
export const touchLayout = matchMedia("(pointer: coarse)");

type Action = "attack" | "cast" | "dash" | "interact";
interface TouchHooks {
  enabled(): boolean;
  move(x: number, y: number, aim: number): void;
  stop(): void;
  action(kind: Action): void;
}

// Direction and aim use the same eight sectors as server movement. Only changes
// reach the existing input loop; tracking the thumb itself adds no WS traffic.
export function bindThumbs(hooks: TouchHooks): () => void {
  const stick = document.getElementById("thumbStick")!;
  const cap = document.getElementById("thumbCap")!;
  let owner: number | null = null;
  let moving = false;
  function neutral() {
    if (moving) hooks.stop();
    moving = false;
  }
  function reset() {
    const old = owner;
    owner = null;
    if (old !== null && stick.hasPointerCapture(old)) stick.releasePointerCapture(old);
    cap.style.transform = "";
    stick.classList.remove("held");
    neutral();
  }
  function sample(e: PointerEvent) {
    const r = stick.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const length = Math.hypot(dx, dy);
    const scale = Math.min(1, (r.width - cap.offsetWidth) / 2 / (length || 1));
    cap.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    if (length < r.width * 0.12) { neutral(); return; }
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
    hooks.move(Math.round(Math.cos(angle)), Math.round(Math.sin(angle)), angle);
    moving = true;
  }
  stick.addEventListener("pointerdown", e => {
    if (!touchLayout.matches || !hooks.enabled() || owner !== null || e.button !== 0) return;
    e.preventDefault();
    owner = e.pointerId;
    stick.setPointerCapture(owner);
    stick.classList.add("held");
    sample(e);
  });
  stick.addEventListener("pointermove", e => { if (e.pointerId === owner) sample(e); });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    stick.addEventListener(name, e => { if (e.pointerId === owner) reset(); });
  }
  document.querySelectorAll<HTMLButtonElement>("#thumbActions button").forEach(btn => {
    const fire = () => { if (touchLayout.matches && hooks.enabled()) hooks.action(btn.dataset.action as Action); };
    btn.addEventListener("pointerdown", e => { if (e.button === 0) { e.preventDefault(); fire(); } });
    // Screen readers / keyboard activation create a click without a pointer.
    btn.addEventListener("click", e => { if (e.detail === 0) fire(); });
  });
  document.getElementById("combatTouch")!.addEventListener("contextmenu", e => e.preventDefault());
  window.addEventListener("blur", reset);
  window.addEventListener("pagehide", reset);
  document.addEventListener("visibilitychange", () => { if (document.hidden) reset(); });
  window.addEventListener("resize", reset);
  touchLayout.addEventListener("change", reset);
  return reset;
}

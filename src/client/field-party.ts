import { MAP_H, MAP_W } from "../shared/map";

type MarkKind = "gather" | "danger";
type Mark = { from: string; kind: MarkKind; tx: number; ty: number; until: number };
const label = { gather: "集合", danger: "危险" };
const node = (id: string) => document.getElementById(id)!;
const button = (id: string) => node(id) as HTMLButtonElement;
const input = () => node("chatInput") as HTMLInputElement;

// Keep ephemeral marks in the current party only. No local storage, polling or map position stream.
export function createFieldParty(
  send: (msg: object) => boolean,
  notify: (s: string) => void,
  redraw: () => void,
) {
  let partyId = "", supported = false, members = new Set<string>();
  let channel: "world" | "party" = "world", destination = "";
  let pick: MarkKind | null = null, clockOffset = 0, cooldown = 0, folded = false, expiryTimer = 0;
  const marks = new Map<string, Mark>();

  function controls() {
    node("partyMapTools").hidden = !supported;
    node("markPick").hidden = !pick;
    node("minimap").classList.toggle("mark-picking", !!pick);
    for (const [id, on] of [["markGather", pick === "gather"], ["markDanger", pick === "danger"], ["channelWorld", channel === "world"], ["channelParty", channel === "party" && destination === partyId && !!partyId]] as const)
      button(id).setAttribute("aria-pressed", String(on));
    button("channelParty").disabled = !partyId;
    input().placeholder = channel === "world" ? "世界消息，/w 玩家名 内容 可私聊" :
      destination === partyId && !!partyId ? "队伍消息，仅当前队友可见" : "已离开原队伍，请重新选择发送频道";
    input().maxLength = channel === "party" ? 117 : 120;
  }
  function cancelPick() { if (pick) { pick = null; controls(); } }
  function select(ch: "world" | "party") {
    if (ch === "party" && !partyId) return;
    channel = ch; destination = ch === "party" ? partyId : ""; controls();
  }
  function place(tile?: { tx: number; ty: number }) {
    if (!pick || !supported) return;
    if (performance.now() < cooldown) { notify("标点太快，请稍候"); return; }
    if (!send({ t: "party", action: "mark", kind: pick, partyId, ...tile })) { notify("尚未连接世界"); return; }
    cooldown = performance.now() + 3000; cancelPick();
  }
  function scheduleExpiry() {
    window.clearTimeout(expiryTimer);
    if (!marks.size) return;
    const next = Math.min(...[...marks.values()].map(m => m.until));
    expiryTimer = window.setTimeout(() => {
      for (const [name, mark] of marks) if (mark.until <= performance.now()) marks.delete(name);
      redraw(); scheduleExpiry();
    }, Math.max(1, Math.ceil(next - performance.now())));
  }
  function bind() {
    button("channelWorld").onclick = () => select("world");
    button("channelParty").onclick = () => select("party");
    for (const [id, kind] of [["markGather", "gather"], ["markDanger", "danger"]] as const)
      button(id).onclick = () => {
        pick = pick === kind ? null : kind; controls();
        if (pick && matchMedia("(pointer: coarse)").matches) {
          requestAnimationFrame(() => { if (pick) node("minimapCanvas").scrollIntoView({ block:"nearest", inline:"nearest" }); });
        }
      };
    button("markSelf").onclick = () => place();
    button("markCancel").onclick = cancelPick;
    const cv = node("minimapCanvas");
    cv.addEventListener("click", e => {
      if (!pick) return;
      const r = cv.getBoundingClientRect();
      const tx = Math.floor((e.clientX-r.left) * MAP_W / r.width), ty = Math.floor((e.clientY-r.top) * MAP_H / r.height);
      if (tx >= 0 && tx < MAP_W && ty >= 0 && ty < MAP_H) place({ tx, ty });
    });
    button("guideFold").onclick = () => {
      folded = !folded; node("guideLine").hidden = folded;
      button("guideFold").setAttribute("aria-expanded", String(!folded));
    };
    controls();
  }
  function setParty(party: { id?: string; markers?: boolean; members?: { name: string }[] } | null) {
    const id = party?.id || "";
    if (partyId !== id) { marks.clear(); pick = null; }
    partyId = id; supported = !!id && !!party?.markers;
    members = new Set((party?.members || []).map(m => m.name));
    for (const sender of marks.keys()) if (!members.has(sender)) marks.delete(sender);
    scheduleExpiry(); controls(); redraw();
  }
  function chatPacket(text: string) {
    // Commands explicitly typed by the player retain their original meaning.
    if (channel === "world" || /^\/w\s/.test(text)) return { t: "chat", text };
    if (!partyId || partyId !== destination) { notify("队伍已变化，未发送；请重新选择频道"); return null; }
    return { t: "chat", text: "/p " + text.replace(/^\/p\s+/, ""), partyId };
  }
  function receive(msg: Mark & { partyId: string; expiresAt: number }) {
    if (msg.partyId !== partyId || !members.has(msg.from) || !(msg.kind === "gather" || msg.kind === "danger")) return;
    const ms = Math.min(12000, msg.expiresAt - (Date.now() + clockOffset));
    if (!Number.isFinite(ms) || ms <= 0) return;
    marks.set(msg.from, { ...msg, until: performance.now() + ms });
    notify(`${msg.from} 标记了${label[msg.kind]}点 · 见地图`); redraw(); scheduleExpiry();
  }
  function draw(ctx: CanvasRenderingContext2D, scale: number) {
    for (const m of marks.values()) {
      if (m.until <= performance.now()) continue;
      const x = (m.tx + .5) * scale, y = (m.ty + .5) * scale;
      ctx.save(); ctx.beginPath();
      if (m.kind === "danger") { ctx.moveTo(x,y-7); ctx.lineTo(x+7,y+5); ctx.lineTo(x-7,y+5); }
      else { ctx.moveTo(x,y-7); ctx.lineTo(x+7,y); ctx.lineTo(x,y+7); ctx.lineTo(x-7,y); }
      ctx.closePath(); ctx.lineWidth=3; ctx.strokeStyle="#10222e"; ctx.stroke();
      ctx.lineWidth=1.7; ctx.strokeStyle=m.kind === "danger" ? "#ff725e" : "#82f4bf"; ctx.stroke(); ctx.restore();
    }
  }
  return { bind, setParty, cancelPick, chatPacket, receive, draw,
    member: (name: string) => members.has(name), syncClock: (time: number) => { if (Number.isFinite(time)) clockOffset = time-Date.now(); },
    reset: () => { channel="world"; destination=""; cooldown=0; folded=false; node("guideLine").hidden=false;
      button("guideFold").setAttribute("aria-expanded","true"); setParty(null); },
    guide: (n: number, message: string) => {
      const box=node("fieldGuide"); if (box.hidden !== !n) box.hidden=!n;
      if (n) { const head=n>0?`新手 ${n}/3`:"下一步"; if (button("guideFold").textContent !== head) button("guideFold").textContent=head;
        if (node("guideLine").textContent !== message) node("guideLine").textContent=message; }
    }
  };
}

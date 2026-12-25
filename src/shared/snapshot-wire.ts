// Snapshot protocol 1. The simulation and rendering both keep their existing
// full "s" shape; only the WebSocket boundary knows about deltas.
type Id = string | number;
type Row = Record<string, any>;
type State = Row & { t: string; now: number };
const tables = { players: "name", enemies: "id", projectiles: "id", warnings: "id" } as const;
type Table = keyof typeof tables;
const names = Object.keys(tables) as Table[];
const isId = (v: unknown): v is Id => typeof v === "string" || Number.isSafeInteger(v);
const isSeq = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0;
const record = (v: any): v is Row => v !== null && typeof v === "object" && !Array.isArray(v);
type Changes = { add?: Row[]; set?: [Id, Row, string[]?][]; drop?: Id[]; order?: Id[] };
type Delta = { t: "sd"; v: 1; g: string; seq: number; base: number; now: number;
  rows?: Partial<Record<Table, Changes | null>>; meta?: Row; unset?: string[] };
const envelope = new Set(["t","now","v","g","seq","base"]);
const metaKey = (k: string) => !envelope.has(k) && !Object.hasOwn(tables,k);
function tableDiff(old: Row[], next: Row[], key: string): Changes | undefined {
  const was = new Map(old.map(r => [r[key],r])), ids = new Set<Id>(), added: Id[] = [];
  const d: Changes = {};
  for (const row of next) {
    const id = row[key]; ids.add(id);
    const before = was.get(id);
    if (!before) { (d.add ??= []).push(row); added.push(id); continue; }
    let fields: Row | undefined, unset: string[] | undefined;
    for (const k of Object.keys(row)) {
      if (row[k] !== undefined && row[k] !== before[k]) (fields ??= {})[k] = row[k];
    }
    // Missing is not null: expired movement q/mt must actually disappear.
    for (const k of Object.keys(before))
      if (before[k] !== undefined && row[k] === undefined) (unset ??= []).push(k);
    if (fields || unset) (d.set ??= []).push(unset ? [id, fields || {}, unset] : [id, fields!]);
  }
  const retained: Id[] = [];
  for (const id of was.keys()) { if (ids.has(id)) retained.push(id); else (d.drop ??= []).push(id); }
  const natural = retained.concat(added);
  if (next.some((r,i) => r[key] !== natural[i])) d.order = next.map(r => r[key]);
  return Object.keys(d).length ? d : undefined;
}
export function deltaBetween(old: State, next: State, g: string, base: number, seq: number): Delta {
  const d: Delta = { t:"sd", v:1, g, base, seq, now:next.now };
  for (const name of names) {
    const a = old[name], b = next[name];
    if (!b && !a) continue;
    if (!b) { (d.rows ??= {})[name] = null; continue; } // warnings ended
    const diff = tableDiff(a || [], b, tables[name]);
    if (diff || !a) (d.rows ??= {})[name] = diff || {};
  }
  for (const k of Object.keys(next)) {
    if (metaKey(k) && next[k] !== undefined && JSON.stringify(next[k]) !== JSON.stringify(old[k]))
      (d.meta ??= {})[k] = next[k];
  }
  for (const k of Object.keys(old))
    if (metaKey(k) && old[k] !== undefined && next[k] === undefined) (d.unset ??= []).push(k);
  return d;
}
const invalid = (): never => { throw new Error("invalid snapshot baseline"); };
function seal(value: any): any {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) seal(v);
    Object.freeze(value);
  }
  return value;
}
function patchTable(old: Row[], d: Changes, key: string): Row[] {
  const rows = new Map(old.map(r => [r[key],r]));
  for (const id of d.drop ?? []) if (!rows.delete(id)) invalid();
  for (const r of d.add ?? []) {
    if (!record(r) || !isId(r[key]) || rows.has(r[key])) invalid();
    rows.set(r[key], seal(r));
  }
  for (const [id, fields, unset] of d.set ?? []) {
    if (!rows.has(id) || !record(fields) || Object.hasOwn(fields, key) || unset?.includes(key)) invalid();
    const row = { ...rows.get(id), ...fields };
    for (const k of unset ?? []) delete row[k];
    rows.set(id, seal(row));
  }
  if (!d.order) return Object.freeze([...rows.values()]) as Row[];
  if (d.order.length !== rows.size || new Set(d.order).size !== rows.size) invalid();
  return Object.freeze(d.order.map(id => rows.get(id) ?? invalid())) as Row[];
}
export const NEED_FULL = Symbol("request a full snapshot once");
/** One receiver per socket, never based on interpolation, predicted feet, or FX. */
export class SnapshotReceiver {
  private state?: State;
  private g = "";
  private seq = 0;
  private pending = false;
  read(m: any): State | typeof NEED_FULL | undefined {
    try {
      if (m.t === "s") {
        if (m.v === undefined) { // old server or safe fallback after a gap
          this.state = undefined; this.g = ""; this.seq = 0; this.pending = false;
          return m;
        }
        if (m.v !== 1 || !isSeq(m.seq) || typeof m.g !== "string" || !Number.isFinite(m.now)) return invalid();
        if (m.g === this.g && m.seq <= this.seq) return;
        const {v, g, seq, ...s} = m;
        for (const name of names) {
          if (name === "warnings" && s[name] === undefined) continue;
          const rows = s[name];
          if (!Array.isArray(rows) || rows.some(r => !record(r) || !isId(r[tables[name]])) ||
              new Set(rows.map(r=>r[tables[name]])).size !== rows.length) return invalid();
        }
        this.state = seal(s); this.g = g; this.seq = seq; this.pending = false;
        return this.state;
      }
      if (m.t !== "sd" || this.pending) return;
      if (m.g === this.g && isSeq(m.seq) && m.seq <= this.seq) return; // duplicate/stale
      if (m.v !== 1 || !this.state || m.g !== this.g || !isSeq(m.seq) || m.base !== this.seq || !Number.isFinite(m.now)) return invalid();
      const s = { ...this.state, now:m.now };
      for (const k of m.unset ?? []) { if (!metaKey(k)) invalid(); delete s[k]; }
      for (const [k,v] of Object.entries(m.meta ?? {})) { if (!metaKey(k)) invalid(); s[k] = seal(v); }
      for (const [k,d] of Object.entries(m.rows ?? {})) {
        if (!Object.hasOwn(tables,k)) invalid();
        if (d === null && k === "warnings") delete s[k];
        else {
          if (!record(d)) return invalid();
          s[k] = patchTable(s[k] || [], d, tables[k]);
        }
      }
      this.state = Object.freeze(s); this.seq = m.seq;
      return this.state;
    } catch {
      if (this.pending) return;
      this.pending = true;
      return NEED_FULL;
    }
  }
}

// Server-side lag compensation for instant hit checks. Rewards and HP still
// come only from the authoritative world; history just answers where a target
// stood when the attacker's input was sent.
export const LAG_HISTORY_MS = 500;
export const LAG_REWIND_MAX_MS = 300;

export function clampLag(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(LAG_REWIND_MAX_MS, n);
}

type Point = { at: number; x: number; y: number };
export type XY = { x: number; y: number };

export class PositionHistory {
  private tracks = new Map<string, Point[]>();

  record(id: string, at: number, x: number, y: number) {
    if (!Number.isFinite(at) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    let track = this.tracks.get(id);
    if (!track) { track = []; this.tracks.set(id, track); }
    const last = track.at(-1);
    if (last) {
      if (at <= last.at) {
        if (at === last.at) { last.x = x; last.y = y; }
        return;
      }
      // Teleports / respawns are discontinuities, not a path to interpolate.
      if (at - last.at < 200 && Math.hypot(x - last.x, y - last.y) > 120) track.length = 0;
    }
    track.push({ at, x, y });
    const cutoff = at - LAG_HISTORY_MS;
    while (track.length > 2 && track[0].at < cutoff) track.shift();
  }

  at(id: string, when: number): XY | undefined {
    const track = this.tracks.get(id);
    if (!track?.length) return undefined;
    if (when <= track[0].at) return { x: track[0].x, y: track[0].y };
    const last = track[track.length - 1];
    if (when >= last.at) return { x: last.x, y: last.y };
    for (let i = track.length - 1; i > 0; i--) {
      const a = track[i - 1], b = track[i];
      if (a.at <= when && when <= b.at) {
        const f = (when - a.at) / (b.at - a.at);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
    }
    return { x: last.x, y: last.y };
  }

  prune(now: number) {
    const cutoff = now - LAG_HISTORY_MS;
    for (const [id, track] of this.tracks) {
      while (track.length > 2 && track[0].at < cutoff) track.shift();
      // Dead/despawned actors stop recording; drop their stale tracks.
      if (!track.length || track[track.length - 1].at < cutoff) this.tracks.delete(id);
    }
  }

  clear() { this.tracks.clear(); }
}

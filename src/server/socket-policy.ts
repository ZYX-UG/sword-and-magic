const limits = {
  input: [36, 32], combat: [24, 16], chat: [5, 1], list: [3, 0.5],
  economy: [12, 4], social: [10, 3], interact: [8, 3],
} as const; // burst capacity, refill per second; per avatar and class
type Lane = keyof typeof limits;
export function lane(t: string, a: unknown): Lane | undefined {
  switch (t) {
    case "input": return "input";
    case "attack": case "cast": case "dash": return "combat";
    case "chat": return "chat";
    case "market": return a === "list" ? "list" : ["buy","sell","cancel"].includes(a as string) ? "economy" : undefined;
    case "social": return a === "list" ? "list" : undefined;
    case "equip": case "enhance": case "bounty": return "economy";
    case "trade": case "party": case "duel": return "social";
    case "interact": case "travel": return "interact";
  }
}
export class MessageBudget {
  private buckets = new Map<Lane, { at: number; tokens: number; warned: number }>();
  take(lane: Lane, now: number): "ok" | "warn" | "drop" {
    const [cap, refill] = limits[lane];
    const b = this.buckets.get(lane) ?? { at: now, tokens: cap, warned: -Infinity };
    b.tokens = Math.min(cap, b.tokens + Math.max(0, now - b.at) * refill / 1000);
    b.at = now; this.buckets.set(lane, b);
    if (b.tokens >= 1) { b.tokens--; return "ok"; }
    if (lane !== "input" && lane !== "combat" && now - b.warned >= 3000) { b.warned = now; return "warn"; }
    return "drop";
  }
}

// A local, bounded admission guard, not an account lockout or a global DDoS
// service. No IPs are logged or persisted. Separate login/registration budgets
// leave room for a five-person group behind one household connection.
export class AuthBudget {
  private seen = new Map<string, { at: number; tokens: number }>();
  take(kind: "login" | "register", source: string, now: number) {
    const key = kind + ":" + source, cap = kind === "login" ? 15 : 8, period = kind === "login" ? 5_000 : 20_000;
    const b = this.seen.get(key) ?? { at: now, tokens: cap };
    b.tokens = Math.min(cap, b.tokens + Math.max(0, now - b.at) / period);
    b.at = now; this.seen.delete(key);
    if (this.seen.size >= 2048) this.seen.delete(this.seen.keys().next().value!);
    this.seen.set(key, b);
    if (b.tokens < 1) return Math.max(1, Math.ceil((1 - b.tokens) * period / 1000));
    b.tokens--; return 0;
  }
}

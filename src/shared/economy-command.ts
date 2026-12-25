// Only intentional, persistent UI actions get a sequence. Distinct clicks are
// never deduplicated by payload, target, timing, or a client's wall clock.
export type EconomyOp = { stream: string; seq: number };
export function sequenced(t: string, action?: string): boolean {
  return t === "enhance" || t === "equip" || t === "bounty" && action === "claim" ||
    t === "market" && (action === "sell" || action === "buy" || action === "cancel");
}

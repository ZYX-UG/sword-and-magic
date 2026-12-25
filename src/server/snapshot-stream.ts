import { deltaBetween } from "../shared/snapshot-wire";
type State = { t: string; now: number; [key: string]: any };
type Peer = { ws: WebSocket; delta: boolean };

/** One shared diff for the world, not one world copy/diff per player. All
 * cursor state is ephemeral; on wake an unknown cursor must receive a keyframe. */
export class SnapshotStream {
  private gen = "";
  private seq = 0;
  private previous?: { s: State; seq: number };
  private cursors = new WeakMap<WebSocket, number>();
  private nextSeq() {
    if (this.seq >= Number.MAX_SAFE_INTEGER) {
      // Generations identify a live stream instance, not durable counters.
      this.seq = 0; this.gen = ""; this.previous = undefined;
      this.cursors = new WeakMap();
    }
    return ++this.seq;
  }
  private full(s: State, seq: number) {
    return JSON.stringify({ ...s, v:1, g:this.gen ||= crypto.randomUUID(), seq });
  }
  initial(ws: WebSocket, s: State, delta: boolean) {
    // A join snapshot can be newer than the last public changed frame.
    // The next changed broadcast aligns it without assuming identical state.
    const seq = this.nextSeq();
    try {
      ws.send(delta ? this.full(s,seq) : JSON.stringify(s));
      if (delta) this.cursors.set(ws,seq);
    } catch { /* Socket closed during join. No cursor was advanced. */ }
  }
  recover(ws: WebSocket, s: () => State) {
    // Exactly one exceptional recovery for this socket; no ack/poll/retry loop.
    // Use plain full frames afterwards, and negotiate again on next connection.
    this.cursors.delete(ws); ws.send(JSON.stringify(s()));
  }
  changed(s: State, peers: Peer[], contentLength: number) {
    const seq = this.nextSeq(), prev = this.previous;
    let plain = "", full = "", delta = "", any = false;
    for (const {ws,delta:capable} of peers) {
      try {
        if (!capable) { ws.send(plain ||= JSON.stringify(s)); continue; }
        any = true;
        if (prev && this.cursors.get(ws) === prev.seq) {
          delta ||= JSON.stringify(deltaBetween(prev.s,s,this.gen,prev.seq,seq));
          // The existing dedup key excludes the full frame's clock/envelope,
          // so a smaller delta already wins; don't serialize 8 KB only to discard it.
          if (delta.length < contentLength) ws.send(delta);
          else { full ||= this.full(s,seq); ws.send(delta.length < full.length ? delta : full); }
        } else ws.send(full ||= this.full(s,seq));
        this.cursors.set(ws,seq);
      } catch { this.cursors.delete(ws); }
    }
    this.previous = any ? { s, seq } : undefined;
  }
}

// Clients transmit intent, never position/time. The server's independent clock is authoritative.
export const TICK_MS = 50;
export const WATCHDOG_MS = 30_000;
export const SAVE_MS = 10_000;
export const MOVE_RENEW_MS = 1_000;
export const MOVE_LEASE_MS = 2_500;
export const LOOK_MS = 500;
export const STILL_MS = 10_000;
export interface MoveKeys { up: boolean; down: boolean; left: boolean; right: boolean }
export function neutral(): MoveKeys { return { up: false, down: false, left: false, right: false }; }
export function mask(k: MoveKeys) { return +k.up | +k.down << 1 | +k.left << 2 | +k.right << 3; }

export class InputCadence {
  private keys = -1;
  private aim = 0;
  private at = -Infinity;
  reset() { this.keys = -1; }
  take(k: MoveKeys, aim: number, now: number) {
    const bits = mask(k), age = now - this.at;
    const turned = Math.abs(Math.atan2(Math.sin(aim - this.aim), Math.cos(aim - this.aim))) >= 0.07;
    if (bits === this.keys && !(bits && age >= MOVE_RENEW_MS) && !(turned && age >= LOOK_MS)) return false;
    this.keys = bits; this.aim = aim; this.at = now;
    return true;
  }
}

// Real input still goes through InputCadence. This is only the presentation budget
// while authoritative snapshots stop. An idle, parked world grants one new start.
import { MOVE_LEASE_MS } from "../shared/cadence";
import { walkTo } from "./walk-preview";
type XY = {x:number;y:number};
export class MotionLease {
  private until = -Infinity;
  private wakeCredit = true;
  private fresh = false;
  private recovery = false;
  private blocked = 0;
  reset(rejoining:boolean) {
    this.until = -Infinity; this.wakeCredit = !rejoining; this.fresh = !rejoining;
    this.recovery = rejoining; this.blocked = 0;
  }
  input(now:number) {
    if(this.wakeCredit && this.fresh) { this.until = now + MOVE_LEASE_MS; this.wakeCredit = false; }
  }
  observe(now:number,idle:boolean,confirmedMotion=true) {
    if(this.fresh && !this.wakeCredit && now>this.until) this.recovery=true;
    // Other actors keep broadcasting even if this player's uplink died. Do not
    // renew a held direction from someone else's movement or from a stale neutral ack.
    if(idle || confirmedMotion || !this.fresh || this.wakeCredit) {
      this.until=now+MOVE_LEASE_MS; this.wakeCredit=idle;
    }
    this.fresh=true;
  }
  canAdvance(now:number) { return this.fresh && (this.wakeCredit || now<=this.until); }
  correct(p:XY, tx:number, ty:number, speed:number, dt:number, stand:(x:number,y:number)=>boolean) {
    if(!this.recovery || !this.fresh) return false;
    const dx=tx-p.x, dy=ty-p.y, distance=Math.hypot(dx,dy);
    if(distance<1.5) {this.recovery=false;this.blocked=0;return false;}
    const secs=Math.min(.06,Math.max(0,dt));
    const step=Math.min(distance,Math.max(150,speed*2.4)*secs);
    const ox=p.x,oy=p.y;
    walkTo(p,ox+dx*step/distance,oy+dy*step/distance,stand);
    this.blocked=Math.hypot(p.x-ox,p.y-oy)<0.1 ? this.blocked+secs : 0;
    // Do not interpolate THROUGH a wall. If the paths diverged around it,
    // re-anchor once at a known legal authority point instead of sticking forever.
    if(this.blocked>.45 && stand(tx,ty)){p.x=tx;p.y=ty;this.blocked=0;this.recovery=false;}
    return true;
  }
}

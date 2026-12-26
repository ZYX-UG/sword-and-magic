// Original 24×24 ledger miniatures. Geometry is pixel-snapped; no network or font request.
import { ITEMS } from "../shared/items";

type Mark = [string, string];
const shapes: Record<string, Mark[]> = {
 iron_sword:[["a","M6 17l11-13h3v4L8 19z"],["h","M8 17l10-12h1L9 18z"],["g","M3 14l8 7 2-2-8-7z"],["b","M6 17l2 2-4 4-2-2z"]],
 great_sword:[["a","M6 16L16 3l5-1-1 7-10 10z"],["h","M8 15l9-10h2l-9 12z"],["g","M3 13l9 7 2-1-1-3-8-5z"],["b","M6 16l3 2-5 5-2-2z"]],
 starfall_blade:[["a","M5 17l4-9 5-1 4-5h4l-3 8-5 2-4 7z"],["h","M8 16l5-6 4-2 3-4-2 5-4 2-4 6z"],["g","M3 13l4 1 5 4 1 4-5-3-4-2z"],["b","M6 17l2 2-4 4H2v-2z"]],
 twin_daggers:[["a","M2 12l9-10v6l-5 6z M12 17l10-11v6l-6 7z"],["h","M4 11l5-6-2 6z M15 16l5-7-2 7z"],["g","M1 13l2-2 5 4-1 2z M11 17l2-2 5 5-1 2z"],["b","M3 14l2 2-3 4-2-2z M13 18l2 2-3 4-2-2z"]],
 storm_bow:[["a","M5 2l7 1 5 4 3 5v6l-4 4h-3l4-6-1-6-5-5z"],["g","M5 2l7 2 4 4-5-3-6-1z M4 18l13-12 1 1L5 20z"],["h","M16 4h5v5h-2V7h-3z"],["b","M4 4h1l8 17h-1z"]],
 blood_reaper:[["a","M4 7l5-5h6l5 3 2 5-7-3-4 1-3 4z"],["h","M6 7l4-4h5l3 2h-7z"],["b","M13 7l3 2-10 14H3z"],["g","M10 11l4-5 2 2-4 5z"]],
 ember_staff:[["b","M4 20l11-14 2 2L7 22H3z"],["g","M11 9l2-4 2 4 3-2 2 1-4 5z"],["a","M13 7l2-3 1-3 2 3 3-1-1 6-3 2z"],["h","M16 8l1-4 2 2-1 3z"]],
 frost_wand:[["b","M4 20l11-13 2 2L7 22H3z"],["a","M12 7l3-4 1 2 3-4 2 2-1 6-4 3z"],["h","M16 9l3-6-1 6z M10 5h2v2h-2z"],["g","M11 10l2-2 5 3-2 2z"]],
 comet_staff:[["b","M3 20l11-13 3 2L6 22H2z"],["g","M10 8l4-5 5-2 2 2-5 1-2 3 3 3 4-1-4 4-4-1z"],["a","M15 6l2-3 3 2-1 3h-3z"],["h","M17 4h2v2h-2z M20 9h2v2h-2z"]],
 cloth_robe:[["a","M8 3h3l1 2 1-2h3l5 5-2 5-3-2 2 10H6l2-10-3 2-2-5z"],["h","M8 4l3 3-1 8H8l1-8-3 3-1-1z"],["b","M12 6l3-2-1 9-2 7h-2z"],["g","M8 12h8v2H8z"]],
 shadow_cloak:[["a","M8 6l3-4h4l3 5-1 4 3 8-5 1-2 2-4-2-6 1 3-9z"],["b","M10 6l2-2 3 1 1 3-4 1z M13 11l-2 10 4-2 1-8z"],["h","M7 9l2-2 2 2-2 6-2 2z"],["g","M11 10h3v2h-3z"]],
 iron_armor:[["a","M6 5l4-2 2 2 2-2 4 2 4 4-2 4-3-2-1 8-4 3-5-3-1-8-3 2-2-4z"],["h","M3 8l4-3 2 1-3 3H3z M8 9l4 1 4-2-1 3-3 2-4-2z"],["b","M8 14l4 1 5-2-1 5-4 2-4-2z"],["g","M11 13h3v2h-3z"]],
 mana_robe:[["a","M8 3h3l1 2 2-2h3l4 6-3 3-2-3 3 13H5L8 9l-2 3-3-3z"],["b","M10 5l2 3 2-3-1 14h-3z"],["g","M8 3l5 7-2 1-5-7z M14 4l2-1-3 6-1-2z M6 20h12v2H6z"],["h","M15 13h2v2h-2z M8 16h1v2H8z"]],
 dragon_scale:[["a","M6 5l4-2 2 2 3-2 4 2 2 3-1 6-3-2v6l-5 4-5-4-1-6-3 2-1-5z"],["g","M6 5l2-2 1 3-2 3-3 1z M17 5l2-2 2 4-1 4-3-1z"],["b","M7 11l3 2 2-2 3 2 3-2-2 5-3 2-5-2z"],["h","M8 8l2 1 2-1v2l-2 1-2-1z M12 15l2 1 2-2v2l-2 2-2-1z"]],
 void_cloak:[["a","M7 6l4-4h5l2 5-1 4 5 10-6-2-3 3-4-3-6 2 3-11z"],["b","M10 6l2-2h3l1 3-3 2z M12 10l4-1-2 11-3-2z"],["h","M7 10l2-2 1 2-2 7-2 1z M17 14h2v2h-2z"],["g","M10 10l2-2 2 2-2 2z"]],
 starweave_robe:[["a","M7 4l4-2 1 3 2-3 4 2 4 6-3 3-3-3 3 11-7 1-7-1 3-12-3 4-3-3z"],["b","M9 4l3 3 3-3-2 16h-3z"],["g","M8 4l4 4 4-4-3 7 3 8-4-2-4 2 3-8z"],["h","M6 14h1v2H6z M17 15h2v2h-2z M11 10h2v2h-2z"]],
 traveler_charm:[["g","M5 3h2v3l4 4h3l4-5V3h2v4l-5 6h-5L5 7z"],["a","M8 13l5-4 5 4-2 5-4 4-5-5z"],["h","M10 13l3-2 2 2-3 4z"],["b","M8 17l4 1 4-3-2 5-2 2z"]],
 blood_amulet:[["g","M4 3h3v4l5 4 5-4V3h3v5l-7 6h-2L4 8z"],["a","M10 12l3-3 3 5 1 4-4 4H9l-2-4z"],["h","M10 14l3-3v4l-3 3H9z"]],
 mana_crystal:[["a","M5 9l5-7 6 1 4 7-5 9-4 3-6-7z"],["h","M6 9l5-5 3 1-3 7z"],["b","M11 12l7-2-4 8-3 2z"],["g","M5 16l6 5 5-4v3l-5 3-6-4z"]],
 berserker_ring:[["g","M4 13l5-6h8l4 5v6l-6 4H8l-4-4z M7 14v3l3 2h4l4-3v-3l-3-3h-5z"],["a","M8 8l3-6h6l3 5-5 5h-4z"],["h","M11 6l2-3h3l1 2-3 2z"]],
 swift_boots:[["a","M5 3h9l-1 7-3 5 1 2-6 4H2v-5l4-4z M14 10h6l-1 6 3 2v3H11v-4l3-3z"],["g","M4 4h11v3H4z M13 10h8v2h-8z"],["h","M6 9h5v1H6z M14 14h4v1h-4z"],["b","M2 20h6v2H2z M11 20h11v2H11z"]],
 hunter_eye:[["g","M3 5l2-2 6 5h3l6-5 1 2-7 6h-4z"],["a","M2 14l6-5h7l7 5-7 5H8z"],["h","M5 14l4-3h6l4 3-5 2H9z"],["b","M10 12h4v5h-4z"]],
 meteor_core:[["g","M6 2h2v4l4 4 5-5V2h2v5l-6 6-7-5z"],["a","M6 11l4-3 6 1 4 6-3 6-7 1-5-5z"],["b","M8 16l3-4 3 2 4-1-1 5-5 2z"],["h","M8 13l3-3 3 1-2 2z M15 16h2v2h-2z"]],
 astral_eye:[["g","M2 8l6 1 4-6 4 6 6-1-3 5 2 5-6-1-3 5-3-5-6 1 2-5z"],["a","M4 12l6-4h4l6 4-5 4H9z"],["b","M9 12l3-3 3 3-3 3z"],["h","M11 11h2v2h-2z"]],
 fireball:[["a","M3 10l5 2 1-7 2 3 4-7 1 6 3-2 2 8-2 6-5 3H8l-5-4z"],["g","M6 15l4-3 2-4 1 5 4-3 1 5-3 4h-5z"],["h","M9 17l3-5 1 4 2-1-2 4h-3z"]],
 heal:[["a","M3 13l5 2 3 2-1-7 2-3 2 3-1 7 4-4 5-1-4 6-6 3-7-3z"],["h","M10 3h4v3h3v3h-3v3h-4V9H7V6h3z"],["g","M3 6h2v2H3z M19 4h2v2h-2z"]],
 blink:[["a","M4 13l5-8h7l3 5-3 6h-4l3-6-1-2h-4z M2 17h9l-2 2H1z"],["h","M8 14l4-4h2l-3 6h-5z"],["g","M16 17l4-5 2 2-5 7h-4z"]],
 chain_lightning:[["a","M16 2h5l-6 7h5l-7 7h3l-8 7 3-7H7l6-7H9z"],["h","M17 3h2l-6 6h2l-5 6z"],["g","M3 9h3v3H3z M2 16h2v2H2z M19 14h2v2h-2z"]],
 frost_nova:[["a","M11 2h2v7l5-4 2 2-5 4h7v2h-7l5 4-2 2-5-4v7h-2v-7l-5 4-2-2 5-4H2v-2h7L4 7l2-2 5 4z"],["h","M9 9h6v6H9z"],["b","M11 10h3v3h-3z"]],
 meteor:[["a","M4 13l4-4 7-1 6-6-1 6-3 4 5-2-5 8-7 4-6-3z"],["h","M10 11l4-1-4 4H7z M15 7l4-5h2l-4 5z"],["b","M5 16l4-3 5 2-1 4-4 2z"],["g","M2 8l5-4h2L5 9z"]],
};
const memo = new Map<string,string>();
export function itemIcon(id:string):string {
  const existing=memo.get(id); if(existing) return existing;
  const c=ITEMS[id]?.color??"#95c2b2"; const inks:Record<string,string>={a:c,b:"#50434e",g:"#d6aa64",h:"#fff2ce"};
  const shape=shapes[id]??[["a","M4 12l8-8 8 8-8 8z"] as Mark];
  const path=(fill:string,d:string,extra="")=>'<path fill="'+fill+'" d="'+d+'" '+extra+'/>';
  const edge=shape.map(([,d])=>path("#182429",d,'stroke="#182429" stroke-width="2" stroke-linejoin="bevel"')).join("");
  const ink=shape.map(([k,d])=>path(inks[k],d)).join("");
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges"><g fill-rule="evenodd">'+edge+ink+'</g></svg>';
  const url="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg); memo.set(id,url);return url;
}

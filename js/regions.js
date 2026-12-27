// Pays et région d'un point GPS, trouvés sur l'appareil à partir de contours simplifiés (data/regions.json, voir outils/regions.mjs).

import { hav } from './geo.js';

let regions = null;           // [{ pays, region, box, rings }]
const cache = new Map();
const NEAR = 20000;           // un départ en bord de mer peut tomber juste hors des contours simplifiés : région la plus proche à moins de 20 km

/** Charge les contours ; renvoie true quand ils sont prêts. */
export async function loadRegions() {
  if (regions) return true;
  const r = await fetch('data/regions.json');
  if (!r.ok) throw new Error('regions.json : ' + r.status);
  const { transform: { scale: [kx, ky], translate: [x0, y0] }, arcs, regions: list } = await r.json();
  const lines = arcs.map(a => { let x = 0, y = 0; return a.map(d => [(x += d[0]) * kx + x0, (y += d[1]) * ky + y0]); });
  regions = list.map(([pays, region, polys]) => {
    const rings = polys.flat().map(ids => ids.flatMap(i => (i < 0 ? lines[~i].slice().reverse() : lines[i])));
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings) for (const [x, y] of ring) {
      if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x > box[2]) box[2] = x; if (y > box[3]) box[3] = y;
    }
    return { pays, region, box, rings };
  });
  return true;
}

function inside(rings, x, y) {
  let odd = false;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const [ax, ay] = r[i - 1], [bx, by] = r[i];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

/** Distance en mètres du point au contour (projection plane locale, suffisante à cette échelle). */
function gap(rings, x, y) {
  const k = Math.cos(y * Math.PI / 180); let best = Infinity;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const ax = (r[i - 1][0] - x) * k, ay = r[i - 1][1] - y, dx = (r[i][0] - x) * k - ax, dy = r[i][1] - y - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, px = ax + t * dx, py = ay + t * dy;
    best = Math.min(best, hav([y, x], [y + py, x + px / k]));
  }
  return best;
}

/** { pays, region } du point [lat, lon], chaînes vides si inconnus ou si les contours ne sont pas chargés. */
export function placeOf([lat, lon]) {
  if (!regions) return { pays: '', region: '' };
  const key = lat + ',' + lon;
  let v = cache.get(key);
  if (!v) {
    const m = 0.3 / Math.max(0.1, Math.cos(lat * Math.PI / 180));
    const near = regions.filter(({ box: b }) => lon >= b[0] - m && lon <= b[2] + m && lat >= b[1] - 0.3 && lat <= b[3] + 0.3);
    let hit = near.find(r => inside(r.rings, lon, lat));
    if (!hit) { let best = NEAR; for (const r of near) { const d = gap(r.rings, lon, lat); if (d < best) { best = d; hit = r; } } }
    cache.set(key, v = { pays: hit ? hit.pays : '', region: hit ? hit.region : '' });
  }
  return v;
}

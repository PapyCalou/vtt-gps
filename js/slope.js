// Pente d'un tracé : découpage en montées, descentes et plat, dans le sens de la marche.
// La pente est mesurée sur une centaine de mètres : point par point, le bruit de l'altimètre donnerait des couleurs au hasard.

import { C } from './charte.js';
import { cumKm } from './geo.js';
import { slice } from './segments.js';

export const SLOPES = {
  up:   { label: 'Montée',   color: C.up },
  flat: { label: 'Plat',     color: C.flat },
  down: { label: 'Descente', color: C.down },
};
/** En dessous de cette pente (%), en montée comme en descente, c'est du plat ; modifiable par Papy. */
export const FLAT = 3;

const STEP = 0.02, HALF = 0.05;      // une mesure tous les 20 m, sur 50 m de part et d'autre
const SHORT = 0.1;                   // une portion de moins de 100 m se fond dans ses voisines

/** Mesure de pente (%) à un kilomètre donné d'un tracé ; c = distances cumulées. */
export function grader(pts, c) {
  const end = c[c.length - 1];
  const ele = km => {
    let a = 0, b = c.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (c[m] <= km) a = m; else b = m; }
    return pts[a][2] + (pts[b][2] - pts[a][2]) * Math.max(0, Math.min(1, (km - c[a]) / (c[b] - c[a] || 1)));
  };
  return km => {
    const a = Math.max(0, km - HALF), b = Math.min(end, km + HALF);
    return b > a ? (ele(b) - ele(a)) / (b - a) / 10 : 0;
  };
}

/**
 * Portions successives [{ k: 'up' | 'flat' | 'down', a, b, pts }] (a et b en km) et longueur totale de chaque sorte.
 * flat : pente en %, en dessous de laquelle c'est du plat.
 */
export function slopes(pts, flat = FLAT) {
  const km = { up: 0, flat: 0, down: 0 }, c = cumKm(pts), end = c[c.length - 1];
  if (pts.length < 2 || !end) return { runs: [], km };
  const at = grader(pts, c), n = Math.max(1, Math.round(end / STEP)), runs = [];
  for (let i = 0; i < n; i++) {
    const g = at((i + 0.5) * end / n), k = g >= flat ? 'up' : g <= -flat ? 'down' : 'flat', last = runs[runs.length - 1];
    if (last?.k === k) last.b = (i + 1) * end / n; else runs.push({ k, a: i * end / n, b: (i + 1) * end / n });
  }
  // La plus courte d'abord : elle prend la couleur de sa plus longue voisine, et les portions devenues identiques se rejoignent.
  const len = r => r ? r.b - r.a : -1;
  while (runs.length > 1) {
    let i = 0; for (let j = 1; j < runs.length; j++) if (len(runs[j]) < len(runs[i])) i = j;
    if (len(runs[i]) >= SHORT) break;
    const near = len(runs[i - 1]) >= len(runs[i + 1]) ? i - 1 : i + 1, lo = Math.min(i, near);
    runs.splice(lo, 2, { k: runs[near].k, a: runs[lo].a, b: runs[lo + 1].b });
    for (const j of [lo + 1, lo]) if (j > 0 && runs[j] && runs[j].k === runs[j - 1].k) runs.splice(j - 1, 2, { k: runs[j].k, a: runs[j - 1].a, b: runs[j].b });
  }
  for (const r of runs) { r.pts = slice(pts, c, r.a, r.b); km[r.k] += r.b - r.a; }
  return { runs, km };
}

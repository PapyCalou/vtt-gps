// Retouche d'un parcours : une portion, choisie entre deux points du tracé, est remplacée par un autre chemin.
// Les altitudes du nouveau chemin sont recalées sur celles du tracé, car deux sources ne donnent jamais tout à fait la même altitude.

import { hav, cumKm, analyse } from './geo.js';
import { slice, climb, kmNear, pointAt } from './segments.js';

const SAME = 15;          // à moins de 15 m, le nouveau chemin revient sur le tracé
const BACK_MAX = 3;       // retour sur ses pas supprimé sur 3 km au plus

const reversed = pts => [...pts].reverse();
const total = c => c[c.length - 1];

/**
 * Avance le long d'un nouveau chemin tant qu'il revient sur la partie déjà parcourue : sans cela, le raccord laisserait un aller-retour inutile.
 * before : tracé jusqu'au point de départ du chemin. Renvoie { km, from } : longueur de `before` à garder et premier point utile du chemin.
 */
export function untangle(before, route) {
  const c = cumKm(before), end = total(c); let km = end, from = 0;
  if (before.length < 2) return { km, from };
  for (let i = 0; i < route.length - 1; i++) {
    const tail = slice(before, c, Math.max(0, km - 0.4), km); if (tail.length < 2) break;
    const tc = cumKm(tail), k = kmNear(tail, tc, route[i]), at = km - (total(tc) - k.km);
    if (k.d > SAME || end - at > BACK_MAX) break;
    if (at < km) km = at;
    from = i;
  }
  return end - km < 0.03 ? { km: end, from: 0 } : { km, from };
}

/** Pente la plus forte sur une centaine de mètres, en %. */
function steepest(pts) {
  const c = cumKm(pts); let g = 0;
  for (let k = 0; k + 0.1 <= total(c); k += 0.05) g = Math.max(g, pointAt(pts, c, k + 0.1)[2] - pointAt(pts, c, k)[2]);
  return Math.round(g);
}

/**
 * Remplace la portion de a à b (km) de src = { pts, stats } par route [[lat, lon, altitude ou null]].
 * Renvoie { pts, stats, part, a, b, old } : le parcours complet, le nouveau chemin seul (part) et la portion réellement remplacée.
 */
export function splice(src, a, b, route) {
  const c = cumKm(src.pts), end = total(c), hasEle = src.stats.dplus != null;
  let way = route;
  if (a > 0) { const u = untangle(slice(src.pts, c, 0, a), way); a = u.km; way = way.slice(u.from); }
  if (b < end) { const rest = reversed(slice(src.pts, c, b, end)), u = untangle(rest, reversed(way)); b = end - u.km; way = way.slice(0, way.length - u.from); }
  const A = pointAt(src.pts, c, a), B = pointAt(src.pts, c, b), old = slice(src.pts, c, a, b);
  const known = way.length > 1 && way.every(p => p[2] != null);
  // Le chemin nettoyé et simplifié comme toute trace importée, puis recalé en altitude entre ses deux raccords.
  let mid = way.length > 1 ? analyse(way.map(p => ({ lat: p[0], lon: p[1], ele: known ? p[2] : null, t: null }))).pts : way.map(p => [p[0], p[1], 0]);
  const mc = cumKm([A, ...mid, B]), len = total(mc) || 1, dA = known ? A[2] - mid[0][2] : 0, dB = known ? B[2] - mid[mid.length - 1][2] : 0;
  mid = mid.map((p, i) => { const f = mc[i + 1] / len; return [p[0], p[1], +(hasEle ? (known ? p[2] + dA + (dB - dA) * f : A[2] + (B[2] - A[2]) * f) : p[2]).toFixed(1)]; });
  const part = [A, ...mid, B];
  const pts = [...(a > 0 ? slice(src.pts, c, 0, a) : [A]), ...mid, ...(b < end ? slice(src.pts, c, b, end) : [B])]
    .filter((p, i, l) => !i || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1]);
  // Les totaux du parcours viennent de la trace complète : on n'y corrige que la portion changée, mesurée de la même façon avant et après.
  const s = src.stats, add = f => Math.round(f(part) - f(old));
  const eles = pts.map(p => p[2]);
  return { pts, part, old, a, b, stats: {
    km: +Math.max(0, s.km + total(cumKm(part)) - total(cumKm(old))).toFixed(2),
    dplus: hasEle ? Math.max(0, s.dplus + add(climb)) : null,
    dminus: hasEle ? Math.max(0, s.dminus + add(p => climb(reversed(p)))) : null,
    eleMin: hasEle ? Math.round(Math.min(...eles)) : null,
    eleMax: hasEle ? Math.round(Math.max(...eles)) : null,
    maxGrade: hasEle ? steepest(pts) : null,
    mov: null,
    loop: hav(pts[0], pts[pts.length - 1]) < 400,
  } };
}

// Guidage en direct sur un tracé, et retour calculé quand un chemin est bloqué. Calculs seuls : l'écran est dans app.js.

import { hav, cumKm } from './geo.js';
import { slice, passes, kmNear, resample, pointAt } from './segments.js';

export const OFF = 40;            // mètres d'écart à partir desquels on est hors du tracé
const BACK = 25;                  // et en deçà desquels on y est revenu
const GAP = 0.05;                 // km : le passage barré commence un peu après la position
export const LEN = 0.5, WIDE = 1.2;   // et s'étend sur 500 m, car un retour trop serré longerait la même propriété ; sur 1,2 km si on veut s'éloigner davantage
export const ON_PLAN = 150;        // mètres : au-delà, on a quitté le parcours et l'endroit exact du blocage n'est plus connu
const NEAR_PLAN = 1500;           // mètres : plus loin, aucun parcours n'est reconnu
const ASIDE = 30;                 // mètres : la suite qui revient sur le chemin d'arrivée n'est pas barrée, c'est la seule issue
export const KEEP_MS = 12 * 3600e3;   // un guidage interrompu reprend à l'ouverture de l'application pendant 12 h

/**
 * Position sur le tracé. last : dernier km connu, ou null au premier point. Le tracé peut passer plusieurs fois au même endroit :
 * on garde le passage qui prolonge le chemin déjà fait, et le premier au départ d'une boucle.
 */
export function locateOn(pts, c, p, last = null) {
  const all = passes(pts, c, p), near = Math.min(...all.map(x => x.d)), from = last ?? 0;
  const score = x => x.d - near + (x.km < from - 0.1 ? (from - x.km) * 60 : (x.km - from) * 10);
  return all.reduce((a, b) => (score(b) < score(a) ? b : a));
}

/** État « hors du tracé » : il faut deux positions de suite pour y entrer, une imprécision du GPS ne suffit pas. Renvoie { off, n }. */
export function offState(was, d, acc = 0) {
  if (was.off) return d <= Math.max(BACK, Math.min(acc, OFF)) ? { off: false, n: 0 } : was;
  const n = d > OFF + Math.min(acc, 40) ? was.n + 1 : 0;
  return { off: n >= 2, n };
}

/** Passage barré devant soi : la suite du tracé, sans ce qui longe le chemin par lequel on est arrivé. Vide en fin de tracé. */
export function ahead(pts, c, km, len = LEN) {
  const end = c[c.length - 1], a = km + GAP, b = Math.min(end, a + len); if (b - a < 0.05) return [];
  const done = km > 0.02 ? slice(pts, c, Math.max(0, km - 1.5), km) : null, dc = done && cumKm(done), out = [];
  const part = slice(pts, c, a, b), steps = [part[0], ...resample(part, 15).map(r => [r[0], r[1], 0]), part[part.length - 1]];
  for (const p of steps) {
    if (done && kmNear(done, dc, p).d < ASIDE) { if (out.length) break; continue; }
    out.push(p);
  }
  const pc = out.length > 1 ? cumKm(out) : [0];
  return pc[pc.length - 1] < 0.05 ? [] : out;
}

/** Parcours où l'on se trouve, le plus probable d'abord : ceux à moins de 40 m (le plus récent en tête), sinon le plus proche, jusqu'à `max` mètres. */
export function plansAt(plans, p, max = NEAR_PLAN) {
  const hits = [];
  for (const t of plans) {
    if (hav(t.pts[0], p) > t.stats.km * 1000 + max) continue;
    const d = kmNear(t.pts, cumKm(t.pts), p).d; if (d <= max) hits.push({ t, d });
  }
  const best = Math.min(...hits.map(h => h.d)), top = Math.max(OFF, best + 20);
  return hits.filter(h => h.d <= Math.max(ON_PLAN, top)).sort((a, b) => (a.d > top) - (b.d > top) || (b.t.createdAt || 0) - (a.t.createdAt || 0));
}

/* Reprise du parcours. On cherche un détour court, mais qui saute peu de parcours : un km sauté compte un peu moins qu'un km de détour,
   sinon le chemin remonterait le parcours à l'envers vers le blocage pour gagner quelques mètres, puis reviendrait sur ses pas. */
const SKIP = 0.8;
export const joinCost = (way, skipped) => way + SKIP * skipped;
/** Points de reprise possibles après `from` (km), tous les `step` km : [{ km, p }]. */
export function joinSpots(pts, c, from, step) {
  const end = c[c.length - 1], out = [];
  for (let km = from; km < end - 0.1; km += step) out.push({ km, p: pointAt(pts, c, km) });
  return out;
}
/** Meilleur endroit où quitter le chemin `way` pour reprendre le parcours après `from` : { at, km, cost } (km sur way, km sur le parcours), ou null. */
export function bestJoin(way, pts, c, from) {
  const end = c[c.length - 1]; if (end - from < 0.1) return null;
  const rest = slice(pts, c, from, end), rc = cumKm(rest), wc = cumKm(way), total = wc[wc.length - 1]; let best = null;
  for (let at = 0; ; at = Math.min(total, at + 0.02)) {
    for (const x of passes(rest, rc, pointAt(way, wc, at))) {
      if (x.d > 20) continue;
      const cost = joinCost(at, x.km); if (!best || cost < best.cost) best = { at, km: from + x.km, cost };
    }
    if (at >= total) return best;
  }
}

/** Parcours quitté avant d'avoir demandé de l'aide : sa partie la plus proche est tenue pour bloquée, pour ne pas y être ramené. */
export const around = (pts, c, km, len = LEN) => slice(pts, c, Math.max(0, km - len / 2), Math.min(c[c.length - 1], km + len));

const SIDES = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
export const sideWord = deg => { const s = SIDES[Math.round(((deg % 360) + 360) % 360 / 45) % 8]; return (/^[eo]/.test(s) ? 'l\'' : 'le ') + s; };

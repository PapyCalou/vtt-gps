// Segments : portions de sorties, conservées avec leur propre tracé, avec un avis pour chaque sens de passage.
// { id, name, fwd, back, mark, type, trackId, pts: [[lat, lon, ele]], km, dplus, createdAt, updatedAt } ; un segment retiré devient { id, d: 1, updatedAt }.
// fwd : avis dans le sens de la sortie, back : en sens inverse ; « like » (à privilégier), « avoid » (interdit : jamais proposé) ou '' (sans avis).
// Qualificatifs facultatifs (voir QUALITIES) : level (nombre), tags (liste), way (type de voie) ; wayAuto : type de voie déduit d'OpenStreetMap, à confirmer.
// why : raison d'une interdiction (voir REASONS), ou ''.
// mark résume les deux. Les segments de la version 3.10 n'ont que lui : apprécié valait dans le sens roulé, mis à part dans les deux.

import { C } from './charte.js';
import { hav, cumKm } from './geo.js';

export const MARKS = {
  like:  { label: 'Favori',        color: C.like },
  avoid: { label: 'Interdit',      color: C.avoid },
};

/** Qualificatifs d'un segment : { champ: [[valeur, libellé]] }. `level` suit l'échelle de difficulté de l'application (LEVELS). */
export const QUALITIES = {
  level: [[1, 'Facile'], [3, 'Difficile'], [4, 'Très difficile']],
  tags:  [['agreable', 'Agréable'], ['vue', 'Joli point de vue']],
  way:   [['single', 'Single'], ['dfci', 'DFCI / piste'], ['petite', 'Petite route'], ['dep', 'Départementale'], ['nat', 'Nationale']],
};

/** Raisons d'une interdiction. */
export const REASONS = [['prive', 'Propriété privée'], ['impraticable', 'Impraticable']];
export const reasonLabel = k => REASONS.find(r => r[0] === k)?.[1] || '';

/** Raison lue dans un texte : nom donné au segment, note dictée. */
export function reasonIn(text) {
  const s = (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(propriete|chemin|terrain|domaine|voie)s? privee?s?\b/.test(s) ? 'prive' : /\b(impraticable|non praticable|infaisable)s?\b/.test(s) ? 'impraticable' : '';
}

/** Ajoute ou retire un qualificatif ; level et way n'ont qu'une valeur, tags en accepte plusieurs. */
export function toggleQuality(q, key, value) {
  if (key === 'tags') { const t = q.tags || []; q.tags = t.includes(value) ? t.filter(x => x !== value) : [...t, value]; }
  else q[key] = q[key] === value ? (key === 'level' ? null : '') : value;
  if (key === 'way') q.wayAuto = false;
}

export const wayLabel = k => QUALITIES.way.find(w => w[0] === k)?.[1] || '';

/** Type de voie d'après les étiquettes OpenStreetMap. Une piste (track) n'est pas toujours une DFCI : la carte ne le dit pas de façon fiable. */
export function wayKind(tags) {
  const h = /highway=(\w+)/.exec(tags)?.[1] || '';
  if (/^(path|footway|bridleway|steps)$/.test(h)) return 'single';
  if (h === 'track') return 'dfci';
  if (/^(motorway|trunk|primary)/.test(h)) return 'nat';
  return /^(secondary|tertiary)/.test(h) ? 'dep' : 'petite';
}

// Goudron ou non, rue de village ou non, d'après les mêmes étiquettes.
const SOFT = /surface=(unpaved|gravel|fine_gravel|ground|dirt|earth|grass|compacted|sand|pebblestone|mud|rock|wood)|tracktype=grade[2-5]/;
export const isPaved = t => !SOFT.test(t) && (/surface=(asphalt|paved|concrete|paving_stones|sett|cobblestone)/.test(t) || /highway=(residential|living_street|unclassified|tertiary|secondary|primary|trunk|service|pedestrian)/.test(t));
export const isStreet = t => /highway=(residential|living_street|pedestrian)/.test(t) && !SOFT.test(t);

const KY = 110540, NEAR = 25;                 // à moins de 25 m, deux passages sont le même chemin
const CLAT = 0.00025, CLON = 0.00035;         // mailles d'environ 28 m
const kxAt = lat => 111320 * Math.cos(lat * Math.PI / 180);

/** Avis sur un segment dans le sens de la sortie, ou en sens inverse. */
export const markOf = (s, back) => (s.fwd === undefined ? (s.mark === 'like' && back ? '' : s.mark) : back ? s.back : s.fwd) || '';

/** Avis résumé : apprécié dès qu'un sens l'est. */
export const mainMark = s => { const m = [markOf(s, false), markOf(s, true)]; return m.includes('like') ? 'like' : m.includes('avoid') ? 'avoid' : ''; };

export const isForbidden = s => markOf(s, false) === 'avoid' || markOf(s, true) === 'avoid';

/** Raison de l'interdiction. Les segments interdits avant la version 3.33 n'en ont pas : leur nom la donne parfois. */
export const whyOf = s => (!isForbidden(s) ? '' : s.why ?? reasonIn(s.name));

/** Place du panneau (avoid) ou de l'étoile (like) : au milieu si les deux sens ont cet avis, sinon à l'entrée du sens concerné. */
export function signAt(s, mark) {
  const c = cumKm(s.pts), f = markOf(s, false) === mark, b = markOf(s, true) === mark;
  return pointAt(s.pts, c, f && b ? c[c.length - 1] / 2 : f ? 0 : c[c.length - 1]);
}

/** Les deux sens d'un tracé, la descente d'abord ; sur un tracé presque plat, on parle du sens de la sortie. */
export function waysOf(pts) {
  const c = cumKm(pts), rise = pts[pts.length - 1][2] - pts[0][2];
  if (Math.abs(rise) < Math.max(10, c[c.length - 1] * 15)) return [{ back: false, label: 'Dans le sens de la sortie' }, { back: true, label: 'En sens inverse' }];
  return [{ back: rise > 0, label: 'En descendant' }, { back: rise < 0, label: 'En montant' }];
}

/** Tracé d'un segment dans le sens demandé. */
export const oriented = (s, back) => (back ? { ...s, pts: [...s.pts].reverse() } : s);

/** Point situé à `km` le long d'une trace (c = distances cumulées). */
export function pointAt(pts, c, km) {
  if (km <= 0) return pts[0].slice();
  if (km >= c[c.length - 1]) return pts[pts.length - 1].slice();
  let i = 1; while (c[i] < km) i++;
  const f = (km - c[i - 1]) / (c[i] - c[i - 1] || 1), p = pts[i - 1], q = pts[i];
  return [+(p[0] + (q[0] - p[0]) * f).toFixed(5), +(p[1] + (q[1] - p[1]) * f).toFixed(5), +(p[2] + (q[2] - p[2]) * f).toFixed(1)];
}

/** Portion d'une trace comprise entre les kilomètres a et b. */
export function slice(pts, c, a, b) {
  const out = [pointAt(pts, c, a)];
  for (let i = 0; i < pts.length; i++) if (c[i] > a && c[i] < b) out.push(pts[i]);
  out.push(pointAt(pts, c, b));
  return out;
}

/** Tous les passages d'une trace près d'un point : [{ km, d }]. Un aller-retour passe deux fois au même endroit. */
export function passes(pts, c, p) {
  const kx = kxAt(p[0]), cand = [], out = [];
  for (let i = 1; i < pts.length; i++) {
    const ax = (pts[i - 1][1] - p[1]) * kx, ay = (pts[i - 1][0] - p[0]) * KY, dx = (pts[i][1] - pts[i - 1][1]) * kx, dy = (pts[i][0] - pts[i - 1][0]) * KY;
    const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    cand.push({ d: Math.hypot(ax + f * dx, ay + f * dy), km: c[i - 1] + f * (c[i] - c[i - 1]) });
  }
  const best = Math.min(...cand.map(x => x.d)); let last = -1;
  for (const x of cand.filter(x => x.d < best + 20)) {
    const g = out[out.length - 1];
    if (g && x.km - last <= 0.1) { if (x.d < g.d) Object.assign(g, x); } else out.push({ ...x });
    last = x.km;
  }
  return out;
}

/** Portion voulue entre deux points touchés : le couple de passages le plus court ; un passage plus éloigné du doigt compte un peu moins. */
export function closest(from, to) {
  const near = l => Math.min(...l.map(x => x.d)), df = near(from), dt = near(to); let best = null;
  for (const x of from) for (const y of to) { const v = Math.abs(x.km - y.km) * 1000 + 20 * (x.d - df + y.d - dt); if (!best || v < best.v) best = { v, a: x.km, b: y.km }; }
  return best;
}

/**
 * Raccorde un chemin jamais pris (route, du point touché vers la sortie) à la portion de a à b (km) d'une sortie.
 * Il s'arrête dès qu'il touche la portion, et ses altitudes sont recalées sur celles de la sortie.
 * Renvoie { km, pts } : lieu du raccord sur la sortie et chemin, raccord compris ; pts est vide si le point touché est déjà sur la portion.
 */
export function joinPath(track, c, a, b, route) {
  const part = slice(track, c, a, b), pc = cumKm(part);
  let n = route.length - 1, at = null;
  for (let i = 0; i < route.length; i++) { const k = kmNear(part, pc, route[i]); if (k.d < 12) { n = i; at = k; break; } }
  at ||= kmNear(part, pc, route[n]);
  const end = pointAt(part, pc, at.km), way = route.slice(0, n), known = way.every(p => p[2] != null) && route[n][2] != null;
  return { km: a + at.km, pts: way.length ? [...way.map(p => [+p[0].toFixed(6), +p[1].toFixed(6), +(known ? p[2] + end[2] - route[n][2] : end[2]).toFixed(1)]), end] : [] };
}

export function climb(pts) {
  let up = 0, ref = pts[0][2];
  for (const p of pts) { if (p[2] - ref >= 2) { up += p[2] - ref; ref = p[2]; } else if (ref - p[2] >= 2) ref = p[2]; }
  return Math.round(up);
}

/**
 * Position (km) du passage de la trace le plus proche de p. Quand la trace repasse au même endroit,
 * le premier passage situé après `after` est préféré.
 */
export function kmNear(pts, c, p, after = 0) {
  const kx = kxAt(p[0]), cand = [];
  for (let i = 1; i < pts.length; i++) {
    const ax = (pts[i - 1][1] - p[1]) * kx, ay = (pts[i - 1][0] - p[0]) * KY, dx = (pts[i][1] - pts[i - 1][1]) * kx, dy = (pts[i][0] - pts[i - 1][0]) * KY;
    const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    cand.push({ d: Math.hypot(ax + f * dx, ay + f * dy), km: c[i - 1] + f * (c[i] - c[i - 1]) });
  }
  const best = cand.reduce((m, x) => (x.d < m.d ? x : m));
  const same = cand.filter(x => x.d < best.d + 12 && x.km > after);
  if (!same.length) return best;
  // Le minimum local du premier passage retenu.
  let k = same[0]; for (const x of same) { if (x.km - k.km > 0.1) break; if (x.d < k.d) k = x; }
  return k;
}

/** Points régulièrement espacés de `step` mètres : [lat, lon, direction x, direction y, longueur représentée]. */
export function resample(pts, step) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], d = hav(p, q); if (!d) continue;
    const n = Math.max(1, Math.round(d / step)), dx = (q[1] - p[1]) * kxAt(p[0]) / d, dy = (q[0] - p[0]) * KY / d;
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, dx, dy, d / n]); }
  }
  return out;
}

/** Index spatial des segments, pour savoir vite si un point se trouve sur l'un d'eux. */
export function indexSegments(segs) {
  const cells = new Map();
  segs.forEach(s => resample(s.pts, 10).forEach(r => {
    const k = Math.floor(r[0] / CLAT) + ',' + Math.floor(r[1] / CLON);
    (cells.get(k) || cells.set(k, []).get(k)).push({ lat: r[0], lon: r[1], dx: r[2], dy: r[3], s });
  }));
  return cells;
}

/**
 * Segments présents au point (lat, lon) pour un déplacement de direction (dx, dy), avec l'avis donné dans ce sens (mark) et la distance (d).
 * Le passage le plus proche décide du sens : dans une épingle, les deux branches vont en sens opposés.
 */
export function segmentsAt(cells, lat, lon, dx, dy) {
  const near = new Map(); if (!cells.size) return near;
  const gy = Math.floor(lat / CLAT), gx = Math.floor(lon / CLON), kx = kxAt(lat);
  for (let y = gy - 1; y <= gy + 1; y++) for (let x = gx - 1; x <= gx + 1; x++) for (const c of cells.get(y + ',' + x) || []) {
    const d = Math.hypot((c.lat - lat) * KY, (c.lon - lon) * kx), dot = c.dx * dx + c.dy * dy;
    if (d > NEAR || Math.abs(dot) < 0.3 || near.get(c.s)?.d <= d) continue;   // un chemin qui ne fait que croiser le segment n'en fait pas partie
    near.set(c.s, { d, back: dot < 0 });
  }
  return new Map([...near].map(([s, n]) => [s, { mark: markOf(s, n.back), d: n.d }]));
}

// Un passage interdit doit suivre le segment (120 m d'affilée, ou l'essentiel d'un segment court) et de près :
// croiser le segment, ou rouler sur une piste voisine, reste permis.
const BAN_RUN = 120, BAN_NEAR = 16;

/**
 * Ce qu'un tracé emprunte comme segments marqués : kilomètres à privilégier (like), kilomètres interdits dans ce sens (avoid ; `bad` les
 * détaille par segment), segments parcourus au moins à moitié quel que soit le sens (segs), portions à surligner (parts)
 * et passages interdits le long du tracé (bans : { s, a, b }, en km).
 */
export function measure(pts, segs) {
  const cells = indexSegments(segs), m = { like: 0, avoid: 0, segs: [], parts: [], bans: [], bad: new Map() }, per = new Map();
  if (!cells.size) return m;
  const steps = resample(pts, 20), ends = []; steps.reduce((n, r, i) => ends[i] = n + r[4] / 1000, 0);
  const marks = steps.map(() => ''), runs = new Map();
  const close = (s, run) => {
    if (run.len < Math.min(BAN_RUN, s.km * 600) || run.d / run.at.length > BAN_NEAR) return;
    for (const i of run.at) marks[i] = 'avoid';
    const i = run.at[0];
    m.bans.push({ s, a: ends[i] - steps[i][4] / 1000, b: ends[run.at[run.at.length - 1]] });
    m.bad.set(s, (m.bad.get(s) || 0) + run.len / 1000);
  };
  steps.forEach((r, i) => {
    for (const [s, { mark, d }] of segmentsAt(cells, r[0], r[1], r[2], r[3])) {
      per.set(s, (per.get(s) || 0) + r[4]);
      if (mark === 'like' && !marks[i]) marks[i] = 'like';
      if (mark !== 'avoid') continue;
      let run = runs.get(s);
      if (run && i - run.at[run.at.length - 1] > 3) { close(s, run); run = null; }
      if (!run) runs.set(s, run = { at: [], len: 0, d: 0 });
      run.at.push(i); run.len += r[4]; run.d += d;
    }
  });
  for (const [s, run] of runs) close(s, run);
  let cur = null;
  steps.forEach((r, i) => {
    const mark = marks[i];
    if (mark) m[mark] += r[4] / 1000;
    if (mark && cur?.mark === mark) cur.pts.push([r[0], r[1]]);
    else { cur = mark ? { mark, pts: [[r[0], r[1]]] } : null; if (cur) m.parts.push(cur); }
  });
  m.parts = m.parts.filter(p => p.pts.length > 2);
  m.segs = [...per].filter(([s, d]) => d / 1000 >= s.km * 0.5).map(([s]) => s);
  return m;
}

/** Réunit deux listes de segments : pour chacun, la version la plus récente l'emporte. */
export function mergeSegments(a, b) {
  const out = new Map();
  for (const s of [...a, ...b]) { const o = out.get(s.id); if (!o || (s.updatedAt || 0) > (o.updatedAt || 0)) out.set(s.id, s); }
  return [...out.values()];
}

/** Points de passage, du début à la fin, qui font suivre un segment à un calculateur d'itinéraires, sur `maxKm` au plus. */
export function viaPoints(s, maxKm) {
  const c = cumKm(s.pts), km = Math.min(c[c.length - 1], maxKm), n = Math.max(1, Math.min(6, Math.round(km / 0.6)));
  return Array.from({ length: n + 1 }, (_, k) => pointAt(s.pts, c, km * k / n).slice(0, 2));
}

/** Points répartis sur les segments à éviter, `max` au plus, sans leurs extrémités (souvent des carrefours utiles). */
export function avoidPoints(segs, max) {
  const total = segs.reduce((n, s) => n + s.km, 0), step = Math.max(0.08, total / max), out = [];
  for (const s of segs) {
    const c = cumKm(s.pts), n = Math.max(1, Math.floor(s.km / step));
    for (let k = 0; k < n && out.length < max; k++) out.push(pointAt(s.pts, c, s.km * (k + 0.5) / n).slice(0, 2));
  }
  return out;
}

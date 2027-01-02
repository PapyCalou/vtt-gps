// Calculs géographiques : distance, dénivelé, simplification, difficulté, durée.

import { C } from './charte.js';

export const TYPES = {
  vtt:    { label: 'VTT',       color: C.vtt, flat: 19,  climb: 900,  bike: true },
  gravel: { label: 'Gravel',    color: C.gravel, flat: 24,  climb: 1000, bike: true },
  route:  { label: 'Route',     color: C.route, flat: 28,  climb: 1100, bike: true },
  rando:  { label: 'Randonnée', color: C.rando, flat: 4.5, climb: 500,  bike: false },
  marche: { label: 'Marche',    color: C.marche, flat: 5.2, climb: 500,  bike: false, town: true },
  trail:  { label: 'Trail',     color: C.trail, flat: 10,  climb: 900,  bike: false, run: true },
  course: { label: 'Course à pied', color: C.course, flat: 10.5, climb: 1000, bike: false, run: true, town: true },      // town : ville, pistes cyclables et goudron acceptés
};

export const LEVELS = [
  { label: 'Très facile',    color: C.lv0 },
  { label: 'Facile',         color: C.lv1 },
  { label: 'Modérée',        color: C.lv2 },
  { label: 'Difficile',      color: C.lv3 },
  { label: 'Très difficile', color: C.lv4 },
];

const R = 6371000, rad = Math.PI / 180;

/** Distance en mètres entre deux points [lat, lon]. */
export function hav(a, b) {
  const p1 = a[0] * rad, p2 = b[0] * rad, dp = p2 - p1, dl = (b[1] - a[1]) * rad;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Cap de a vers b, en degrés depuis le nord (0 à 360). */
export function bearing(a, b) {
  return (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * rad), b[0] - a[0]) / rad + 360) % 360;
}

/** Écart entre deux caps, de 0 à 180 degrés. */
export const turn = (a, b) => Math.abs((a - b + 540) % 360 - 180);

/** Direction générale d'un parcours : cap du départ vers son centre, chaque portion comptant selon sa longueur. */
export function heading(pts) {
  let la = 0, lo = 0, sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = hav(a, b);
    la += (a[0] + b[0]) / 2 * d; lo += (a[1] + b[1]) / 2 * d; sum += d;
  }
  return sum ? bearing(pts[0], [la / sum, lo / sum]) : 0;
}

/** Douglas-Peucker en mètres ; renvoie les indices conservés. */
function simplifyIdx(raw, tol) {
  const lat0 = raw[0].lat, kx = 111320 * Math.cos(lat0 * rad), ky = 110540;
  const xy = raw.map(p => [(p.lon - raw[0].lon) * kx, (p.lat - lat0) * ky]);
  const keep = new Uint8Array(raw.length); keep[0] = keep[raw.length - 1] = 1;
  const stack = [[0, raw.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let md = -1, mi = a;
    for (let i = a + 1; i < b; i++) {
      const px = xy[i][0] - ax, py = xy[i][1] - ay;
      let d;
      if (L === 0) d = Math.hypot(px, py);
      else { const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L)); d = Math.hypot(px - t * dx, py - t * dy); }
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return keep;
}

/**
 * Analyse une trace brute [{lat, lon, ele, t}] (ele en m ou null, t en secondes ou null).
 * slow : vitesse en m/s sous laquelle on est à l'arrêt (plus basse en course, où l'on grimpe parfois à 2 km/h).
 * Renvoie { pts: [[lat, lon, ele]], stats }.
 */
export function analyse(raw, slow = 0.5) {
  const n = raw.length;
  const hasEle = raw.some(p => p.ele != null);
  // Altitudes : combler les trous puis lisser sur 7 points.
  let last = hasEle ? raw.find(p => p.ele != null).ele : 0;
  const el = raw.map(p => (p.ele != null ? (last = p.ele) : last));
  const sm = el.map((_, i) => {
    const a = Math.max(0, i - 3), b = Math.min(n, i + 4);
    let s = 0; for (let k = a; k < b; k++) s += el[k];
    return s / (b - a);
  });
  // Distance cumulée et temps de déplacement.
  const cum = new Float64Array(n); let mov = 0;
  for (let i = 1; i < n; i++) {
    const d = hav([raw[i - 1].lat, raw[i - 1].lon], [raw[i].lat, raw[i].lon]);
    cum[i] = cum[i - 1] + d;
    const t0 = raw[i - 1].t, t1 = raw[i].t;
    if (t0 != null && t1 != null) { const dt = t1 - t0; if (dt > 0 && dt <= 60 && d / dt > slow) mov += dt; }
  }
  // Dénivelé avec seuil de 2 m pour ignorer le bruit du GPS.
  let up = 0, dn = 0, ref = sm[0];
  for (const e of sm) {
    if (e - ref >= 2) { up += e - ref; ref = e; }
    else if (ref - e >= 2) { dn += ref - e; ref = e; }
  }
  // Pente maximale sur une fenêtre d'environ 100 m.
  let maxGrade = 0;
  if (hasEle) for (let i = 0, j = 0; i < n; i++) {
    while (j < n - 1 && cum[j] - cum[i] < 100) j++;
    const d = cum[j] - cum[i];
    if (d >= 100) maxGrade = Math.max(maxGrade, (sm[j] - sm[i]) / d * 100);
  }
  // Simplification : 6 m de tolérance, un point au moins tous les 150 m.
  const keep = simplifyIdx(raw, 6); let acc = 0;
  for (let i = 1; i < n; i++) {
    acc += cum[i] - cum[i - 1];
    if (keep[i]) acc = 0; else if (acc > 150) { keep[i] = 1; acc = 0; }
  }
  const pts = [];
  for (let i = 0; i < n; i++) if (keep[i]) pts.push([+raw[i].lat.toFixed(5), +raw[i].lon.toFixed(5), +sm[i].toFixed(1)]);
  const gap = hav([raw[0].lat, raw[0].lon], [raw[n - 1].lat, raw[n - 1].lon]);
  return {
    pts,
    stats: {
      km: +(cum[n - 1] / 1000).toFixed(2),
      dplus: hasEle ? Math.round(up) : null,
      dminus: hasEle ? Math.round(dn) : null,
      eleMin: hasEle ? Math.round(el.reduce((a, b) => Math.min(a, b))) : null,
      eleMax: hasEle ? Math.round(el.reduce((a, b) => Math.max(a, b))) : null,
      maxGrade: hasEle ? Math.round(maxGrade) : null,
      mov: mov > 300 ? Math.round(mov) : null,
      loop: gap < 400,
    },
  };
}

/**
 * Niveau de difficulté 0..4 (indice dans LEVELS) : l'effort estimé, dénivelé compris, comparé à une sortie habituelle.
 * effort et usual : durées estimées de la sortie et d'une sortie habituelle, dans la même unité.
 */
export function difficulty(effort, usual) {
  const r = effort / usual;
  return r < 0.65 ? 0 : r < 0.9 ? 1 : r < 1.25 ? 2 : r < 1.75 ? 3 : 4;
}

/** Durée estimée en secondes ; factor = calibrage personnel. */
export function estimate(type, km, dplus, factor = 1) {
  const T = TYPES[type] || TYPES.vtt;
  return Math.round((km / T.flat + (dplus || 0) / T.climb) * 3600 * factor);
}

export function fmtDur(sec) {
  if (sec == null) return '—';
  const m = Math.round(sec / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

/** Distances cumulées (km) le long des points simplifiés. */
export function cumKm(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + hav(pts[i - 1], pts[i]) / 1000);
  return c;
}

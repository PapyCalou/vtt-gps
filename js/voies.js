// Kilomètres d'un tracé par type de voie : DFCI, single, route, autres chemins, d'après la BD TOPO de l'IGN.
// Toutes les voies sont lues par petits carreaux de 0,02° (environ 2 km), le long du tracé seulement ; seul le résultat est gardé sur l'appareil.

import { hav } from './geo.js';
import { resample } from './segments.js';
import { dfciOf, loadFor } from './dfci.js';
import * as db from './db.js';

export const WAYS = [['single', 'Single'], ['dfci', 'DFCI'], ['route', 'Route'], ['autre', 'Autres chemins'], ['?', 'Hors carte']];

const WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:troncon_de_route&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=5000&PROPERTYNAME=geometrie,nature&CQL_FILTER=';
const N = 50, EDGE = 0.0003, MAX = 400;       // carreaux par degré, marge, et nombre de carreaux au plus (au-delà, le tracé est trop long)
const KY = 110540, CLAT = 0.00025, CLON = 0.00035;
const STEP = 20, FAR = 25;                     // un point tous les 20 m ; au-delà de 25 m, la voie n'est pas celle du tracé
const LOST = 2.4, SWITCH = 3;                  // coût d'un point hors carte (en dizaines de mètres), et d'un changement de type de voie
const KINDS = ['single', 'route', 'autre', '?'];

/** Type de voie d'après la « nature » de l'IGN. */
export const kindOf = nature => /^(sentier|escalier)/i.test(nature) ? 'single' : /^(chemin|route empierrée)/i.test(nature) ? 'autre' : 'route';

const cells = new Map(), done = new Map();     // done : carreau -> promesse de chargement
const inFrance = (lat, lon) => lat > 41.3 && lat < 51.2 && lon > -5.3 && lon < 9.7;

async function fetchTile(key) {
  const [y, x] = key.split(',').map(Number), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const box = [y / N - EDGE, x / N - EDGE, (y + 1) / N + EDGE, (x + 1) / N + EDGE].map(v => v.toFixed(5)).join(',');
    const r = await fetch(WFS + encodeURIComponent(`BBOX(geometrie,${box})`), { signal: ctl.signal });
    if (!r.ok) throw new Error('IGN ' + r.status);
    for (const f of (await r.json()).features) {
      const kind = kindOf(f.properties.nature || ''), g = f.geometry;
      for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) for (const p of resample(line.map(c => [c[1], c[0]]), 10)) {
        const k = Math.floor(p[0] / CLAT) + ',' + Math.floor(p[1] / CLON);
        (cells.get(k) || cells.set(k, []).get(k)).push([p[0], p[1], p[2], p[3], kind]);
      }
    }
  } finally { clearTimeout(timer); }
}

/** Distance (m) à la voie la plus proche de chaque type qui va dans la même direction. */
function around([lat, lon, dx, dy]) {
  const gy = Math.floor(lat / CLAT), gx = Math.floor(lon / CLON), kx = 111320 * Math.cos(lat * Math.PI / 180), out = {};
  for (let y = gy - 1; y <= gy + 1; y++) for (let x = gx - 1; x <= gx + 1; x++) for (const c of cells.get(y + ',' + x) || []) {
    if (Math.abs(c[2] * dx + c[3] * dy) < 0.6) continue;
    const d = Math.hypot((c[0] - lat) * KY, (c[1] - lon) * kx);
    if (d <= FAR && !(out[c[4]] <= d)) out[c[4]] = d;
  }
  return out;
}

/**
 * Type de voie de chaque point, en tenant compte de ses voisins : le GPS saute parfois sur la voie d'à côté,
 * mais on ne change pas de chemin tous les 20 m. On garde la suite de types la moins coûteuse (écart à la voie et changements).
 */
function label(steps) {
  let cost = KINDS.map(() => 0); const from = [];
  for (const s of steps) {
    const near = around(s), low = Math.min(...cost), best = cost.indexOf(low), prev = [];
    cost = KINDS.map((k, i) => {
      const stay = cost[i] <= low + SWITCH; prev.push(stay ? i : best);
      return (stay ? cost[i] : low + SWITCH) + (k === '?' ? LOST : near[k] != null ? near[k] / 10 : 20);
    });
    from.push(prev);
  }
  let k = cost.indexOf(Math.min(...cost)); const out = [];
  for (let i = steps.length - 1; i >= 0; i--) { out[i] = KINDS[k]; k = from[i][k]; }
  return out;
}

const sigOf = pts => { let km = 0; for (let i = 1; i < pts.length; i++) km += hav(pts[i - 1], pts[i]); return `1:${pts.length}:${Math.round(km)}:${pts[0][0]}:${pts[0][1]}`; };
const known = new WeakMap();

/**
 * { single, dfci, route, autre, '?' } en km, ou null si le tracé est hors de France ou trop long ; lève une erreur si l'IGN ne répond pas.
 * id : sous ce nom, le résultat reste sur l'appareil et se relit sans réseau.
 */
export async function waysOn(pts, id) {
  if (known.has(pts)) return known.get(pts);
  const sig = sigOf(pts), kept = await db.getKV('voies:' + id).catch(() => null);
  if (kept?.sig === sig) { known.set(pts, kept.km); return kept.km; }
  const steps = resample(pts, STEP), keys = [...new Set(steps.map(s => Math.floor(s[0] * N) + ',' + Math.floor(s[1] * N)))];
  if (keys.length > MAX || !steps.every(s => inFrance(s[0], s[1]))) { known.set(pts, null); return null; }
  if (!await loadFor(pts)) throw new Error('IGN');
  const todo = [...keys], next = async () => {
    for (let k; (k = todo.shift());) {
      if (!done.has(k)) { const p = fetchTile(k); done.set(k, p); p.catch(() => done.delete(k)); }
      await done.get(k);
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  const runs = dfciOf(pts).runs, labels = label(steps), km = Object.fromEntries(WAYS.map(([k]) => [k, 0])); let at = 0;
  steps.forEach((s, i) => {
    const mid = at + s[4] / 2000; at += s[4] / 1000;
    km[runs.some(r => mid >= r.a && mid <= r.b) ? 'dfci' : labels[i]] += s[4] / 1000;
  });
  known.set(pts, km); await db.setKV('voies:' + id, { sig, km }).catch(() => {});
  return km;
}

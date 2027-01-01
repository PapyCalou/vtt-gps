// Pistes DFCI (défense de la forêt contre les incendies), d'après la BD TOPO de l'IGN, qui les signale une par une.
// La France est lue par carreaux de 0,1° (environ 8 × 11 km), gardés sur l'appareil : les pistes restent visibles sans réseau.

import { cumKm } from './geo.js';
import { resample, slice } from './segments.js';
import * as db from './db.js';

const WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:troncon_de_route&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=5000&PROPERTYNAME=geometrie&CQL_FILTER=';
const KEEP = 180 * 864e5;                     // un carreau est redemandé au bout de six mois
const RETRY = 60000;                          // après un échec, pas de nouvel essai avant une minute
const KY = 110540, CLAT = 0.00025, CLON = 0.00035;
const kxAt = lat => 111320 * Math.cos(lat * Math.PI / 180);

const STEP = 20, NEAR = 20;                   // un point tous les 20 m, à moins de 20 m d'une piste et dans la même direction
const GAP = 60, RUN = 100, MEAN = 14;         // trous comblés, longueur minimale et écart moyen : croiser une piste ou longer un sentier voisin ne compte pas

const tiles = new Map();                      // carreau -> lignes [[lat, lon]], une fois chargé
const cells = new Map(), pending = new Map(), failed = new Map();

const inFrance = (y, x) => y >= 413 && y <= 511 && x >= -52 && x <= 96;
const keyOf = (lat, lon) => { const y = Math.floor(lat * 10), x = Math.floor(lon * 10); return inFrance(y, x) ? y + ',' + x : null; };

/** Carreaux traversés par un tracé. */
function tilesOf(pts) {
  const out = new Set();
  for (const r of resample(pts, 500)) out.add(keyOf(r[0], r[1]));
  for (const p of pts) out.add(keyOf(p[0], p[1]));
  out.delete(null); return [...out];
}

/** Carreaux d'une partie de carte { s, w, n, e }. */
export function tilesIn(b) {
  const out = [];
  for (let y = Math.floor(b.s * 10); y <= Math.floor(b.n * 10); y++) for (let x = Math.floor(b.w * 10); x <= Math.floor(b.e * 10); x++) if (inFrance(y, x)) out.push(y + ',' + x);
  return out;
}

export const linesOf = key => tiles.get(key);

/** Retire les points à moins de 3 m de la ligne droite. */
function thin(p) {
  const k = Math.cos(p[0][0] * Math.PI / 180), cut = (a, b) => {
    const dx = (p[b][1] - p[a][1]) * k, dy = p[b][0] - p[a][0], L = dx * dx + dy * dy; let m = 0, mi = 0;
    for (let i = a + 1; i < b; i++) {
      const qx = (p[i][1] - p[a][1]) * k, qy = p[i][0] - p[a][0], t = L ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / L)) : 0, d = Math.hypot(qx - t * dx, qy - t * dy) * KY;
      if (d > m) { m = d; mi = i; }
    }
    return m > 3 ? [...cut(a, mi), ...cut(mi, b).slice(1)] : [p[a], p[b]];
  };
  return cut(0, p.length - 1);
}

async function download(key) {
  const [y, x] = key.split(',').map(Number), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const box = [y / 10, x / 10, (y + 1) / 10, (x + 1) / 10].join(',');
    const r = await fetch(WFS + encodeURIComponent(`piste_dfci = true AND BBOX(geometrie,${box})`), { signal: ctl.signal });
    if (!r.ok) throw new Error('IGN ' + r.status);
    return (await r.json()).features.flatMap(f => f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates)
      .filter(c => c.length > 1).map(c => thin(c.map(p => [+p[1].toFixed(5), +p[0].toFixed(5)])));
  } finally { clearTimeout(timer); }
}

async function loadTile(key) {
  const kept = await db.getKV('dfci:' + key).catch(() => null); let lines = kept?.lines;
  if (!kept || Date.now() - kept.at > KEEP) {
    try { lines = await download(key); await db.setKV('dfci:' + key, { at: Date.now(), lines }).catch(() => {}); }
    catch (e) { if (!kept) throw e; }          // sans réseau, l'ancien carreau reste bon
  }
  for (const l of lines) for (const r of resample(l, 10)) {
    const k = Math.floor(r[0] / CLAT) + ',' + Math.floor(r[1] / CLON);
    (cells.get(k) || cells.set(k, []).get(k)).push(r);
  }
  tiles.set(key, lines);
}

/** Charge les carreaux demandés, quatre à la fois ; renvoie vrai si tous sont là. */
export async function load(keys) {
  const todo = keys.filter(k => !tiles.has(k));
  const next = async () => {
    for (let k; (k = todo.shift());) {
      if (Date.now() - (failed.get(k) || 0) < RETRY) continue;
      if (!pending.has(k)) pending.set(k, loadTile(k).then(() => failed.delete(k), () => failed.set(k, Date.now())).finally(() => pending.delete(k)));
      await pending.get(k);
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  return keys.every(k => tiles.has(k));
}

/** Distance à la piste la plus proche qui va dans la même direction, ou null. */
function distance([lat, lon, dx, dy]) {
  const gy = Math.floor(lat / CLAT), gx = Math.floor(lon / CLON), kx = kxAt(lat); let best = null;
  for (let y = gy - 1; y <= gy + 1; y++) for (let x = gx - 1; x <= gx + 1; x++) for (const c of cells.get(y + ',' + x) || []) {
    if (Math.abs(c[2] * dx + c[3] * dy) < 0.7) continue;
    const d = Math.hypot((c[0] - lat) * KY, (c[1] - lon) * kx);
    if (d <= NEAR && (best == null || d < best)) best = d;
  }
  return best;
}

/** Portions de tracé sur une piste DFCI : { runs: [{ a, b, pts }] (km), km, share }. Les carreaux doivent être chargés. */
function match(pts) {
  const c = cumKm(pts), end = c[c.length - 1], runs = []; let at = 0, run = null;
  const close = () => { if (run && (run.b - run.a) * 1000 >= RUN && run.d / run.n <= MEAN) runs.push({ a: run.a, b: Math.min(end, run.b) }); run = null; };
  for (const r of resample(pts, STEP)) {
    const d = distance(r), a = at; at += r[4] / 1000;
    if (d == null) continue;
    if (run && (a - run.b) * 1000 > GAP) close();
    if (!run) run = { a, b: at, d: 0, n: 0 };
    run.b = at; run.d += d; run.n++;
  }
  close();
  for (const r of runs) r.pts = slice(pts, c, r.a, r.b);
  const km = runs.reduce((n, r) => n + r.b - r.a, 0);
  return { runs, km, share: end ? km / end : 0 };
}

const found = new WeakMap();
/** Pistes DFCI d'un tracé si elles sont déjà connues, sinon null : appeler alors loadFor. */
export function dfciOf(pts) {
  if (!found.has(pts)) { if (!tilesOf(pts).every(k => tiles.has(k))) return null; found.set(pts, match(pts)); }
  return found.get(pts);
}
export const loadFor = pts => load(tilesOf(pts));

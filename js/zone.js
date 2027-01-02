// Tracé dans une zone dessinée : les voies OpenStreetMap de la zone forment un graphe, et l'itinéraire y est composé sur l'appareil,
// sans jamais prendre deux fois la même voie, sauf un passage obligé (un « pont » du graphe) s'il n'existe pas d'autre chemin.

import { TYPES, hav } from './geo.js';
import { wayKind, isPaved, isStreet, resample, indexSegments, segmentsAt } from './segments.js';

export const ZONE_MIN = 3, ZONE_MAX = 6;
export const MARGIN = 400;        // l'itinéraire peut sortir de la zone d'autant de mètres, si cela aide
export const AREA_MAX = 150;      // km² : au-delà, trop de voies à télécharger et à calculer sur un téléphone
const KY = 110540, kxAt = lat => 111320 * Math.cos(lat * Math.PI / 180);

/* ---------- La zone ---------- */

const side = (a, b, c) => (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
const cross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
const middle = z => [0, 1].map(k => z.reduce((n, p) => n + p[k], 0) / z.length);

/** Contour de la zone : l'ordre des points touchés, ou l'ordre autour du centre si les côtés se croisaient. */
export function outline(z) {
  const n = z.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if ((i || j < n - 1) && cross(z[i], z[i + 1], z[j], z[(j + 1) % n])) {
    const c = middle(z), k = kxAt(c[0]) / KY, at = p => Math.atan2(p[0] - c[0], (p[1] - c[1]) * k);
    return [...z].sort((a, b) => at(a) - at(b));
  }
  return z;
}

export function areaKm2(z) {
  const kx = kxAt(z[0][0]); let s = 0;
  z.forEach((p, i) => { const q = z[(i + 1) % z.length]; s += (p[1] - z[0][1]) * (q[0] - z[0][0]) - (q[1] - z[0][1]) * (p[0] - z[0][0]); });
  return Math.abs(s) / 2 * kx * KY / 1e6;
}

/** Distance en mètres entre p et la zone : 0 à l'intérieur. */
export function offZone(z, p) {
  const kx = kxAt(p[0]); let inside = false, best = Infinity;
  for (let i = 0, j = z.length - 1; i < z.length; j = i++) {
    const a = z[i], b = z[j];
    if ((a[0] > p[0]) !== (b[0] > p[0]) && p[1] < (b[1] - a[1]) * (p[0] - a[0]) / (b[0] - a[0]) + a[1]) inside = !inside;
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * KY, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * KY;
    const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + f * dx, ay + f * dy));
  }
  return inside ? 0 : best;
}

/** Zone couvrant des points de passage et leurs abords, à `m` mètres autour de chacun. */
export function zoneAround(pts, m) {
  const all = pts.flatMap(p => Array.from({ length: 8 }, (_, k) => [p[0] + Math.sin(k * Math.PI / 4) * m / KY, p[1] + Math.cos(k * Math.PI / 4) * m / kxAt(p[0])])).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const half = l => { const h = []; for (const p of l) { while (h.length > 1 && side(h[h.length - 2], h[h.length - 1], p) >= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(all), ...half([...all].reverse())];
}

/** Demande Overpass : toutes les voies de la zone et de ses abords, avec leurs points. */
export function zoneQuery(z) {
  const c = middle(z), wide = z.map(p => { const f = 1 + MARGIN * 1.5 / Math.max(50, hav(c, p)); return [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]; });
  return `[out:json][timeout:25];way[highway][highway!~"^(motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway|steps|platform|corridor|elevator|bus_guideway)$"][area!=yes](poly:"${wide.map(p => p[0].toFixed(5) + ' ' + p[1].toFixed(5)).join(' ')}");out body geom;`;
}

/* ---------- Les voies ---------- */

// Intérêt d'une voie, de 0 (à fuir) à 1, selon la pratique : [single, piste, petite route, départementale, nationale], sur terre puis goudronnée.
const WORTH = {
  vtt:    [[1, 0.8, 0.6, 0.3, 0.1],   [0.5, 0.3, 0.06, 0.02, 0]],
  gravel: [[0.55, 1, 0.9, 0.5, 0.1],  [0.4, 0.7, 0.45, 0.15, 0]],
  route:  [[null, null, null, null, null], [0.1, 0.5, 0.9, 0.8, 0.3]],
  rando:  [[1, 0.75, 0.5, 0.1, 0],    [0.5, 0.35, 0.12, 0.02, 0]],
  marche: [[0.7, 0.8, 0.8, 0.3, 0.05], [0.9, 0.9, 0.7, 0.25, 0.05]],
  trail:  [[1, 0.7, 0.3, 0.05, 0],    [0.4, 0.25, 0.04, 0.01, 0]],
  course: [[0.7, 0.8, 0.8, 0.3, 0.05], [0.9, 0.9, 0.7, 0.25, 0.05]],
};
const KINDS = ['single', 'dfci', 'petite', 'dep', 'nat'];

/** Ce que vaut une voie pour la pratique : { w, kind, road, street, one } ; null si elle est interdite ou impraticable. */
export function wayOf(tags, type) {
  const { bike } = TYPES[type], own = bike ? tags.bicycle : tags.foot, h = tags.highway, text = Object.entries(tags).map(([k, v]) => `${k}=${v}`).join(' ');
  if (/^(no|private)$/.test(own) || (!own && [tags.access, bike && tags.vehicle].some(v => /^(no|private)$/.test(v)))) return null;
  if (bike && (/^(sidewalk|crossing)$/.test(tags.footway) || (h === 'pedestrian' && own !== 'yes'))) return null;
  if (+(tags['mtb:scale'] || 0)?.toString()[0] >= 4 && bike) return null;
  if (/alpine/.test(tags.sac_scale) || (bike && /demanding/.test(tags.sac_scale))) return null;
  const kind = wayKind(text), road = isPaved(text), street = isStreet(text); let w = WORTH[type][+road][KINDS.indexOf(kind)];
  if (w == null) return null;
  if (own === 'dismount') w *= 0.2;
  if (bike && /^3/.test(tags['mtb:scale'])) w *= 0.5;
  if (/^(no|horrible)$/.test(tags.trail_visibility)) w *= 0.4;
  const oneway = bike && tags['oneway:bicycle'] !== 'no' ? (tags.oneway === '-1' ? -1 : /^(yes|true|1)$/.test(tags.oneway) || tags.junction === 'roundabout' ? 1 : 0) : 0;
  return { w, kind, road, street, one: oneway };
}

/** Traces connues, en mailles de 25 m : on y retrouve si un point a déjà été roulé. */
export function riddenCells(tracks, z) {
  const cells = new Set(), [s, n] = [Math.min, Math.max].map(f => f(...z.map(p => p[0]))), [w, e] = [Math.min, Math.max].map(f => f(...z.map(p => p[1])));
  for (const t of tracks) for (let i = 1; i < t.pts.length; i++) {
    const a = t.pts[i - 1], b = t.pts[i];
    if (Math.max(a[0], b[0]) < s - 0.01 || Math.min(a[0], b[0]) > n + 0.01 || Math.max(a[1], b[1]) < w - 0.01 || Math.min(a[1], b[1]) > e + 0.01) continue;
    for (const r of resample([a, b], 12)) cells.add(Math.floor(r[0] / 0.00022) + ',' + Math.floor(r[1] / 0.0003));
  }
  return cells;
}
export const isRidden = (cells, r) => {
  const y = Math.floor(r[0] / 0.00022), x = Math.floor(r[1] / 0.0003);
  for (let a = y - 1; a <= y + 1; a++) for (let b = x - 1; b <= x + 1; b++) if (cells.has(a + ',' + b)) return true;
  return false;
};

/**
 * Graphe des voies de la zone, réduit à sa plus grande partie d'un seul tenant.
 * spots : points [lat, lon] à transformer en carrefours (départs possibles). Renvoie { nodes: [[lat, lon]], adj, edges, at } ;
 * at[i] : carrefour du i-ème point, ou -1 s'il est loin de tout.
 */
export function buildZone(elements, z, type, spots = []) {
  const ways = [], place = new Map(), near = new Map();
  for (const el of elements) {
    const way = el.type === 'way' && el.geometry && el.nodes && wayOf(el.tags || {}, type); if (!way) continue;
    let run = [];
    const flush = () => { if (run.length > 1) ways.push({ way, ids: run }); run = []; };
    el.nodes.forEach((id, i) => {
      const g = el.geometry[i]; if (!g) return flush();
      if (!place.has(id)) { const p = [g.lat, g.lon]; place.set(id, p); near.set(id, offZone(z, p)); }
      if (near.get(id) > MARGIN) return flush();
      run.push(id);
    });
    flush();
  }
  // La plus grande partie d'un seul tenant, mesurée en mètres de voies intéressantes dans la zone.
  const up = new Map(), root = id => { let r = id; while (up.has(r)) r = up.get(r); while (up.has(id)) { const n = up.get(id); up.set(id, r); id = n; } return r; };
  for (const { ids } of ways) for (let i = 1; i < ids.length; i++) { const a = root(ids[0]), b = root(ids[i]); if (a !== b) up.set(b, a); }
  const sum = new Map();
  for (const { way, ids } of ways) { let d = 0; for (let i = 1; i < ids.length; i++) if (!near.get(ids[i])) d += hav(place.get(ids[i - 1]), place.get(ids[i])); const r = root(ids[0]); sum.set(r, (sum.get(r) || 0) + d * way.w); }
  const main = [...sum].sort((a, b) => b[1] - a[1])[0]?.[0], kept = ways.filter(w => root(w.ids[0]) === main);
  const times = new Map();
  for (const { ids } of kept) ids.forEach((id, i) => times.set(id, (times.get(id) || 0) + (i && i < ids.length - 1 ? 1 : 2)));
  const spotIds = spots.map(p => { let best = null, bd = 3000; for (const id of times.keys()) { const d = hav(p, place.get(id)); if (d < bd) { bd = d; best = id; } } if (best != null) times.set(best, 2); return best; });
  const index = new Map(), nodes = [], adj = [], edges = [];
  const node = id => { if (!index.has(id)) { index.set(id, nodes.length); nodes.push(place.get(id)); adj.push([]); } return index.get(id); };
  const add = (way, ids) => {
    const pts = ids.map(id => place.get(id)), a = node(ids[0]), b = node(ids[ids.length - 1]); let len = 0, out = 0;
    for (let i = 1; i < pts.length; i++) { const d = hav(pts[i - 1], pts[i]); len += d; if (near.get(ids[i])) out += d; }
    if (!len) return;
    adj[a].push(edges.length); if (b !== a) adj[b].push(edges.length);
    edges.push({ a, b, len, out, pts, ...way, ok: [way.one >= 0, way.one <= 0], up: [0, 0], val: [way.w, way.w], like: [0, 0], ridden: 0, bridge: false });
  };
  for (const { way, ids } of kept) {
    let from = 0;
    for (let i = 1; i < ids.length; i++) if (times.get(ids[i]) > 1) {
      const part = ids.slice(from, i + 1); from = i;
      // Une voie qui revient à son point de départ est coupée en deux, sinon elle serait invisible pour le calcul du plus court chemin.
      if (part[0] === part[part.length - 1]) { const m = part.length >> 1; if (m) { add(way, part.slice(0, m + 1)); add(way, part.slice(m)); } } else add(way, part);
    }
  }
  const g = { nodes, adj, edges, at: spotIds.map(id => index.get(id) ?? -1) };
  markBridges(g);
  return g;
}

/** Repère les « ponts » : les voies sans lesquelles une partie du réseau serait inaccessible. */
function markBridges({ nodes, adj, edges }) {
  const order = new Int32Array(nodes.length).fill(-1), low = new Int32Array(nodes.length); let n = 0;
  for (let s = 0; s < nodes.length; s++) {
    if (order[s] >= 0) continue;
    const stack = [[s, -1, 0]]; order[s] = low[s] = n++;
    while (stack.length) {
      const top = stack[stack.length - 1], [u, via] = top;
      if (top[2] < adj[u].length) {
        const k = adj[u][top[2]++]; if (k === via) continue;
        const e = edges[k], v = e.a === u ? e.b : e.a;
        if (order[v] >= 0) low[u] = Math.min(low[u], order[v]); else { order[v] = low[v] = n++; stack.push([v, k, 0]); }
      } else {
        stack.pop(); if (!stack.length) continue;
        const p = stack[stack.length - 1][0]; low[p] = Math.min(low[p], low[u]);
        if (low[u] > order[p]) edges[via].bridge = true;
      }
    }
  }
}

/** Points du graphe dont il faut l'altitude, et réception de ces altitudes (dans le même ordre, ou null). */
export const shapeOf = g => g.edges.flatMap(e => e.pts);

/**
 * Complète chaque voie, dans ses deux sens : montée, interdiction, intérêt selon les souhaits.
 * o : { heights, segs, cells, ridden: 'avoid' | 'prefer' | '', prefs: { up, down, min } ou null }
 */
export function weigh(g, { heights, segs = [], cells, ridden = '', prefs }) {
  const marks = indexSegments(segs); let h = 0;
  for (const e of g.edges) {
    e.ele = heights ? e.pts.map(() => heights[h++] ?? null) : null;
    if (e.ele?.some(v => v == null)) e.ele = null;
    if (e.ele) for (const d of [0, 1]) { const l = d ? [...e.ele].reverse() : e.ele; let ref = l[0]; for (const v of l) { if (v > ref) e.up[d] += v - ref; ref = v; } }
    const steps = resample(e.pts, 10), share = [0, 0], bad = [0, 0]; let seen = 0;
    for (const r of steps) {
      if (cells?.size && isRidden(cells, r)) seen += r[4];
      if (marks.size) for (const d of [0, 1]) for (const { mark, d: off } of segmentsAt(marks, r[0], r[1], d ? -r[2] : r[2], d ? -r[3] : r[3]).values()) {
        if (mark === 'avoid' && off <= 16) bad[d] += r[4]; else if (mark === 'like') share[d] += r[4];
      }
    }
    e.ridden = Math.min(1, seen / e.len); e.bad = bad;
    for (const d of [0, 1]) {
      if (bad[d] >= 50 || bad[d] > Math.max(12, e.len * 0.5)) e.ok[d] = false;
      e.like[d] = Math.min(1, share[d] / e.len);
      let v = e.w;
      if (prefs && e.ele) {
        const rise = (e.ele[e.ele.length - 1] - e.ele[0]) / e.len * 100 * (d ? -1 : 1);
        if (prefs.up && rise >= prefs.min && !e.road) v += e.kind === 'dfci' ? 0.2 : -0.6;
        if (prefs.down && rise <= -prefs.flat && !e.road) v += e.kind === 'single' ? 0.1 : -0.5;
      }
      if (ridden === 'avoid') v *= 1 - 0.85 * e.ridden; else if (ridden === 'prefer') v *= 0.15 + 0.85 * e.ridden;
      e.val[d] = Math.max(0, Math.min(1, v)) + 0.6 * e.like[d];
    }
  }
  return g;
}

/** Départs commodes quand c'est à l'application de choisir : un carrefour entre une route et un chemin, accessible sans passage obligé. */
export function roadStarts(g) {
  const all = [], good = [];
  g.adj.forEach((l, n) => {
    const es = l.map(k => g.edges[k]), free = es.filter(e => !e.bridge && !e.out).length; if (free < 2) return;
    all.push(n); if (es.some(e => e.road && e.kind !== 'nat') && es.some(e => e.w >= 0.5)) good.push(n);
  });
  return good.length ? good : all;
}

/* ---------- L'itinéraire ---------- */

const TWICE = 12;         // surcoût d'un passage obligé repris en sens inverse
const CROSS = 400;        // surcoût, en mètres, d'un carrefour par où l'itinéraire passe déjà
const CROSSED = 0.05;     // ce que chaque croisement retire à un itinéraire

// Plus court chemin de u à v sur les voies encore libres ; renvoie [{ k, d }] (voie, sens) ou null. force : reprendre une voie déjà prise est permis, mais coûteux.
// Sans v : coût du meilleur chemin vers chaque carrefour.
function route(g, u, v, used, noise, shift, past, maxCost, force, busy) {
  if (u === v) return [];
  const { adj, edges } = g, dist = new Map([[u, 0]]), prev = new Map(), hn = [u], hd = [0], done = new Set();
  while (hn.length) {
    const n = hn[0], dn = hd[0], ln = hn.pop(), ld = hd.pop();
    if (hn.length) { let i = 0; const m = hn.length; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && hd[c + 1] < hd[c]) c++; if (hd[c] >= ld) break; hn[i] = hn[c]; hd[i] = hd[c]; i = c; } hn[i] = ln; hd[i] = ld; }
    if (done.has(n)) continue; done.add(n);
    if (n === v) { const out = []; let x = v; while (x !== u) { const s = prev.get(x); out.push(s); x = s.d ? edges[s.k].b : edges[s.k].a; } return out.reverse(); }
    if (dn > maxCost) break;
    for (const k of adj[n]) {
      const e = edges[k], d = e.a === n ? 0 : 1, t = d ? e.a : e.b;
      if (!e.ok[d] || done.has(t) || (used[k] && !force && (!e.bridge || used[k] > 1))) continue;
      const c = dn + e.len * (1 + 4 * (1 - Math.min(1, e.val[d])) + (past[k] ? 1.5 : 0)) * (1 + e.out / e.len) * (used[k] ? TWICE : 1) * noise[(k + shift) % noise.length] + (busy?.[t] && t !== v ? CROSS : 0);
      if (c >= (dist.get(t) ?? Infinity)) continue;
      dist.set(t, c); prev.set(t, { k, d });
      let i = hn.length; hn.push(t); hd.push(c);
      while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= c) break; hn[i] = hn[p]; hd[i] = hd[p]; i = p; } hn[i] = t; hd[i] = c;
    }
  }
  return v == null ? dist : null;
}

/** Meilleur ordre de passage par les carrefours `stops` au départ de start, avec ou sans retour : insertion, puis retouches tant qu'elles raccourcissent. */
export function orderStops(g, start, stops, closed) {
  const all = [start, ...stops], flat = [1], none = new Uint8Array(g.edges.length);
  const cost = all.map(u => { const d = route(g, u, null, none, flat, 0, none, Infinity); return all.map(v => d.get(v) ?? 1e7); });
  const total = l => { let n = 0, a = 0; for (const b of l) { n += cost[a][b]; a = b; } return closed ? n + cost[a][0] : n; };
  let list = [];
  for (const k of stops.map((_, n) => n + 1).sort((a, b) => cost[0][b] - cost[0][a])) {
    let best = null; for (let i = 0; i <= list.length; i++) { const l = [...list.slice(0, i), k, ...list.slice(i)], t = total(l); if (!best || t < best.t) best = { l, t }; } list = best.l;
  }
  for (let better = true, turns = 0; better && turns < 50; turns++) {
    better = false; const now = total(list); let best = { t: now - 1 };
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j <= list.length; j++) {
      const part = list.slice(i, j), rest = [...list.slice(0, i), ...list.slice(j)], turned = [...list.slice(0, i), ...[...part].reverse(), ...list.slice(j)];
      const tries = [turned]; if (part.length <= 3) for (let k = 0; k <= rest.length; k++) tries.push([...rest.slice(0, k), ...part, ...rest.slice(k)]);
      for (const l of tries) { const t = total(l); if (t < best.t) best = { l, t }; }
    }
    if (best.l) { list = best.l; better = true; }
  }
  return list.map(k => stops[k - 1]);
}

/** Premier itinéraire par les carrefours donnés, dans cet ordre ; null si l'un d'eux est hors d'atteinte. */
export function through(g, start, stops, closed) {
  const used = new Uint8Array(g.edges.length), none = new Uint8Array(g.edges.length), walk = []; let u = start;
  for (const v of closed ? [...stops, start] : stops) {
    const part = route(g, u, v, used, [1], 0, none, Infinity) || route(g, u, v, used, [1], 0, none, Infinity, true); if (!part) return null;
    for (const s of part) used[s.k]++; walk.push(...part); u = v;
  }
  return walk;
}

/**
 * Compose un itinéraire au départ du carrefour `start`, par retouches successives : une portion est retirée, puis refaite par des voies encore libres.
 * o : { closed, ratio(km, dplus), past (voies des propositions précédentes), ms (temps de calcul), tick(part),
 *       seed (itinéraire de départ), stops (carrefours obligatoires), ordered (à prendre dans cet ordre), short (rester au plus court : ratio ne sert pas) }
 * Renvoie { steps: [{ k, d }], km, dplus, ratio, twice } ou null.
 */
export async function compose(g, start, { closed = true, ratio, past = new Uint8Array(g.edges.length), ms = 2500, rounds = 9000, tick = () => {}, seed = null, stops = [], ordered = false, short = false }) {
  const { edges, nodes } = g, used = new Uint8Array(edges.length), busy = new Uint16Array(nodes.length), noise = Float32Array.from({ length: 997 }, () => 0.6 + Math.random() * 0.8);
  const wanted = new Set(stops), base = seed ? seed.reduce((n, s) => n + edges[s.k].len, 0) || 1 : 1;
  let walk = seed ? seed.slice() : [], cur, best = null, bestWalk = walk; 
  const take = (s, n) => { used[s.k] += n; busy[edges[s.k].a] += n; busy[edges[s.k].b] += n; };
  for (const s of walk) take(s, 1);
  const score = w => {
    let len = 0, val = 0, up = 0, out = 0, twice = 0, old = 0, again = 0; const seen = new Set(), at = new Set([start]); let next = ordered && stops[0] === start ? 1 : 0;
    for (const { k, d } of w) {
      const e = edges[k], t = d ? e.a : e.b; len += e.len; up += e.up[d];
      const back = seen.has(k); if (back) twice += e.len; else { seen.add(k); val += e.len * e.val[d]; }
      out += e.out; if (past[k]) old += e.len;
      if (!at.has(t)) at.add(t); else if (!back && t !== start) again++;
      if (ordered) while (next < stops.length && stops[next] === t) next++;
    }
    if (!len) return { s: 9, len, up, twice, r: 0 };
    const r = ratio(len / 1000, up); let missed = 0; if (ordered) missed = stops.length - next; else for (const n of wanted) if (!at.has(n)) missed++;
    return { s: missed * 5 + (short ? len / base * 1.5 : Math.max(0, Math.abs(r - 1) - 0.03) * 2) + (1 - val / len) * 1.4 + twice / len * 4 + out / len * 1.5 + old / len * 0.7 + again * CROSSED, len, up, twice, r, again };
  };
  cur = score(walk); best = cur;
  // Une voie au hasard, plutôt intéressante et pas trop loin, par où faire passer la portion refaite.
  const pool = edges.map((e, k) => k).filter(k => (edges[k].ok[0] || edges[k].ok[1]) && !edges[k].bridge);
  if (!pool.length) return null;
  const pick = (p, reach) => {
    let b = -1, bv = -1;
    for (let n = 0; n < 12; n++) {
      const k = pool[Math.floor(Math.random() * pool.length)], e = edges[k]; if (used[k] || hav(p, nodes[e.a]) > reach) continue;
      const v = Math.max(e.ok[0] ? e.val[0] : 0, e.ok[1] ? e.val[1] : 0) * (past[k] ? 0.3 : 1) * (e.out ? 0.6 : 1) * Math.min(1, e.len / 150) * (0.5 + Math.random());
      if (v > bv) { bv = v; b = k; }
    }
    return b;
  };
  const t0 = Date.now(); let pause = t0;
  for (let n = 0; n < rounds; n++) {
    const now = Date.now(), part = Math.max((now - t0) / ms, n / rounds); if (part >= 1) break;
    if (now - pause > 40) { tick(part); await new Promise(r => setTimeout(r, 0)); pause = Date.now(); }
    const size = walk.length, at = i => i ? (walk[i - 1].d ? edges[walk[i - 1].k].a : edges[walk[i - 1].k].b) : start;
    const i = Math.floor(Math.random() * (size + 1)), tail = !closed && (Math.random() < 0.3 || !size);
    const j = tail ? size : Math.min(size, i + Math.floor(Math.random() ** 2 * (size * 0.5 + 1)));
    const u = at(i), v = at(j), cut = walk.slice(i, j); for (const s of cut) take(s, -1);
    const undo = add => { for (const s of add) take(s, -1); for (const s of cut) take(s, 1); };
    const shift = Math.floor(Math.random() * 997), reach = Math.max(400, Math.random() * 3000), mid = []; let ok = true;
    if (tail || u === v || Math.random() < 0.7) {
      const k = pick(nodes[u], reach);
      if (k < 0) ok = false; else {
        const e = edges[k], d = e.ok[0] && (!e.ok[1] || (e.val[0] - e.val[1] + (Math.random() - 0.5) * 0.4) > 0) ? 0 : 1, a = route(g, u, d ? e.b : e.a, used, noise, shift, past, 25000, false, busy);
        if (!a || a.some(s => s.k === k)) ok = false; else { mid.push(...a, { k, d }); for (const s of mid) take(s, 1); }
      }
    }
    if (ok && !tail) { const from = mid.length ? (mid[mid.length - 1].d ? edges[mid[mid.length - 1].k].a : edges[mid[mid.length - 1].k].b) : u, b = route(g, from, v, used, noise, shift, past, 40000, false, busy); if (b) { mid.push(...b); for (const s of b) take(s, 1); } else ok = false; }
    if (!ok) { undo(mid); continue; }
    const next = [...walk.slice(0, i), ...mid, ...walk.slice(j)], sc = score(next), heat = 0.06 * (1 - part) ** 2 + 0.0005;
    if (sc.s <= cur.s || Math.random() < Math.exp((cur.s - sc.s) / heat)) { walk = next; cur = sc; if (sc.s < best.s) { best = sc; bestWalk = next; } } else undo(mid);
  }
  return bestWalk.length ? { steps: bestWalk, km: best.len / 1000, dplus: best.up, ratio: best.r, twice: best.twice / best.len, crossed: best.again } : null;
}

/** Points de l'itinéraire, comme ceux du calculateur de sentiers : [[lat, lon, altitude ou null, { town, road, street, kind }]]. */
export function coordsOf(g, steps) {
  const out = [];
  for (const { k, d } of steps) {
    const e = g.edges[k], about = { town: false, road: e.road, street: e.street, kind: e.kind }, n = e.pts.length;
    for (let i = out.length ? 1 : 0; i < n; i++) { const j = d ? n - 1 - i : i; out.push([e.pts[j][0], e.pts[j][1], e.ele ? e.ele[j] : null, about]); }
  }
  return out;
}

/** Mètres hors de la zone et part déjà roulée d'un itinéraire. */
export function sharesOf(g, steps) {
  let out = 0, ridden = 0, len = 0;
  for (const { k } of steps) { const e = g.edges[k]; out += e.out; ridden += e.ridden * e.len; len += e.len; }
  return { out, ridden: len ? ridden / len : 0 };
}

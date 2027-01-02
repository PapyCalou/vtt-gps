// Tracé point par point : les voies d'OpenStreetMap des environs sont lues une fois, puis chaque bout de chemin est calculé sur l'appareil, tout de suite.
// Contrairement au graphe de js/zone.js, réduit aux carrefours, on peut ici partir et arriver n'importe où le long d'un chemin.

import { hav } from './geo.js';
import { wayOf } from './zone.js';
import { indexSegments, segmentsAt, resample, markOf } from './segments.js';

const KY = 110540, kxAt = lat => 111320 * Math.cos(lat * Math.PI / 180);
const TY = 0.04, TX = 0.05;      // carreaux de 4,4 km sur 4 km environ
const GY = 0.002, GX = 0.0025;   // mailles où l'on cherche le chemin touché
const BOX = '[highway][highway!~"^(motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway|steps|platform|corridor|elevator|bus_guideway)$"][area!=yes]';
export const LEG_MAX = 12000;    // mètres entre deux points : au-delà, trop de voies à lire d'un coup
export const SNAP_MAX = 300;     // un point plus loin que cela de tout chemin est refusé
const DETOUR = 1.5;              // une voie sans intérêt pour la pratique compte 1 + DETOUR fois sa longueur
const LIKED = 0.8;               // un segment favori compte un peu moins que sa longueur
const AGAIN = 3;                 // reprendre un chemin déjà pris coûte trois fois plus, quand on ferme une boucle
const ISLAND = 1000;             // mètres : un réseau plus court, coupé du reste, ne mène nulle part

/** Carreaux à lire pour aller de a à b, abords compris. */
export function tilesFor(a, b) {
  const m = Math.max(700, hav(a, b) * 0.25), y = m / KY, x = m / kxAt(a[0]), out = [];
  const [s, n, w, e] = [Math.min(a[0], b[0]) - y, Math.max(a[0], b[0]) + y, Math.min(a[1], b[1]) - x, Math.max(a[1], b[1]) + x];
  for (let i = Math.floor(s / TY); i <= Math.floor(n / TY); i++) for (let j = Math.floor(w / TX); j <= Math.floor(e / TX); j++) out.push(i + ',' + j);
  return out;
}
export const tilesQuery = keys => `[out:json][timeout:25];(${keys.map(k => { const [i, j] = k.split(',').map(Number); return `way${BOX}(${[i * TY, j * TX, (i + 1) * TY, (j + 1) * TX].map(v => v.toFixed(3)).join(',')});`; }).join('')});out body geom;`;

/** Réseau complet des voies praticables, point par point. segs : segments marqués de la pratique. */
export function buildPaths(elements, type, segs = []) {
  const index = new Map(), lat = [], lon = [], adj = [], edges = [], cells = new Map(), up = [], seen = new Set();
  const root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const node = (id, g) => { let i = index.get(id); if (i == null) { i = lat.length; index.set(id, i); lat.push(g.lat); lon.push(g.lon); adj.push([]); up.push(i); } return i; };
  const chains = [], marks = indexSegments(segs.filter(s => ['avoid', 'like'].some(m => markOf(s, false) === m || markOf(s, true) === m)));
  const near = segs.map(s => [Math.min(...s.pts.map(p => p[0])) - 0.0005, Math.max(...s.pts.map(p => p[0])) + 0.0005, Math.min(...s.pts.map(p => p[1])) - 0.0007, Math.max(...s.pts.map(p => p[1])) + 0.0007]);
  for (const el of elements) {
    if (el.type !== 'way' || !el.geometry || !el.nodes || seen.has(el.id)) continue;
    seen.add(el.id);
    const way = wayOf(el.tags || {}, type); if (!way) continue;
    const mult = 1 + DETOUR * (1 - way.w), chain = []; let prev = -1;
    el.nodes.forEach((id, k) => {
      const g = el.geometry[k]; if (!g) { prev = -1; return; }
      const n = node(id, g);
      if (prev >= 0 && prev !== n) {
        const len = hav([lat[prev], lon[prev]], [g.lat, g.lon]), k2 = edges.length;
        edges.push({ a: prev, b: n, len, way, cost: [mult, mult], ok: [way.one >= 0, way.one <= 0] });
        adj[prev].push(k2); adj[n].push(k2); up[root(prev)] = root(n); chain.push(k2);
        const y0 = Math.floor(Math.min(lat[prev], g.lat) / GY), y1 = Math.floor(Math.max(lat[prev], g.lat) / GY), x0 = Math.floor(Math.min(lon[prev], g.lon) / GX), x1 = Math.floor(Math.max(lon[prev], g.lon) / GX);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const c = y + ',' + x; (cells.get(c) || cells.set(c, []).get(c)).push(k2); }
      }
      prev = n;
    });
    if (chain.length && marks.size) chains.push(chain);
  }
  // Segments interdits et favoris, dans chaque sens : mesurés d'un carrefour à l'autre, pour ne pas fermer un chemin qui ne fait que les croiser.
  for (const chain of chains) for (let i = 0; i < chain.length;) {
    let j = i + 1; while (j < chain.length && adj[edges[chain[j]].a].length < 3) j++;
    const part = chain.slice(i, j), bad = [0, 0], own = new Map(); let len = 0; i = j;
    for (const k of part) {
      const e = edges[k], A = [lat[e.a], lon[e.a]], B = [lat[e.b], lon[e.b]]; len += e.len;
      if (!near.some(([s, n, w, x]) => Math.max(A[0], B[0]) > s && Math.min(A[0], B[0]) < n && Math.max(A[1], B[1]) > w && Math.min(A[1], B[1]) < x)) continue;
      const got = { bad: [0, 0], like: [0, 0] }; own.set(k, got);
      for (const r of resample([A, B], 10)) for (const d of [0, 1]) for (const { mark, d: off } of segmentsAt(marks, r[0], r[1], d ? -r[2] : r[2], d ? -r[3] : r[3]).values()) {
        if (mark === 'avoid' && off <= 16) { got.bad[d] += r[4]; bad[d] += r[4]; } else if (mark === 'like') got.like[d] += r[4];
      }
    }
    for (const [k, got] of own) for (const d of [0, 1]) {
      const e = edges[k];
      if (got.bad[d] > e.len * 0.5 && (bad[d] >= 50 || bad[d] > Math.max(12, len * 0.5))) e.ok[d] = false;
      if (got.like[d] > e.len * 0.5) e.cost[d] = LIKED;
    }
  }
  const size = new Map(); for (const e of edges) { const r = root(e.a); size.set(r, (size.get(r) || 0) + e.len); }
  return { lat, lon, adj, edges, cells, big: k => size.get(root(edges[k].a)) >= ISLAND };
}

/** Endroits du réseau les plus proches de p : [{ k (voie), f (part parcourue), d (mètres), p }], le plus proche d'abord ; vide s'il n'y a rien à SNAP_MAX mètres. */
export function snap(g, p) {
  const kx = kxAt(p[0]), y = Math.floor(p[0] / GY), x = Math.floor(p[1] / GX), out = new Map();
  for (let a = y - 2; a <= y + 2; a++) for (let b = x - 2; b <= x + 2; b++) for (const k of g.cells.get(a + ',' + b) || []) {
    if (out.has(k) || !g.big(k)) continue;
    const e = g.edges[k], ax = (g.lon[e.a] - p[1]) * kx, ay = (g.lat[e.a] - p[0]) * KY, dx = (g.lon[e.b] - g.lon[e.a]) * kx, dy = (g.lat[e.b] - g.lat[e.a]) * KY;
    const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + f * dx, ay + f * dy);
    if (d <= SNAP_MAX) out.set(k, { k, f, d, p: [g.lat[e.a] + (g.lat[e.b] - g.lat[e.a]) * f, g.lon[e.a] + (g.lon[e.b] - g.lon[e.a]) * f] });
  }
  return [...out.values()].sort((a, b) => a.d - b.d);
}

// Nom d'un bout de voie, le même quand le réseau est relu.
const keyOf = (g, e) => [g.lat[e.a], g.lon[e.a], g.lat[e.b], g.lon[e.b]].map(v => v.toFixed(6)).join();
/** Voies suivies par une trace existante, à 15 mètres près : c'est elles qu'un autre chemin doit quitter. */
export function keysAlong(g, line) {
  const keys = new Set(); for (const r of resample(line, 15)) for (const s of snap(g, r)) { if (s.d > 15) break; keys.add(keyOf(g, g.edges[s.k])); }
  return keys;
}

/**
 * Meilleur chemin de a à b. used : chemins déjà pris, à éviter s'il y en a d'autres.
 * Renvoie { pts: [[lat, lon, null, { town, road, street, kind }]], from, to, keys } ; 'a' ou 'b' si ce point est loin de tout chemin ; null s'ils ne sont pas reliés.
 */
export function pathBetween(g, a, b, used = new Set(), again = AGAIN) {
  const A = snap(g, a), B = snap(g, b); if (!A.length) return 'a'; if (!B.length) return 'b';
  // Le doigt n'est pas précis : quelques chemins voisins sont essayés, le plus proche gardant l'avantage.
  const some = l => l.filter(s => s.d < l[0].d + 15).slice(0, 8), goals = some(B), { lat, lon, adj, edges } = g, goal = goals[0].p, kx = kxAt(goal[0]);
  const price = (e, d) => e.cost[d] * (used.size && used.has(keyOf(g, e)) ? again : 1);
  const left = n => Math.max(0, Math.hypot((lon[n] - goal[1]) * kx, (lat[n] - goal[0]) * KY) - 60) * LIKED;
  const dist = new Map(), prev = new Map(), done = new Set(), heap = []; let best = null;
  const push = (n, c, from) => {
    if (c >= (dist.get(n) ?? Infinity)) return; dist.set(n, c); prev.set(n, from);
    const it = [c + left(n), n]; let i = heap.length; heap.push(it);
    while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= it[0]) break; heap[i] = heap[q]; i = q; } heap[i] = it;
  };
  const pop = () => {
    const top = heap[0], it = heap.pop(); if (!heap.length) return top;
    let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= it[0]) break; heap[i] = heap[c]; i = c; } heap[i] = it; return top;
  };
  const end = (c, s, n, from) => { if (!best || c < best.c) best = { c, s, n, from }; };
  for (const s of some(A)) {
    const e = edges[s.k], off = (s.d - A[0].d) * 3;
    if (e.ok[0]) push(e.b, off + (1 - s.f) * e.len * price(e, 0), { start: s, k: s.k });
    if (e.ok[1]) push(e.a, off + s.f * e.len * price(e, 1), { start: s, k: s.k });
    for (const t of goals) if (t.k === s.k && e.ok[t.f >= s.f ? 0 : 1]) end(off + (t.d - goals[0].d) * 3 + Math.abs(t.f - s.f) * e.len * price(e, t.f >= s.f ? 0 : 1), t, -1, s);
  }
  const last = new Map();      // carrefour -> arrivées possibles par là
  for (const t of goals) { const e = edges[t.k], off = (t.d - goals[0].d) * 3; for (const [n, d, part] of [[e.a, 0, t.f], [e.b, 1, 1 - t.f]]) if (e.ok[d]) (last.get(n) || last.set(n, []).get(n)).push({ t, c: off + part * e.len * price(e, d) }); }
  while (heap.length) {
    const [f, n] = pop(); if (best && f >= best.c) break;
    if (done.has(n)) continue; done.add(n); const c = dist.get(n);
    for (const l of last.get(n) || []) end(c + l.c, l.t, n);
    for (const k of adj[n]) { const e = edges[k], d = e.a === n ? 0 : 1, m = d ? e.a : e.b; if (e.ok[d] && !done.has(m)) push(m, c + e.len * price(e, d), { n, k }); }
  }
  if (!best) return null;
  const about = k => { const w = edges[k].way; return { town: false, road: w.road, street: w.street, kind: w.kind }; }, pts = [[...best.s.p, null, about(best.s.k)]], keys = [keyOf(g, edges[best.s.k])];
  let n = best.n, start = best.from, k = best.s.k;
  while (n >= 0) { pts.push([lat[n], lon[n], null, about(k)]); const p = prev.get(n); k = p.k; keys.push(keyOf(g, edges[k])); if (p.start) { start = p.start; n = -1; } else n = p.n; }
  pts.push([...start.p, null, about(start.k)]); pts.reverse();
  return { pts: pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]), from: start.p, to: best.s.p, keys };
}

/** Ajoute des points sur les longues lignes droites, pour que le relief y soit lu aussi. */
export function dense(pts, step = 30) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.ceil(hav(a, b) / step);
    for (let k = 1; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, null, b[3]]);
    out.push(b);
  }
  return out;
}

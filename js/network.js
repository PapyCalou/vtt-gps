// Réseau des sentiers connus : toutes les sorties d'une pratique sont fusionnées en un graphe,
// puis des boucles sont composées en enchaînant des tronçons de sorties différentes.

import { indexSegments, segmentsAt } from './segments.js';
import { bearing, turn } from './geo.js';

const CELL = 18;          // taille d'une maille en mètres : deux passages à moins de ~18 m sont le même chemin
const STEP = 15;          // pas de rééchantillonnage des traces en mètres
const AGAINST = 1.25;     // surcoût d'un tronçon pris à contresens du passage enregistré
const SMOOTH = 2;         // passes de lissage de l'altitude entre mailles voisines
const REUSE = 4;          // surcoût d'un tronçon déjà utilisé dans la boucle (pour éviter les allers-retours)
const LIKED = 0.45;       // un tronçon apprécié « coûte » moins : la boucle fait volontiers un détour pour lui
const AVOIDED = 200;      // un tronçon interdit n'est emprunté que si le contourner est bien plus long

const median = a => { a.sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * Altitude de chaque maille. L'altimètre d'une sortie peut être décalé de plusieurs dizaines de mètres, voire en panne :
 * sans correction, passer d'une trace à l'autre créerait de fausses montées et fausserait le dénivelé des boucles.
 * On recale donc les sorties les unes sur les autres et on ignore celles dont l'altitude est incohérente.
 */
function levelElevations(samples, adj) {
  const N = adj.length, ele = new Float32Array(N), shared = new Uint8Array(N), shift = samples.map(() => 0), usable = samples.map(() => true);
  const owner = new Int32Array(N).fill(-1);
  samples.forEach((s, t) => { for (const n of s.n) { if (owner[n] >= 0 && owner[n] !== t) shared[n] = 1; owner[n] = t; } });
  const settle = () => {
    const at = Array.from({ length: N }, () => []);
    samples.forEach((s, t) => { if (usable[t]) s.n.forEach((n, i) => at[n].push(s.e[i] - shift[t])); });
    for (let n = 0; n < N; n++) ele[n] = at[n].length ? median(at[n]) : NaN;
  };
  settle();
  for (let pass = 0; pass < 6; pass++) {
    samples.forEach((s, t) => {
      if (!usable[t]) return;
      const gaps = []; s.n.forEach((n, i) => { if (shared[n] && !isNaN(ele[n])) gaps.push(s.e[i] - ele[n]); });
      if (gaps.length < 20) return;
      shift[t] = median(gaps);
      if (pass > 1 && median(gaps.map(g => Math.abs(g - shift[t]))) > 15) usable[t] = false;
    });
    settle();
  }
  // Mailles sans altitude fiable : on les remplit de proche en proche depuis leurs voisines.
  const mean = (n, self) => { let sum = self ? ele[n] : 0, k = self ? 1 : 0; for (const v of adj[n].keys()) if (!isNaN(ele[v])) { sum += ele[v]; k++; } return k ? sum / k : NaN; };
  let holes = []; for (let n = 0; n < N; n++) if (isNaN(ele[n])) holes.push(n);
  while (holes.length) {
    const vals = holes.map(n => mean(n, false)), left = [];
    holes.forEach((n, i) => { if (isNaN(vals[i])) left.push(n); else ele[n] = vals[i]; });
    if (left.length === holes.length) { for (const n of left) ele[n] = 0; break; }
    holes = left;
  }
  // Léger lissage entre voisines : il efface la dérive restante d'une trace à l'autre.
  for (let pass = 0; pass < SMOOTH; pass++) ele.set(Float32Array.from(ele, (_, n) => mean(n, true)));
  return ele;
}

export function buildNetwork(tracks, segs = []) {
  if (!tracks.length) return null;
  const lat0 = tracks[0].pts[0][0], lon0 = tracks[0].pts[0][1];
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const ids = new Map(), sx = [], sy = [], cnt = [], adj = [], cell = [];
  const samples = tracks.map(() => ({ n: [], e: [] })); let cur;      // altitudes relevées par chaque sortie, maille par maille
  const node = (x, y, e) => {
    const gx = Math.round(x / CELL), gy = Math.round(y / CELL), k = gx + ',' + gy;
    let n = ids.get(k);
    if (n === undefined) { n = sx.length; ids.set(k, n); sx.push(0); sy.push(0); cnt.push(0); adj.push(new Map()); cell.push([gx, gy]); }
    sx[n] += x; sy[n] += y; cnt[n]++; cur.n.push(n); cur.e.push(e);
    return n;
  };
  const link = (u, v, ridden) => {
    if (u === v) return;
    adj[u].set(v, (adj[u].get(v) || 0) | (ridden ? 1 : 2));
    if (!adj[v].has(u)) adj[v].set(u, 0);
  };
  for (const [ti, t] of tracks.entries()) {
    let prev = -1, carry = 0; cur = samples[ti];
    for (let i = 0; i < t.pts.length; i++) {
      const p = t.pts[i], x = (p[1] - lon0) * kx, y = (p[0] - lat0) * ky;
      if (i === 0) { prev = node(x, y, p[2]); continue; }
      const q = t.pts[i - 1], qx = (q[1] - lon0) * kx, qy = (q[0] - lat0) * ky, d = Math.hypot(x - qx, y - qy);
      let at = STEP - carry;
      while (at <= d) {
        const f = at / d, n = node(qx + (x - qx) * f, qy + (y - qy) * f, q[2] + (p[2] - q[2]) * f);
        link(prev, n, true); prev = n; at += STEP;
      }
      carry = (carry + d) % STEP;
    }
  }
  const N = sx.length;
  // Raccorder les mailles voisines : deux traces qui se frôlent ou se croisent deviennent un carrefour.
  for (let u = 0; u < N; u++) {
    const [gx, gy] = cell[u];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const v = ids.get((gx + dx) + ',' + (gy + dy));
      if (v !== undefined && !adj[u].has(v)) { adj[u].set(v, 2); adj[v].set(u, 2); }
    }
  }
  const X = new Float64Array(N), Y = new Float64Array(N), ele = levelElevations(samples, adj), lat = new Float64Array(N), lon = new Float64Array(N);
  for (let n = 0; n < N; n++) { X[n] = sx[n] / cnt[n]; Y[n] = sy[n] / cnt[n]; lat[n] = lat0 + Y[n] / ky; lon[n] = lon0 + X[n] / kx; }
  let E = 0; for (const m of adj) E += m.size;
  const off = new Int32Array(N + 1), to = new Int32Array(E), from = new Int32Array(E), len = new Float32Array(E), cost = new Float32Array(E), rev = new Int32Array(E);
  const index = new Map(); let e = 0;
  for (let u = 0; u < N; u++) {
    off[u] = e;
    for (const [v, flag] of adj[u]) {
      const d = Math.hypot(X[u] - X[v], Y[u] - Y[v]);
      to[e] = v; from[e] = u; len[e] = d; cost[e] = d * (flag ? 1 : AGAINST); index.set(u * N + v, e); e++;
    }
  }
  off[N] = e;
  for (let i = 0; i < E; i++) rev[i] = index.get(to[i] * N + from[i]);
  // Segments marqués : mark vaut 1 sur un tronçon apprécié dans ce sens, 2 sur un tronçon à ne pas prendre dans ce sens ; skip : à éviter dans les deux sens.
  const mark = new Uint8Array(E), skip = new Uint8Array(N), cells = indexSegments(segs);
  if (cells.size) for (let i = 0; i < E; i++) {
    const u = from[i], v = to[i]; if (!len[i]) continue;
    const at = segmentsAt(cells, (lat[u] + lat[v]) / 2, (lon[u] + lon[v]) / 2, (X[v] - X[u]) / len[i], (Y[v] - Y[u]) / len[i]);
    for (const { mark: k } of at.values()) if (k && mark[i] !== 2) mark[i] = k === 'avoid' ? 2 : 1;
    if (mark[i] === 2) cost[i] *= AVOIDED; else if (mark[i] === 1) cost[i] *= LIKED;
  }
  for (let i = 0; i < E; i++) if (mark[i] === 2 && mark[rev[i]] === 2) skip[from[i]] = skip[to[i]] = 1;
  return { N, E, lat, lon, ele, off, to, from, len, cost, rev, mark, skip };
}

/** Nœud du réseau le plus proche de [lat, lon], avec sa distance en mètres ; skipAvoided écarte les segments à éviter dans les deux sens. */
export function nearest(net, p, skipAvoided = false) {
  const k = Math.cos(p[0] * Math.PI / 180); let best = -1, bd = Infinity;
  for (let n = 0; n < net.N; n++) {
    if (skipAvoided && net.skip[n]) continue;
    const dy = (net.lat[n] - p[0]) * 110540, dx = (net.lon[n] - p[1]) * 111320 * k, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = n; }
  }
  return { node: best, dist: Math.sqrt(bd) };
}

// dist : coût du meilleur chemin (préférences comprises) ; real : sa longueur en mètres.
function dijkstra(net, src, pen) {
  const { N, off, to, cost, len } = net, dist = new Float64Array(N).fill(Infinity), real = new Float64Array(N), prev = new Int32Array(N).fill(-1);
  const hn = [src], hd = [0]; dist[src] = 0;
  while (hn.length) {
    const u = hn[0], du = hd[0], ln = hn.pop(), ld = hd.pop();
    if (hn.length) {                                  // retirer la racine du tas
      let i = 0; const n = hn.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hd[c + 1] < hd[c]) c++; if (hd[c] >= ld) break; hn[i] = hn[c]; hd[i] = hd[c]; i = c; }
      hn[i] = ln; hd[i] = ld;
    }
    if (du > dist[u]) continue;
    for (let e = off[u]; e < off[u + 1]; e++) {
      const v = to[e], nd = du + cost[e] * (pen ? pen[e] : 1);
      if (nd < dist[v]) {
        dist[v] = nd; real[v] = real[u] + len[e]; prev[v] = e;
        let i = hn.length; hn.push(v); hd.push(nd);
        while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= nd) break; hn[i] = hn[p]; hd[i] = hd[p]; i = p; }
        hn[i] = v; hd[i] = nd;
      }
    }
  }
  return { dist, real, prev };
}

function pathEdges(net, tree, target) {
  const out = []; let n = target;
  while (tree.prev[n] >= 0) { const e = tree.prev[n]; out.push(e); n = net.from[e]; }
  return out.reverse();
}

/** Tous les chemins depuis un nœud, calculés une fois : km(dst), longueur (infinie si rien n'y mène), et to(dst), le chemin. */
export function pathsFrom(net, src) {
  const tree = dijkstra(net, src);
  return {
    km: dst => (isFinite(tree.dist[dst]) ? tree.real[dst] / 1000 : Infinity),
    to: dst => (src === dst || !isFinite(tree.dist[dst]) ? null : [src, ...pathEdges(net, tree, dst).map(e => net.to[e])].map(n => [net.lat[n], net.lon[n], net.ele[n]])),
  };
}

/** Bonus des kilomètres appréciés et malus des kilomètres mis à part, en parts de la longueur totale. */
export const markScore = (like, avoid) => avoid * 3 - Math.min(like, 0.4) * 0.8;

/**
 * Compose des boucles d'environ `meters` mètres au départ du nœud `start`, du côté `dir` (degrés depuis le nord) s'il est donné.
 * Renvoie [{ coords: [[lat, lon, ele]], length, overlap }] triées de la meilleure à la moins bonne.
 */
export function composeLoops(net, start, meters, dir = null, tries = 24) {
  // Les deux points de passage de la boucle sont pris dans un secteur de part et d'autre de la direction voulue.
  const home = [net.lat[start], net.lon[start]], side = n => dir == null || turn(bearing(home, [net.lat[n], net.lon[n]]), dir) <= 60;
  const base = dijkstra(net, start, null), cands = [];
  for (let n = 0; n < net.N; n++) if (isFinite(base.dist[n]) && base.real[n] > 0.2 * meters && base.real[n] < 0.45 * meters && side(n)) cands.push(n);
  if (!cands.length) return [];
  // Un essai sur deux vise la sortie d'un tronçon apprécié, s'il y en a à bonne distance.
  const isCand = new Uint8Array(net.N), liked = []; for (const n of cands) isCand[n] = 1;
  for (let e = 0; e < net.E; e++) if (net.mark[e] === 1 && isCand[net.to[e]]) liked.push(net.to[e]);
  const found = [];
  for (let t = 0; t < tries; t++) {
    const from = liked.length && t % 2 === 0 ? liked : cands, A = from[Math.floor(Math.random() * from.length)];
    const p1 = pathEdges(net, base, A), pen = new Float32Array(net.E).fill(1);
    const mark = es => { for (const e of es) pen[e] = pen[net.rev[e]] = REUSE; };
    let l1 = 0; for (const e of p1) l1 += net.len[e];
    mark(p1);
    const tA = dijkstra(net, A, pen), rest = meters - l1;
    let B = -1, bs = Infinity;
    for (let k = 0; k < 400; k++) {
      const n = Math.floor(Math.random() * net.N);
      if (!isFinite(tA.dist[n]) || !isFinite(base.dist[n]) || !(tA.real[n] > 0.15 * meters) || !(base.real[n] > 0.15 * meters) || !side(n)) continue;
      const s = Math.abs(tA.real[n] + base.real[n] - rest) + (net.skip[n] ? meters : 0);
      if (s < bs) { bs = s; B = n; }
    }
    if (B < 0) continue;
    const p2 = pathEdges(net, tA, B); mark(p2);
    const tB = dijkstra(net, B, pen);
    if (!isFinite(tB.dist[start])) continue;
    const edges = p1.concat(p2, pathEdges(net, tB, start)), seen = new Set(); let length = 0, twice = 0, like = 0, avoid = 0;
    for (const e of edges) {
      const u = Math.min(e, net.rev[e]); length += net.len[e];
      if (net.mark[e] === 2) avoid += net.len[e];
      if (seen.has(u)) twice += net.len[e]; else { seen.add(u); if (net.mark[e] === 1) like += net.len[e]; }
    }
    const overlap = twice / length;
    found.push({ edges, seen, length, overlap, score: Math.abs(length - meters) / meters + overlap * 1.5 + markScore(like / length, avoid / length) });
  }
  found.sort((a, b) => a.score - b.score);
  const kept = [];
  for (const f of found) {
    const similar = kept.some(k => { let c = 0; for (const u of f.seen) if (k.seen.has(u)) c++; return c / Math.min(f.seen.size, k.seen.size) > 0.7; });
    if (similar) continue;
    const coords = [[net.lat[start], net.lon[start], net.ele[start]]];
    for (const e of f.edges) { const n = net.to[e]; coords.push([net.lat[n], net.lon[n], net.ele[n]]); }
    kept.push({ ...f, coords });
    if (kept.length === 6) break;
  }
  return kept;
}

/** Avance d'environ `meters` mètres le long du réseau depuis `start`, de préférence dans le sens roulé ; renvoie le nœud atteint, et si le retour est permis. */
export function along(net, start, meters) {
  let n = start, d = 0, canReturn = true; const seen = new Set([start]);
  while (d < meters) {
    let best = -1, bc = Infinity;
    for (let e = net.off[n]; e < net.off[n + 1]; e++) {
      if (seen.has(net.to[e]) || !(net.len[e] > 0)) continue;
      const c = net.cost[e] / net.len[e] + Math.random() * 0.01;
      if (c < bc) { bc = c; best = e; }
    }
    if (best < 0) break;
    if (net.mark[net.rev[best]] === 2) canReturn = false;
    d += net.len[best]; n = net.to[best]; seen.add(n);
  }
  return { node: n, canReturn };
}

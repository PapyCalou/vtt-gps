// Aller-retour dans les boucles : repère les antennes (on va au bout d'un chemin puis on revient sur ses pas) et les retire.
// Un tronçon repris en sens inverse pour rejoindre un autre chemin reste permis.

import { hav } from './geo.js';

const DEAD_END = 0.75;      // une portion qui revient à son point de départ en étant refaite aux trois quarts n'apporte rien

const key = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);

/** Pour chaque point : numéro du tronçon qui y mène (le même dans les deux sens) et longueur de ce tronçon. */
function edgesOf(coords) {
  const ids = new Map(), node = coords.map(p => { const k = key(p); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  const edge = coords.map((_, i) => i ? Math.min(node[i], node[i - 1]) * ids.size + Math.max(node[i], node[i - 1]) : -1);
  return { node, edge, len: coords.map((p, i) => i ? hav(coords[i - 1], p) : 0) };
}

/** Part de la longueur parcourue sur un tronçon déjà emprunté (0 à 0,5 pour un simple aller-retour). */
export function overlapOf(coords) {
  const { edge, len } = edgesOf(coords), seen = new Set(); let all = 0, twice = 0;
  for (let i = 1; i < coords.length; i++) { all += len[i]; if (seen.has(edge[i])) twice += len[i]; else seen.add(edge[i]); }
  return all ? twice / all : 0;
}

/** Retire les antennes d'un tracé [[lat, lon, …]] ; keep(portion) renvoie true pour en garder une (segment apprécié, par exemple). */
export function trimSpurs(coords, keep = () => false) {
  const { node, edge, len } = edgesOf(coords), at = new Map(), out = [];
  node.forEach((n, i) => { if (at.has(n)) at.get(n).push(i); else at.set(n, [i]); });
  // Longueur de i à j, et part faite plus d'une fois entre ces deux points.
  const retraced = (i, j) => {
    const times = new Map(); let all = 0, back = 0;
    for (let k = i + 1; k <= j; k++) { all += len[k]; times.set(edge[k], (times.get(edge[k]) || 0) + 1); }
    for (let k = i + 1; k <= j; k++) if (times.get(edge[k]) > 1) back += len[k];
    return all ? back / all : 1;
  };
  for (let i = 0; i < coords.length; i++) {
    out.push(coords[i]);
    const later = at.get(node[i]);
    for (let k = later.length - 1; k >= 0 && later[k] > i; k--) {
      const j = later[k];
      if (retraced(i, j) >= DEAD_END && !keep(coords.slice(i, j + 1))) { i = j; break; }
    }
  }
  return out;
}

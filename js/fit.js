// Ce que la personne peut faire à pied aujourd'hui, d'après ses sorties passées : sert à régler la demande, à prévenir si elle est trop forte et à classer les parcours.
// La durée vient de toutes ses courses (trail et course à pied) ou de toutes ses marches (randonnée et marche), le dénivelé de la pratique choisie dès qu'elle compte trois sorties.

import { TYPES } from './geo.js';

const ROOM = 1.15, ROOM_DP = 1.25;       // marge acceptée au-delà des plus grosses sorties récentes
const START = { trail: { sec: 2700, max: 4500, dp: 200, dpMax: 400 }, course: { sec: 2700, max: 4500, dp: 50, dpMax: 150 }, rando: { sec: 5400, max: 9000, dp: 250, dpMax: 450 }, marche: { sec: 2700, max: 4500, dp: 50, dpMax: 150 } };      // prudent, tant que l'historique est vide
const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
// Plus grosse valeur, ou la deuxième dès huit sorties : une course exceptionnelle n'est pas une habitude.
const top = a => [...a].sort((x, y) => y - x)[a.length >= 8 ? 1 : 0] ?? 0;
const kin = (a, b) => !!TYPES[a] && !TYPES[a].bike && !TYPES[b].bike && !!TYPES[a].run === !!TYPES[b].run;      // courir et marcher ne se comparent pas
const sec = t => t.stats.mov, dp = t => t.stats.dplus || 0;

/**
 * state : 'new' (moins de trois sorties en tout), 'back' (reprise : moins de trois sorties en 90 jours) ou 'fit'.
 * sec, dp : sortie habituelle ; max, dpMax : à ne pas dépasser nettement ; long, high : plus grosses sorties récentes ; n : sorties sur 90 jours.
 */
export function capacity(tracks, type, now = Date.now()) {
  const since = new Date(now - 90 * 864e5).toISOString().slice(0, 10);
  const all = tracks.filter(t => kin(t.type, type) && t.stats.mov && t.date).sort((a, b) => b.date.localeCompare(a.date)), own = all.filter(t => t.type === type);
  const last = all.filter(t => t.date >= since), climbs = own.length >= 3 ? own : all, lastUp = climbs.filter(t => t.date >= since);
  const long = top(last.map(sec)), high = top(lastUp.map(dp)), seen = { n: last.length, long, high };
  if (all.length < 3) return { state: 'new', ...seen, sec: START[type].sec, dp: START[type].dp, max: Math.max(START[type].max, long * ROOM), dpMax: Math.max(START[type].dpMax, high * ROOM_DP) };
  // Dénivelé habituel : celui des dernières sorties de la pratique, ramené à la durée.
  const ref = lastUp.length >= 8 ? lastUp : climbs.slice(0, 8), rate = mid(ref.map(t => dp(t) / sec(t)));
  if (last.length < 3) {
    const was = mid(all.slice(0, 12).map(sec)), s = was * 0.7;
    return { state: 'back', ...seen, sec: s, dp: s * rate, max: Math.max(was, long * ROOM), dpMax: Math.max(was * rate * ROOM, high * ROOM_DP) };
  }
  // Au moins huit sorties pour juger de l'habitude : deux ou trois sorties d'un stage ne suffisent pas.
  const s = Math.min(mid((last.length >= 8 ? last : all.slice(0, 8)).map(sec)), long);
  return { state: 'fit', ...seen, sec: s, dp: s * rate, max: long * ROOM, dpMax: Math.max(s * rate, high) * ROOM_DP };
}

export const LEVELS_ASK = { easy: 'Tranquille', usual: 'Habituelle', long: 'Longue' };
/** Durée (s) et dénivelé (m) d'une sortie tranquille, habituelle ou longue ; la longue reste toujours sous la limite. */
export function askFor(cap, level) {
  const s = level === 'easy' ? Math.max(1800, cap.sec * 0.7) : level === 'long' ? Math.min(cap.sec * 1.5, cap.max) : cap.sec;
  return { sec: Math.min(s, cap.max), dp: Math.min(cap.dp * s / cap.sec * (level === 'easy' ? 0.8 : 1), cap.dpMax) };
}
/** Dépassement des capacités : 0 dans les limites, 0,2 pour 20 % de trop (durée et dénivelé s'ajoutent). */
export const overFit = (cap, s, up) => Math.max(0, s / cap.max - 1) + Math.max(0, (up || 0) / cap.dpMax - 1);

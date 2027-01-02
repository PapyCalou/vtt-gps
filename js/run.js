// Course en montagne : mesures d'une sortie (cœur, vitesse ascensionnelle), type de séance proposé, totaux par période.
// Une sortie porte `run` = { fc, fx, hz, up, reps }, calculé ici pour un GPX et par outils/garmin_sync.py (dépôt de données) pour Garmin : garder les deux identiques.
//   fc / fx : cœur moyen et maximal ; hz : secondes par tranche de 5 battements { '140': 320 } ; up : [mètres gagnés, secondes] dans les montées de 8 % ou plus ;
//   te / race (Garmin seulement) : effet principal de la séance selon la montre, et compétition.
//   reps : [nombre, durée médiane en s] des fractions d'une séance programmée sur la montre.
// `kind` (une clé de KINDS) est le type de séance choisi à la main ; sans lui, guessKind le propose.

import { C } from './charte.js';
import { hav, TYPES } from './geo.js';

export const KINDS = {
  ef:    { label: 'Endurance fondamentale', color: C.ef },
  long:  { label: 'Sortie longue',          color: C.long },
  seuil: { label: 'Seuil',                  color: C.seuil },
  frac:  { label: 'Fractionné',             color: C.frac },
  vma:   { label: 'VMA',                    color: C.vma },
  race:  { label: 'Compétition',            color: C.race },
};
export const isRun = t => !!TYPES[t.type].run;

/** raw : [{ lat, lon, ele, t, hr }] */
export function effort(raw) {
  const r = {}, n = raw.length, hz = {}; let sum = 0, time = 0, top = 0;
  const dt = i => { const a = raw[i - 1].t, b = raw[i].t; return a != null && b != null && b > a && b - a <= 60 ? b - a : 0; };
  for (let i = 1; i < n; i++) {
    const s = dt(i), fc = raw[i].hr; if (!fc || !s) continue;
    sum += fc * s; time += s; top = Math.max(top, fc); const k = Math.floor(fc / 5) * 5; hz[k] = (hz[k] || 0) + s;
  }
  if (time >= 300) { for (const k in hz) hz[k] = Math.round(hz[k]); Object.assign(r, { fc: Math.round(sum / time), fx: Math.round(top), hz }); }
  let last = raw.find(p => p.ele != null)?.ele;
  if (last != null && raw[0].t != null) {
    const el = raw.map(p => (p.ele != null ? (last = p.ele) : last));
    const sm = el.map((_, i) => { const w = el.slice(Math.max(0, i - 3), i + 4); return w.reduce((a, b) => a + b, 0) / w.length; });
    let gain = 0, secs = 0, d = 0, s = 0, a = 0;
    for (let i = 1; i < n; i++) {
      d += hav([raw[i - 1].lat, raw[i - 1].lon], [raw[i].lat, raw[i].lon]); s += dt(i);
      if (d < 100) continue;
      if (sm[i] - sm[a] >= 0.08 * d && s > 0) { gain += sm[i] - sm[a]; secs += s; }
      a = i; d = s = 0;
    }
    if (gain >= 30) r.up = [Math.round(gain), Math.round(secs)];
  }
  return r;
}

export const vamOf = r => r?.up?.[1] ? r.up[0] / r.up[1] * 3600 : null;            // vitesse ascensionnelle, en m/h
export const pace = (sec, km) => { if (!sec || !km) return '—'; const s = Math.round(sec / km); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/**
 * Fréquence cardiaque maximale observée autour d'une date (18 mois avant et après, car elle baisse avec l'âge), ou sur tout l'historique s'il y a moins de trois sorties.
 * La deuxième plus haute est retenue : une seule valeur isolée est souvent une erreur de capteur.
 */
export function seenMax(tracks, date = new Date().toISOString().slice(0, 10)) {
  const all = tracks.filter(t => t.run?.fx), near = all.filter(t => t.date && Math.abs(Date.parse(t.date) - Date.parse(date)) < 548 * 864e5);
  const a = (near.length >= 3 ? near : all).map(t => t.run.fx).sort((x, y) => y - x);
  return a[a.length > 2 ? 1 : 0] ?? null;
}

export const ZONES = [[0, 'Moins de 60 %'], [0.6, '60 à 70 %'], [0.7, '70 à 80 %'], [0.8, '80 à 90 %'], [0.9, '90 % et plus']];
/** Secondes passées dans chaque zone de ZONES. */
export function zonesOf(hz, max) {
  const out = ZONES.map(() => 0);
  for (const k in hz) { const p = (+k + 2.5) / max; out[ZONES.findLastIndex(z => p >= z[0])] += hz[k]; }
  return out;
}
const share = (hz, max, test) => { let all = 0, in_ = 0; for (const k in hz) { all += hz[k]; if (test((+k + 2.5) / max)) in_ += hz[k]; } return all ? in_ / all : 0; };

const GARMIN = { RECOVERY: 'ef', AEROBIC_BASE: 'ef', TEMPO: 'seuil', LACTATE_THRESHOLD: 'seuil' };      // les autres effets ne disent pas le type de séance
/** Type de séance proposé, ou '' : d'après le nom, les fractions, la durée (long : bien plus longue que d'habitude), puis le cœur. */
export function guessKind(t, max, long) {
  const s = (t.name || '').toLowerCase(), r = t.run || {};
  if (/\bvma\b|30 ?[/-] ?30/.test(s)) return 'vma';
  if (/fraction|interval|\d+ ?x ?\d+/.test(s)) return 'frac';
  if (/seuil|tempo/.test(s)) return 'seuil';
  if (/endurance|footing|\bef\b/.test(s)) return 'ef';
  if (/sortie longue/.test(s)) return 'long';
  if (r.race) return 'race';
  if (r.reps) return r.reps[1] <= 180 && (!r.fx || !max || r.fx >= max * 0.9) ? 'vma' : 'frac';
  if (long) return 'long';
  if (GARMIN[r.te]) return GARMIN[r.te];
  if (!r.hz || !max) return '';
  if (share(r.hz, max, p => p >= 0.85) >= 0.35) return 'seuil';
  return share(r.hz, max, p => p < 0.75) >= 0.6 ? 'ef' : '';
}

/** Totaux d'une liste de sorties ; le cœur et l'allure ne comptent que les sorties mesurées. */
export function runTotals(list) {
  const add = get => list.reduce((n, t) => n + (get(t) || 0), 0), timed = list.filter(t => t.stats.mov), km = timed.reduce((n, t) => n + t.stats.km, 0), s = add(t => t.stats.mov);
  const hr = timed.filter(t => t.run?.fc), up = add(t => t.run?.up?.[0]), us = add(t => t.run?.up?.[1]);
  return { n: list.length, km: add(t => t.stats.km), dp: add(t => t.stats.dplus), s, kmh: s ? km / s * 3600 : null, pace: km ? s / km / 60 : null, vam: us ? up / us * 3600 : null,
    fc: hr.length ? hr.reduce((n, t) => n + t.run.fc * t.stats.mov, 0) / hr.reduce((n, t) => n + t.stats.mov, 0) : null };
}

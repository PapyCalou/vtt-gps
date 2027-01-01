// Options de tracé d'une boucle VTT : DFCI et pistes dans les montées raides, singles dans les descentes.
// Le calculateur ne connaît pas les DFCI, seulement les pistes : il les préfère aux sentiers, puis les DFCI de l'IGN départagent les boucles trouvées.

import { cumKm } from './geo.js';
import { grader } from './slope.js';

export const CLIMBS = [4, 6, 8, 10, 12, 15];      // pentes proposées (%), à partir desquelles une montée est raide
const STEP = 0.02;

/** Profil mtb.brf adapté aux options { up, down, min, flat }. Les pénalités d'accès, de ville et de difficulté des sentiers restent comptées. */
export function tuneProfile(text, { up, down, min, flat }) {
  const swap = (re, by) => { if (!re.test(text)) throw new Error('profil inattendu : ' + re); text = text.replace(re, by); };
  const single = 'and highway=path|footway|bridleway not ispaved', keep = 'add town_penalty add access-penalty add roughness_penalty';
  const factor = (on, rule) => on ? `if isCFgt9997 then costfactor else ${rule}\n\n` : 'costfactor\n\n';
  // Un mètre de dénivelé au-dessus de la pente choisie suffit pour que le coût « montée » s'applique.
  swap(/(assign +uphillcutoff +).*/, `$1${min}`); swap(/(assign +downhillcutoff +).*/, `$1${flat}`);
  swap(/(assign +elevationpenaltybuffer +).*/, '$1 1'); swap(/(assign +elevationmaxbuffer +).*/, '$1 2'); swap(/(assign +elevationbufferreduce +).*/, '$1 0');
  swap(/(assign uphillcostfactor +)[\s\S]*?(?=assign downhillcostfactor)/, '$1' + factor(up, `if ${single} then add costfactor 50 else if highway=track then min costfactor ${keep} 4 else costfactor`));
  swap(/(assign downhillcostfactor +)[\s\S]*?(?= *# bend \/costfactors)/, '$1' + factor(down, `if ${single} then min costfactor ${keep} 3 else add costfactor 50`));
  return text;
}

/**
 * Ce que donne une boucle calculée [[lat, lon, alt, { kind }]] : km de montées raides (up), dont sur piste (track), de descentes (down), dont en single.
 * climbs : montées raides [{ a, b }] en km ; kind décrit la portion qui finit au point. back : la même boucle parcourue à l'envers.
 */
export function fitOf(coords, { min, flat }, back) {
  const c = cumKm(coords), end = c[c.length - 1], at = grader(coords, c), out = { up: 0, track: 0, down: 0, single: 0, climbs: [] };
  if (coords.some(p => p[2] == null)) return null;
  const n = Math.max(1, Math.round(end / STEP)), d = end / n; let i = 1;
  for (let k = 0; k < n; k++) {
    const km = (k + 0.5) * d, g = back ? -at(km) : at(km);
    while (i < c.length - 1 && c[i] < km) i++;
    const kind = coords[i][3]?.kind;
    if (g >= min) {
      out.up += d; if (kind === 'dfci') out.track += d;
      const last = out.climbs[out.climbs.length - 1];
      if (last && km - d / 2 - last.b < 1e-6) last.b = km + d / 2; else out.climbs.push({ a: km - d / 2, b: km + d / 2 });
    } else if (g <= -flat) { out.down += d; if (kind === 'single') out.single += d; }
  }
  return out;
}

/** Km de montées raides situés sur les DFCI de l'IGN ; runs : portions DFCI du tracé. */
export const climbsOn = (fit, runs) => fit.climbs.reduce((n, c) => n + runs.reduce((m, r) => m + Math.max(0, Math.min(c.b, r.b) - Math.max(c.a, r.a)), 0), 0);

/** Écart aux souhaits : de 0 (tout est respecté) à 1 par option. Une montée raide de quelques dizaines de mètres compte peu. dfci : km de montées raides sur DFCI, s'ils sont connus. */
export function missOf(fit, { up, down }, dfci) {
  if (!fit) return 0;
  const part = (all, good) => all ? (1 - Math.min(1, good / all)) * Math.min(1, all / 0.5) : 0;
  return (up ? part(fit.up, dfci == null ? fit.track : dfci + 0.7 * Math.max(0, fit.track - dfci)) : 0) + (down ? part(fit.down, fit.single) : 0);
}

// « Noter ici » : un avis donné sur place, à la voix (dictée du clavier) ou avec les boutons, puis placé sur la sortie au retour.
// { id, at, pos: [lat, lon], acc, text, q, updatedAt } ; une note placée ou effacée devient { id, d: 1, updatedAt }.
// q reprend les qualificatifs des segments (js/segments.js) : { level: 1, 3 ou 4, tags: ['agreable', 'vue'], way }, plus l'avis par sens :
// up (en montant) et down (en descendant), qui valent 'like' (à privilégier), 'avoid' (interdit) ou rien.

import { LEVELS, cumKm } from './geo.js';
import { kmNear, waysOf } from './segments.js';

const DIR = '(?:montees?|montant|monter|remonter|grimper|grimpant|descentes?|descendant|descendre|deux sens)';
const HARD = '(?:difficiles?|durs?|dure|dures|techniques?|raides?|casse[- ]gueule|engages?)';
const STRONG = '(?:tres|trop|super|hyper|extremement|vraiment|ultra)';
const LIKE = '(?:super|genial|geniale|top|excellente?|parfaite?|magnifique|agreables?|sympas?|sympathique|adore|aime|privilegier|privilegie|a refaire|favori|beau|belle|jolie?|bon|bonne|tres bien|un regal)';
const BAN = '(?:interdire|interdite?s?|interdis|a bannir|a eviter|eviter|evite|impraticable|(?:propriete|chemin|terrain|domaine) privee?|infaisable|(?:a )?ne (?:pas|plus|jamais|plus jamais) (?:le |la |y )?(?:re)?(?:faire|prendre|emprunter|passer|proposer|monter|descendre|aller)|(?:ne )?veux (?:pas|plus|jamais|plus jamais) (?:le |la |y |l )?(?:re)?(?:faire|prendre|passer|voir|aller|emprunter)|plus jamais|a proscrire)';
const norm = s => s.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/\b(d)[ .]*(f)[ .]*(c)[ .]*(i)\b\.?/g, 'dfci').replace(/\s+/g, ' ').trim();
const all = (s, re) => [...s.matchAll(new RegExp(`\\b${re}\\b`, 'g'))];

/** Ce que dit une phrase dictée. Seul ce qui est reconnu figure dans le résultat. */
export function parseNote(text) {
  let s = norm(text); const q = {}, tag = k => { if (!(q.tags ||= []).includes(k)) q.tags.push(k); }, take = (re, fn, mark = ' ') => { s = s.replace(new RegExp(`\\b${re}\\b`, 'g'), m => { fn(m); return mark; }); };
  // Le point de vue d'abord : « joli point de vue » ne dit rien du sentier lui-même.
  take('(?:pas de|aucune?) (?:point de )?vue', () => {});
  take('(?:(?:tres |super )?(?:beau|belle|joli|jolie|superbe|magnifique|super) )?(?:points? de vue|panoramas?|vue)(?: (?:est )?(?:tres |vraiment )?(?:belle|superbe|magnifique|sublime|super))?', () => tag('vue'));
  // Type de voie
  take('(?:singles?(?: ?tracks?)?|monotraces?)', () => { q.way = 'single'; });
  take('(?:(?:pistes? )?dfci|pistes?(?! cyclable))', () => { q.way = 'dfci'; });
  take('(?:petites? routes?|chemin goudronne)', () => { q.way = 'petite'; });
  take('(?:route )?departementale', () => { q.way = 'dep'; });
  take('(?:route )?nationale', () => { q.way = 'nat'; });
  // Difficulté : la plus forte l'emporte ; les tournures négatives passent avant les autres.
  // La marque « ¤ » garde sa place dans la phrase : dans « trop dur en montée », le sens va avec la difficulté.
  const lv = n => { q.level = Math.max(q.level ?? -1, n); }, MK = ' ¤ ';
  take(`pas (?:tres |trop |si |super |vraiment )${HARD}`, () => lv(1), MK);
  take(`(?:pas|aucunement) ${HARD}`, () => lv(1), MK);
  take('pas (?:tres |si |vraiment )?faciles?', () => lv(3), MK);
  take(`${STRONG} faciles?`, () => lv(1), MK);
  take('faciles?', () => lv(1), MK);
  take('(?:moderee?s?|moyen|moyenne|moyennement difficile|assez facile)', () => {});
  take(`(?:${STRONG} )+${HARD}`, () => lv(4), MK);
  take('(?:dh|down ?hill)', () => lv(4), MK);
  take(HARD, () => lv(3), MK);
  // Avis et sens de passage, dans l'ordre où ils sont dits.
  take('(?:ne )?pas (?:a |l )?(?:interdire|interdite?|eviter|bannir)', () => {});
  take(`(?:pas|peu|rien d) (?:tres |trop |super |vraiment |du tout |si )?${LIKE}`, () => {});
  take('(?:bien|tres|vraiment) (?=interdi|agreable|sympa|bon|beau|belle|joli)', () => {});
  // « ne pas monter » : le verbe porte à la fois l'interdiction et le sens.
  s = s.replace(/(ne (?:pas|plus|jamais|plus jamais) (?:le |la |y )?(?:re)?)(monter|descendre)\b/g, '$1faire en $2');
  const parts = s.split(/[.,;:!?]|\bmais\b|\bpar contre\b|\bsauf\b/).map(p => {
    const t = [...all(p, BAN).map(m => ({ i: m.index, v: 'avoid' })), ...all(p, LIKE).map(m => ({ i: m.index, v: 'like' })), ...[...p.matchAll(/¤/g)].map(m => ({ i: m.index, v: 'level' })), ...all(p, DIR).map(m => ({ i: m.index, dirs: /deux/.test(m[0]) ? ['up', 'down'] : [/^(re)?mont|^grimp/.test(m[0]) ? 'up' : 'down'] }))];
    return t.sort((a, b) => a.i - b.i);
  }).filter(t => t.length);
  const verdicts = []; let waiting = [];
  for (const t of parts) {
    const own = [], lead = !!t[0].dirs; let run = lead ? waiting : [], last = null;
    for (const x of t) {
      if (x.dirs) { if (lead || !last) run.push(...x.dirs); else last.dirs.push(...x.dirs); }
      else { last = { v: x.v, dirs: run }; run = []; own.push(last); }
    }
    if (!own.length) {                                             // « interdire, en montée » ou « en montée, interdire »
      const prev = verdicts[verdicts.length - 1];
      if (prev && !prev.dirs.length) prev.dirs = run; else waiting = run;
      continue;
    }
    if (lead && run.length && last) last.dirs.push(...run);        // sens dit en dernier, sans avis derrière lui
    if (!lead && waiting.length && !own[0].dirs.length) own[0].dirs = waiting;
    waiting = []; verdicts.push(...own);
  }
  verdicts.forEach((x, n) => { const p = verdicts[n - 1]; if (x.v === 'avoid' && !x.dirs.length && p?.v === 'level') x.dirs = p.dirs; });   // « trop raide en montée, à interdire »
  for (const { v, dirs } of verdicts) {
    if (v === 'level') continue;
    if (v === 'like') { tag('agreable'); for (const d of dirs) if (q[d] !== 'avoid') q[d] = 'like'; }
    else for (const d of dirs.length ? dirs : ['up', 'down']) q[d] = 'avoid';
  }
  return q;
}

/** Résumé d'un avis, en mots. */
export function noteWords(q) {
  const way = { single: 'single', dfci: 'DFCI', petite: 'petite route', dep: 'départementale', nat: 'nationale' }, w = { like: 'à privilégier', avoid: 'interdit' };
  const out = [way[q.way], q.level != null && LEVELS[q.level].label.toLowerCase(), q.tags?.includes('agreable') && 'agréable', q.tags?.includes('vue') && 'joli point de vue'];
  if (q.up && q.up === q.down) out.push(`${w[q.up]} dans les deux sens`);
  else out.push(q.down && `${w[q.down]} en descente`, q.up && `${w[q.up]} en montée`);
  const s = out.filter(Boolean).join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Sorties qui passent à l'endroit d'une note (40 m, ou l'imprécision du GPS), celles du même jour d'abord. */
export function ridesAt(note, tracks) {
  const day = new Date(note.at).toLocaleDateString('sv'), max = Math.max(40, Math.min(100, note.acc || 0)), out = [];
  for (const t of tracks) {
    const p = t.pts[0], far = (t.stats.km * 1000 + 200) / 100000;             // écarte vite les sorties lointaines
    if (Math.abs(p[0] - note.pos[0]) > far || Math.abs(p[1] - note.pos[1]) > far * 1.5) continue;
    const k = kmNear(t.pts, cumKm(t.pts), note.pos);
    if (k.d <= max) out.push({ t, km: k.km, d: k.d, same: t.date === day });
  }
  return out.sort((a, b) => b.same - a.same || (b.t.date || '').localeCompare(a.t.date || ''));
}

/** Portion proposée autour du kilomètre `km` : on s'étend tant que la pente garde le même sens, sur 1 km au plus de chaque côté. */
export function spanAt(pts, km) {
  const c = cumKm(pts), end = c[c.length - 1]; let i = 1; while (i < c.length - 1 && c[i] < km) i++;
  let lo = i, hi = i; while (lo > 0 && c[lo] > km - 0.15) lo--; while (hi < c.length - 1 && c[hi] < km + 0.15) hi++;
  const dir = pts[hi][2] >= pts[lo][2] ? 1 : -1, DROP = 8;          // 8 m à contresens : la montée ou la descente est finie
  const walk = step => {
    let best = i, top = pts[i][2] * dir * step;
    for (let j = i + step; j >= 0 && j < pts.length && Math.abs(c[j] - km) <= 1; j += step) {
      const e = pts[j][2] * dir * step;
      if (e >= top) { top = e; best = j; } else if (top - e > DROP) break;
    }
    return c[best];
  };
  let a = Math.min(walk(-1), km), b = Math.max(walk(1), km);
  if (b - a < 0.2) { a = Math.max(0, km - 0.15); b = Math.min(end, km + 0.15); }
  return { a, b };
}

/** Avis de la note dans l'ordre attendu par l'écran des segments (waysOf) pour cette portion. */
export function votes(q, pts) {
  const rise = pts[pts.length - 1][2] - pts[0][2];
  return waysOf(pts).map(w => ((rise > 0) !== w.back ? q.up : q.down) || '');
}

/**
 * Fichier tenu par le raccourci Siri : une note par ligne, « date ; latitude ; longitude ; phrase ».
 * L'identifiant vient de la date et de la phrase : relire le fichier ne crée pas de doublon.
 */
export function parseSiri(text) {
  const notes = []; let bad = 0;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [d, la, lo, ...rest] = line.split(';'), at = Date.parse((d || '').trim()), num = s => (s || '').trim() ? +s.trim().replace(',', '.') : NaN;
    const pos = [num(la), num(lo)], phrase = rest.join(';').trim();
    if (!at || !phrase || !(Math.abs(pos[0]) <= 90 && Math.abs(pos[1]) <= 180)) { bad++; continue; }
    let h = 0; for (const c of phrase) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    notes.push({ id: `s${at.toString(36)}${h.toString(36)}`, at, pos: pos.map(x => +x.toFixed(6)), acc: 30, text: phrase, q: parseNote(phrase), updatedAt: at });
  }
  return { notes, bad };
}

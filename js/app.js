import { TYPES, LEVELS, analyse, difficulty, estimate, fmtDur, hav, cumKm, bearing, turn, heading } from './geo.js';
import { MARKS, QUALITIES, REASONS, reasonLabel, reasonIn, isForbidden, whyOf, signAt, joinPath, passes, closest, toggleQuality, wayKind, isPaved, isStreet, wayLabel, markOf, mainMark, waysOf, oriented, slice, climb, kmNear, pointAt, resample, measure, mergeSegments, viaPoints, avoidPoints } from './segments.js';
import { C } from './charte.js';
import { parseGpx, buildGpx } from './gpx.js';
import * as db from './db.js';
import { syncNow, askGarmin, garminAnswer, getShot } from './sync.js';
import { buildNetwork, nearest, pathsFrom, composeLoops, along, markScore } from './network.js';
import { trimSpurs, overlapOf } from './spurs.js';
import { splice } from './edit.js';
import { parseNote, parseSiri, noteWords, ridesAt, spanAt, votes } from './note.js';
import { SLOPES, FLAT, grader, slopes } from './slope.js';
import { arrowsOn } from './arrows.js';
import { CLIMBS, tuneProfile, fitOf, missOf, climbsOn } from './prefs.js';
import { dfciOf, loadFor, load as loadDfci, tilesIn, linesOf } from './dfci.js';
import { ZONE_MIN, ZONE_MAX, AREA_MAX, outline, areaKm2, zoneAround, zoneQuery, buildZone, shapeOf, riddenCells, isRidden, weigh, roadStarts, orderStops, through, compose, coordsOf, sharesOf } from './zone.js';
import { LEG_MAX, SNAP_MAX, tilesFor, tilesQuery, buildPaths, pathBetween, keysAlong, dense } from './trace.js';
import { locateOn, offState, ahead, around, plansAt, joinCost, joinSpots, bestJoin, sideWord, OFF, LEN, WIDE, ON_PLAN, KEEP_MS } from './live.js';
import { VIEWS, yearsOf, periods, totals, chart } from './trainer.js';
import { KINDS, ZONES, isRun, effort, vamOf, pace, seenMax, zonesOf, guessKind, runTotals } from './run.js';
import { capacity, askFor, overFit, LEVELS_ASK } from './fit.js';
import { helpHtml, helpFilter } from './help.js';
import { askDialog, askShot, asksPage, askText, replyText, readShared, mergeAsks, nextRef, titleOf, hasSecret, isHome, live as liveAsks } from './asks.js';
import { VERSION, unseen, newsDialog, newsPage } from './news.js';
import { CHECK_MS, updateWaiting, prepareUpdate, snapshot, fresh } from './update.js';

const BUILD = '3.65';      // même numéro que VERSION (js/news.js) : deux numéros différents trahissent une mise à jour arrivée en partie
import { loadRegions, placeOf } from './regions.js';
import { FRESH, DAYS, OFFICIAL, localIso, addDays, clock, placeKey, fetchWeather, defaultStart, during, headwind, inSeason, massifsOn, access, verdict } from './ready.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fr = (n, d = 0) => n == null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const frDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const L = window.L;
const NO_FILTER = { type: '', year: '', month: '', country: '', region: '', sector: '', km: '', dp: '', dur: '', diff: '', fav: false, near: '', kind: '' };

const S = {
  tracks: [], bikes: [],
  segs: [], segEdit: null, segList: false, segFit: null, segOn: null,
  ht: [], htSha: null, htOpen: false, htView: 'mois', htYear: '', htMax: 20,
  runOpen: false, runView: 'mois', runKind: '', runSport: '',
  garmin: { msg: '', busy: false },
  settings: { defaults: {}, gh: { owner: '', repo: '', token: '' }, tombs: {}, bikesAt: 0, lastSync: null, base: 'Topographique', flat: FLAT },
  tab: 'sorties', sel: null, queue: [], editBike: null, newBikeType: 'vtt', bikeAll: false, pos: null, syncMsg: '',
  f: { ...NO_FILTER, sort: 'date' },
  idea: { fit: 'usual', how: 'loop', zone: [], vias: [], back: true, ordered: false, extend: true, type: '', mode: 'dur', dur: 2, km: 30, dp: '', near: false, radius: 30, start: 'pos', net: 'mix', around: '15', aroundKm: 30, dir: '', up: false, upMin: 10, down: false }, loopFavs: null,
  loops: null, loopSel: 0, loopMsg: '', loopMap: false, pick: null, picking: null, drawing: null,
  notes: [], note: null, bareOnce: false,
  asks: [], ask: { text: '', page: '', got: false, shot: null }, shotq: [],
  edit: null, pType: '', mapOf: 'sorties', live: null,
  step: '', pickOnly: '', tracing: null,      // étape de la rubrique Idées : '' (trois choix), create, loop, from ou pick ; tracé point par point en cours
};

/* ---------- Sports choisis ---------- */

// settings.profil = { v, sports, fcMax, updatedAt }, synchronisé (profil.json). Sans choix enregistré, l'application garde ses pratiques d'origine.
const SPORTS = ['vtt', 'gravel', 'route'];      // les mêmes que SPORTS_DEFAUT de outils/garmin_sync.py
const mySports = () => S.settings.profil?.sports || SPORTS;
const mainType = () => Object.keys(TYPES).find(k => mySports().includes(k));
// Sports montrés dans les listes : ceux choisis, et ceux dont il existe déjà des tracés, pour que rien ne disparaisse.
const shownTypes = (...more) => Object.keys(TYPES).filter(k => mySports().includes(k) || more.includes(k) || S.tracks.some(t => t.type === k));
const hasBikes = () => S.bikes.length > 0 || S.ht.length > 0 || mySports().some(k => TYPES[k].bike);
const onFoot = type => !TYPES[type].bike;
// Sortie à pied trouvée dans un GPX alors que ce sport n'est pas choisi : le sport voisin s'il l'est (trail et course, randonnée et marche), sinon rangée en randonnée, comme avant.
const importType = type => !type ? mainType() : !onFoot(type) || mySports().includes(type) ? type : mySports().find(k => onFoot(k) && !!TYPES[k].run === !!TYPES[type].run) || 'rando';
async function saveProfil(more) { S.settings.profil = { v: 1, sports: mySports(), ...S.settings.profil, ...more, updatedAt: Date.now() }; await saveSettings(); scheduleSync(); }

/* ---------- Valeurs dérivées ---------- */

// Un parcours (`afaire`) est mémorisé pour plus tard : il a sa propre rubrique et ne compte jamais comme une activité.
const isPlan = t => t.status === 'afaire';
const rides = () => S.tracks.filter(t => !isPlan(t));
const plans = () => S.tracks.filter(isPlan);

// Repères personnels tirés des sorties chronométrées. Calculés une seule fois par affichage, car toute la liste s'en sert.
let refs;
const family = type => TYPES[type].bike ? 'velo' : TYPES[type].run ? 'course' : 'marche';
function personal() {
  if (refs) return refs;
  setTimeout(() => { refs = null; }, 0);
  const mid = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const timed = S.tracks.filter(t => t.stats.mov), factors = {};
  // En course, la forme change vite : seules les deux dernières années comptent, s'il y a assez de sorties.
  const two = new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10), lately = ts => { const a = ts.filter(t => (t.date || '') >= two); return a.length >= 5 ? a : ts; };
  // Moins de trois sorties à pied de ce sport : le sport voisin renseigne sur le rythme.
  const ofType = type => { const a = timed.filter(t => t.type === type); return TYPES[type].bike ? a : lately(a.length >= 3 ? a : timed.filter(t => family(t.type) === family(type))); };
  for (const type in TYPES) factors[type] = mid(ofType(type).map(t => t.stats.mov / estimate(t.type, t.stats.km, t.stats.dplus))) ?? 1;
  // Sortie habituelle à vélo : celle du milieu sur les douze derniers mois, ou sur tout l'historique s'il y en a moins de dix.
  const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), usual = {};
  for (const k of ['velo']) {
    const all = timed.filter(t => family(t.type) === k), recent = all.filter(t => (t.date || '') >= since);
    usual[k] = mid((recent.length >= 10 ? recent : all).map(t => estimate(t.type, t.stats.km, t.stats.dplus, factors[t.type]))) ?? 2.5 * 3600;
  }
  usual.course = capacity(timed, 'trail').sec; usual.marche = capacity(timed, 'rando').sec;       // à pied : les capacités du moment (js/fit.js)
  return (refs = { factors, usual, fcMax: new Map(), caps: {} });
}
const capOf = type => personal().caps[type] ||= capacity(S.tracks, type);
const factor = type => personal().factors[type];
const calcLevel = (type, st) => difficulty(estimate(type, st.km, st.dplus, factor(type)), personal().usual[family(type)]);
const durOf = t => t.stats.mov ?? estimate(t.type, t.stats.km, t.stats.dplus, factor(t.type));
// Fréquence maximale valable pour une sortie : celle des réglages pour les trois dernières années, sinon celle observée à cette époque.
function maxFor(t) {
  const set = S.settings.profil?.fcMax, known = personal().fcMax, k = (t.date || '').slice(0, 7);
  if (set && (!t.date || Date.now() - Date.parse(t.date) < 3 * 365 * 864e5)) return set;
  if (!known.has(k)) known.set(k, seenMax(S.tracks, t.date || undefined));
  return known.get(k);
}
// Type de séance d'une sortie à pied : celui choisi à la main, sinon celui que l'application propose ('' si elle ne sait pas).
const kindOf = t => t.kind || guessKind(t, maxFor(t), durOf(t) >= Math.max(1.5 * personal().usual.course, 4500));
const levelOf = t => t.diff != null ? t.diff : calcLevel(t.type, t.stats);
// Sortie faite dont la difficulté ressentie n'a pas encore été notée, sauf « Ne pas noter » ; l'accueil ne la demande que pour les sorties récentes.
const toRate = t => !isPlan(t) && t.diff == null && !t.noAsk;
const ASK_DAYS = 14;
function askList() {
  const since = new Date(Date.now() - ASK_DAYS * 864e5).toISOString().slice(0, 10);
  return S.tracks.filter(t => toRate(t) && (t.date || '') >= since).sort((a, b) => b.date.localeCompare(a.date));
}
const fromMe = t => S.pos ? hav(S.pos, t.pts[0]) / 1000 : null;
const placeOfTrack = t => placeOf(t.pts[0]);
// Vélo par défaut d'une pratique (n'importe quel vélo, un gravel peut servir sur route) et sorties de cette pratique restées sans vélo.
// Un vélo peut avoir une période d'utilisation (from, to) : une sortie hors de cette période ne lui est jamais attribuée d'office.
const covers = (b, date) => date ? (!b.from || date >= b.from) && (!b.to || date <= b.to) : !b.from && !b.to;
const defBike = (type, date) => {
  const b = TYPES[type].bike && S.bikes.find(x => x.id === S.settings.defaults[type]);
  return b && (!date || covers(b, date)) ? b.id : null;
};
const bikeless = (type, b) => rides().filter(t => t.type === type && !t.bikeId && covers(b, t.date));
const plural = (n, w) => `${fr(n)} ${w}${n > 1 ? 's' : ''}`;
const sumKm = ts => ts.reduce((s, t) => s + t.stats.km, 0);
const bikeChoices = type => { const own = b => b.type === type && !b.ht; return S.bikes.filter(own).concat(S.bikes.filter(b => !own(b))); };
// Un vélo réservé au home trainer (`ht`) garde un type de sortie connu, mais n'est jamais proposé pour les sorties de ce type.
const HT = { label: 'Home trainer', color: C.plan };
const bikeKind = b => b.ht ? HT : TYPES[b.type];
const bikeOf = t => S.bikes.find(b => b.id === t.bikeId);

const RANGES = {
  km: { '0-20': [0, 20], '20-35': [20, 35], '35-50': [35, 50], '50+': [50, 1e9] },
  dp: { '0-400': [0, 400], '400-800': [400, 800], '800-1200': [800, 1200], '1200+': [1200, 1e9] },
  dur: { '0-1.5': [0, 1.5], '1.5-2.5': [1.5, 2.5], '2.5-4': [2.5, 4], '4+': [4, 1e9] },
};
const inRange = (v, key, sel) => { if (!sel) return true; const [a, b] = RANGES[key][sel]; return v >= a && v < b; };

// Filtres de lieu, du plus large au plus précis : la liste de chacun ne propose que ce qui existe dans les choix plus larges.
const inPlace = (t, f, upTo) => (!f.country || placeOfTrack(t).pays === f.country) && (upTo === 'region' || !f.region || placeOfTrack(t).region === f.region);
const frSort = set => [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
const countries = () => frSort(new Set(rides().map(t => placeOfTrack(t).pays)));
const regionsIn = f => frSort(new Set(rides().filter(t => inPlace(t, f, 'region')).map(t => placeOfTrack(t).region)));
const sectorsIn = f => frSort(new Set(rides().filter(t => inPlace(t, f)).map(t => t.sector)));

function setFilter(key, v) {
  const f = S.f; f[key] = v;
  if (f.region && !regionsIn(f).includes(f.region)) f.region = '';
  if (f.sector && !sectorsIn(f).includes(f.sector)) f.sector = '';
}

function visible() {
  const f = S.f;
  const list = rides().filter(t =>
    (!f.type || t.type === f.type) && (!f.sector || t.sector === f.sector) && inPlace(t, f) &&
    (!f.year || (t.date || '').slice(0, 4) === f.year) && (!f.month || (t.date || '').slice(5, 7) === f.month) &&
    inRange(t.stats.km, 'km', f.km) && inRange(t.stats.dplus || 0, 'dp', f.dp) &&
    inRange(durOf(t) / 3600, 'dur', f.dur) && (f.diff === '' || (f.diff === 'none' ? toRate(t) : levelOf(t) === +f.diff)) &&
    (!f.fav || t.fav) && (!f.kind || (isRun(t) && kindOf(t) === f.kind)) && (!f.near || !S.pos || fromMe(t) <= +f.near));
  const by = {
    date: (a, b) => (b.date || '').localeCompare(a.date || ''),
    km: (a, b) => b.stats.km - a.stats.km,
    dp: (a, b) => (b.stats.dplus || 0) - (a.stats.dplus || 0),
    near: (a, b) => (fromMe(a) ?? 0) - (fromMe(b) ?? 0),
    name: (a, b) => a.name.localeCompare(b.name, 'fr'),
  };
  return list.sort(by[f.sort] || by.date);
}

// Parcours mémorisés, le dernier ajouté en premier.
const plansShown = () => plans().filter(t => !S.pType || t.type === S.pType).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

/* ---------- Segments favoris, interdits, qualifiés ---------- */

const segsOf = type => S.segs.filter(s => !s.d && (!type || s.type === type));
const segSig = type => segsOf(type).map(s => s.id + s.updatedAt + markOf(s, false) + markOf(s, true)).join('|');

// Segments marqués empruntés par une sortie ou une boucle ; le calcul est gardé tant que rien ne change.
const marksCache = new WeakMap();
function marksOf(t) {
  const sig = t.type + segSig(t.type), c = marksCache.get(t);
  if (c?.sig === sig) return c.m;
  const m = measure(t.pts, segsOf(t.type)); marksCache.set(t, { sig, m });
  return m;
}
// Segments montrés avec une sortie : ceux qu'elle emprunte, et ceux marqués depuis elle, même prolongés par un chemin jamais pris.
const shownSegs = t => [...new Set([...marksOf(t).segs, ...segsOf(t.type).filter(s => s.trackId === t.id)])];
const marksScore = t => { const m = marksOf(t); return markScore(m.like / t.stats.km, m.avoid / t.stats.km); };
function marksTags(t) {
  const m = marksOf(t), tag = (k, km) => km >= 0.1 ? `<span class="tag mark" style="--mc:var(--${k})">${fr(km, 1)} km ${k === 'like' ? 'favoris' : 'interdits'}</span>` : '';
  return tag('like', m.like) + tag('avoid', m.avoid);
}

// Un tracé qui emprunte un segment interdit n'est jamais proposé.
const isBanned = t => marksOf(t).avoid > 0;
// Segments interdits dans les deux sens à moins de 10 km de ces points : tout calcul de chemin les contourne.
const bansNear = (type, pts) => segsOf(type).filter(s => markOf(s, false) === 'avoid' && markOf(s, true) === 'avoid' && Math.min(...s.pts.flatMap(q => pts.map(p => hav(p, q)))) < 10000);
const banNames = segs => segs.map(s => `« ${s.name} »`).join(' et ');
const bannedError = () => Object.assign(new Error('interdit'), { status: 400, banned: true });
const BANNED_MSG = 'Les boucles trouvées passaient toutes par un segment interdit. Essayez un autre départ, une autre direction ou une autre distance.';

async function saveSegs() { await db.setKV('segs', S.segs); scheduleSync(); }

// Choix d'un segment sur une sortie : a et b en km, `next` indique ce que le prochain toucher sur la carte va placer.
// hasA, hasB : début et fin déjà choisis ; from : passages de la sortie au point de début touché.
// ext : chemins jamais pris ajoutés avant le début (a) et après la fin (b), dans le sens du segment ; `add` : côté que le prochain toucher prolonge.
function segTap(p) {
  if (S.segEdit.add) return segAddPath(p);
  const e = S.segEdit, t = S.tracks.find(x => x.id === S.sel), c = cumKm(t.pts), at = passes(t.pts, c, p);
  if (Math.min(...at.map(x => x.d)) > 40075016 * Math.cos(p[0] * Math.PI / 180) / 2 ** (map.getZoom() + 8) * 40) return toast('Touchez plus près du tracé. Pour un chemin jamais pris, touchez d\'abord « Commencer » ou « Finir sur un autre chemin ».');
  const k = e.next, o = k === 'a' ? 'b' : 'a', fixed = e.ext?.[o]; e.joined = ''; delete e.ext?.[k];
  if (k === 'a' && !fixed) { e.a = e.b = at[0].km; e.from = at; e.hasA = true; e.hasB = false; e.next = 'b'; return render(); }
  // Le premier point garde tous ses passages : sur un aller-retour, on retient la portion la plus courte entre les deux points.
  const near = closest(e.from || [{ km: e[o], d: 0 }], at);
  e[o] = near.a; e[k] = near.b; e.hasA = e.hasB = true; e.from = null; e.next = 'a';
  if (e.b < e.a) { [e.a, e.b] = [e.b, e.a]; if (fixed) e.ext = { [k]: [...fixed].reverse() }; }
  render();
}
function segRange() {
  const e = S.segEdit, t = S.tracks.find(x => x.id === S.sel);
  return [...(e.ext?.a || []).slice(0, -1), ...slice(t.pts, cumKm(t.pts), e.a, e.b), ...(e.ext?.b || []).slice(1)];
}
const pathKm = pts => { const c = cumKm(pts); return c[c.length - 1]; };

// Chemin de la carte, du point touché jusqu'à la sortie, ou jusqu'au chemin déjà ajouté de ce côté.
async function segAddPath(p) {
  const e = S.segEdit, k = e.add, t = S.tracks.find(x => x.id === S.sel), c = cumKm(t.pts), had = e.ext?.[k];
  if (e.busy) return toast('Calcul en cours, un instant…');
  // On vise le début ou la fin choisis ; sans portion choisie, l'endroit de la sortie le plus proche du point touché.
  const [lo, hi] = e.hasA ? [e.a, e.b] : [0, c[c.length - 1]], whole = !e.hasA;
  const from = had ? (k === 'a' ? had[0] : had[had.length - 1]) : pointAt(t.pts, c, whole ? kmNear(t.pts, c, p).km : e[k]);
  if (hav(p, from) > 10000) return toast('Ce point est trop loin du segment.');
  e.busy = true; e.msg = e.joined = ''; render();
  try {
    let route;
    try { route = await brRoute(t.type, [p, from.slice(0, 2)], bansNear(t.type, [p, from])); }
    catch (err) { if (err.status) throw err; route = await withHeights(await routeThrough(t.type, [p, from.slice(0, 2)], bansNear(t.type, [p, from]))); }
    if (S.segEdit !== e || e.add !== k) return;
    const px = 40075016 * Math.cos(p[0] * Math.PI / 180) / 2 ** (map.getZoom() + 8);
    if (hav(p, route[0]) > Math.max(60, 40 * px)) e.msg = 'Aucun chemin connu à cet endroit. Touchez plus près d\'un chemin de la carte.';
    else if (had) {
      // Le chemin prolongé repart de son bout, ou du croisement où le nouveau le quitte ; un toucher dessus le raccourcit.
      const old = k === 'a' ? had : [...had].reverse(), oc = cumKm(old), end = oc[oc.length - 1], j = joinPath(old, oc, 0, end, route);
      const way = [...j.pts.slice(0, -1), ...slice(old, oc, j.km, end)];
      e.ext[k] = k === 'a' ? way : way.reverse();
    } else {
      const j = joinPath(t.pts, c, lo, hi, route);
      if (!j.pts.length) e.msg = 'Ce point est déjà sur la portion choisie. Touchez l\'autre chemin, là où le segment doit ' + (k === 'a' ? 'commencer.' : 'finir.');
      else if (e.hasB && e.b > e.a && (k === 'a' ? e.b - j.km : j.km - e.a) < 0.05) e.msg = `Ce chemin touche ${k === 'a' ? 'la fin' : 'le début'} de la portion choisie. Touchez plutôt « ${SEG_ADD[k === 'a' ? 'b' : 'a']} ».`;
      else {
        if (!whole && Math.abs(j.km - e[k]) > 0.1) e.joined = `Ce chemin rejoint la sortie au km ${fr(j.km, 1)} : la portion ${k === 'a' ? 'commence' : 'finit'} là.`;
        if (!whole) (e.was ||= {})[k] = e[k];
        e[k] = j.km; if (whole || !e.hasB) e[k === 'a' ? 'b' : 'a'] = j.km;
        e.hasA = true; e.from = e.hasB ? null : passes(t.pts, c, pointAt(t.pts, c, j.km)); e.next = k === 'a' && !e.hasB ? 'b' : 'a'; if (k === 'b') e.hasB = true; (e.ext ||= {})[k] = k === 'a' ? j.pts : j.pts.reverse();
      }
    }
  } catch (err) {
    if (S.segEdit !== e) return;
    e.msg = !err.status ? 'Le service de calcul est injoignable. Vérifiez votre connexion.' : err.status === 429 ? 'Le service de calcul est très sollicité. Réessayez dans une minute.' : 'Aucun chemin trouvé par ce point. Essayez plus près d\'un chemin.';
  } finally {
    const way = e.ext?.[k], bans = way && !e.msg ? [...measure(way, segsOf(t.type)).bad.keys()] : [];
    if (bans.length) e.msg = `Attention : ce chemin passe par ${banNames(bans)}, que vous avez interdit.`;
    e.busy = false; if (S.segEdit === e) render();
  }
}

/* ---------- Noter ici : avis donné sur place, placé sur la sortie au retour ---------- */

const openNotes = () => S.notes.filter(n => !n.d).sort((a, b) => a.at - b.at);
async function saveNotes() { await db.setKV('notes', S.notes); scheduleSync(); }
const endNote = id => { const k = S.notes.findIndex(n => n.id === id); if (k >= 0) S.notes[k] = { id, d: 1, updatedAt: Date.now() }; };

// S.note : note en cours. `set` garde ce qui a été touché à la main, qui l'emporte sur ce qui est compris dans la phrase.
const noteQ = () => ({ ...parseNote(S.note.text), ...S.note.set });
let noteWatch = null;
function noteGps() {
  const n = S.note, show = (msg, bad) => { n.gps = msg; n.bad = bad; const el = $('#note-gps'); if (S.note === n && el) { el.textContent = msg; el.classList.toggle('edit-msg', !!bad); $('#note-retry').hidden = !bad; } };
  noteStop(); show('Recherche de votre position…');
  if (!navigator.geolocation) return show('La localisation n\'est pas disponible sur cet appareil.', true);
  noteWatch = navigator.geolocation.watchPosition(g => {
    if (S.note !== n) return;
    const acc = Math.round(g.coords.accuracy);
    if (!n.pos || acc < n.acc) { n.pos = [+g.coords.latitude.toFixed(6), +g.coords.longitude.toFixed(6)]; n.acc = acc; S.pos = n.pos; showPos(); }
    show(`Position trouvée, à ${n.acc} m près.`);
    if (n.acc <= 10) noteStop();                            // assez précis : on ménage la batterie
    if (n.wait) saveNote();
  }, () => { if (n.pos) return; n.wait = false; noteStop(); show('Position introuvable. Vérifiez que la localisation est autorisée, puis réessayez à découvert.', true); }, { enableHighAccuracy: true, timeout: 60000, maximumAge: 5000 });
}
function noteStop() { if (noteWatch != null) navigator.geolocation.clearWatch(noteWatch); noteWatch = null; }

async function saveNote() {
  const n = S.note, q = noteQ(), text = n.text.trim();
  if (!text && !noteWords(q)) return toast('Dites quelque chose ou touchez un bouton.');
  if (!n.pos) { if (n.bad) noteGps(); n.wait = true; $('#note-save').textContent = 'Enregistrement dès que la position est trouvée…'; return; }
  noteStop(); S.note = null;
  S.notes.push({ id: uid(), at: n.at, pos: n.pos, acc: n.acc, text, q, updatedAt: Date.now() });
  try { await saveNotes(); toast('Noté. Vous le placerez sur la sortie au retour.'); } catch (_) { toast('La note n\'a pas pu être enregistrée sur cet appareil.'); }
  S.bareOnce = true; render(); setTimeout(() => map.setView(n.pos, Math.max(map.getZoom(), 16)), 50);
}

// Notes dictées à Siri : le raccourci les ajoute à un fichier texte, relu en entier à chaque fois ; celles déjà reçues sont ignorées.
async function importNotes(text) {
  const { notes, bad } = parseSiri(text), fresh = notes.filter(n => !S.notes.some(x => x.id === n.id));
  if (fresh.length) { S.notes.push(...fresh); await saveNotes(); }
  toast((fresh.length ? `${plural(fresh.length, 'note')} de Siri à placer.` : notes.length ? 'Ces notes sont déjà dans l\'application.' : 'Aucune note trouvée dans ce fichier.') + (bad ? ` ${plural(bad, 'ligne')} illisible${bad > 1 ? 's' : ''}.` : ''));
  S.tab = 'sorties'; S.sel = null; render(true);
}

const NOTE_CHIPS = [['level', 1, 'Facile'], ['level', 3, 'Difficile'], ['level', 4, 'Très difficile'], ['tags', 'agreable', 'Agréable'], ['tags', 'vue', 'Point de vue'], ['way', 'single', 'Single'], ['way', 'dfci', 'DFCI']];
const NOTE_WAYS = [['down', 'En descente'], ['up', 'En montée']];
function noteButtons() {
  const q = noteQ(), on = (k, v) => k === 'tags' ? !!q.tags?.includes(v) : q[k] === v;
  return `<div class="note-chips">${NOTE_CHIPS.map(([k, v, label]) => `<button data-act="noteset" data-k="${k}" data-v="${v}" aria-pressed="${on(k, v)}">${label}</button>`).join('')}</div>
  ${NOTE_WAYS.map(([k, label]) => `<div class="way"><span>${label}</span><div class="seg3" role="group" aria-label="${label}">${[['like', '★ Favori'], ['', 'Sans avis'], ['avoid', 'Interdire']]
    .map(([v, l]) => `<button data-act="noteset" data-k="${k}" data-v="${v}" aria-pressed="${(q[k] || '') === v}">${l}</button>`).join('')}</div></div>`).join('')}`;
}
function viewNote() {
  const n = S.note;
  return `<button class="back" data-act="notecancel">‹ Annuler</button>
  <h1>Noter ici</h1>
  <p class="small"><span id="note-gps"${n.bad ? ' class="edit-msg"' : ''}>${esc(n.gps)}</span> <button class="link" id="note-retry" data-act="noteretry"${n.bad ? '' : ' hidden'}>Réessayer</button></p>
  <label for="note-text">Touchez le micro du clavier et parlez</label>
  <textarea id="note-text" rows="3" placeholder="Ex. : super single, très difficile, à interdire en montée">${esc(n.text)}</textarea>
  <div id="note-btns">${noteButtons()}</div>
  <button class="btn primary block" id="note-save" data-act="notesave">Enregistrer</button>`;
}

// Notes en attente, en haut des sorties : à placer sur la trace du jour, ou sur un segment déjà connu à cet endroit.
function notesHtml() {
  const list = openNotes(); if (!list.length) return '';
  const when = n => new Date(n.at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `<div class="box ask"><p><b>${plural(list.length, 'note')} à placer</b></p><p class="muted small">Un avis compte dans les boucles proposées une fois placé sur un segment.</p>
  ${list.map(n => {
    const at = ridesAt(n, S.tracks), best = at[0], seg = segNear(n), words = noteWords(n.q);
    return `<div class="note"><p><b>${esc(words || n.text)}</b></p>${words && n.text ? `<p class="small">« ${esc(n.text)} »</p>` : ''}<p class="muted small">${when(n)}${best?.same ? '' : best ? '. La sortie de ce jour n\'est pas encore arrivée.' : '. Aucune trace ne passe encore ici : attendez l\'arrivée de la sortie Garmin.'}</p>
      <div class="row">${best ? `<button class="btn${best.same ? ' primary' : ''}" data-act="noteplace" data-id="${n.id}" data-t="${best.t.id}">Placer sur « ${esc(best.t.name)} »</button>` : ''}${seg ? `<button class="btn" data-act="noteseg" data-id="${n.id}" data-s="${seg.id}">Compléter le segment « ${esc(seg.name)} »</button>` : ''}<button class="btn" data-act="noteshow" data-id="${n.id}">Voir</button><button class="btn danger" data-act="notedel" data-id="${n.id}">Effacer</button></div></div>`;
  }).join('')}</div>`;
}
function segNear(n) {
  let best = null;
  for (const s of segsOf()) { if (hav(s.pts[0], n.pos) > s.km * 1000 + 100) continue; const d = kmNear(s.pts, cumKm(s.pts), n.pos).d; if (d <= Math.max(30, Math.min(60, n.acc)) && (!best || d < best.d)) best = { s, d }; }
  return best?.s;
}

/* ---------- Guidage en direct et chemin bloqué ---------- */

/* join : km où le chemin nouveau rejoint le parcours ; joined : c'est fait, le Garmin peut reprendre.
   S.live = { stage, name, type, pts, stats, c, km, pos, acc, d, off, center, sound, lock, gps, at, block }
   stage : 'find' (recherche du parcours suivi), 'pick' (point posé sur la carte), 'block' (choix du chemin) ou 'go' (guidage) ; c : distances cumulées du tracé ; km : avancée, null tant qu'elle est inconnue ;
   free : rien n'est bloqué, on veut seulement aller ailleurs ; home : départ du parcours suivi ; dest : point choisi { p, road, state, msg } ; rest : guidage arrêté pour la batterie.
   d : écart au tracé en mètres ; off : état « hors du tracé » ; center : la carte suit la position ; lock : verrou qui garde l'écran allumé.
   block = { bad, opts, pick, busy, msg, keep, why, turns, n, back } : passage barré devant soi, retours proposés, et passages possibles sur un tracé qui revient au même endroit. */
let liveWatch = null, liveTimer = null, liveLine = null;
const liveRoute = (L1, t) => Object.assign(L1, { name: t.name, type: t.type, pts: t.pts, stats: t.stats, c: cumKm(t.pts), km: null, d: null, off: { off: false, n: 0 } });
const liveEnd = l => l.c[l.c.length - 1];

// plan : parcours à suivre ; sans lui, on cherche celui sur lequel on se trouve, pour un chemin bloqué ou (free) pour aller ailleurs.
function liveStart(plan, saved, free = false) {
  const l = S.live = { stage: plan ? 'go' : 'find', free, center: true, sound: true, pos: null, gps: 'Recherche de votre position…', bad: false, at: 0, home: saved ? saved.home : plan?.pts[0], dest: saved?.dest || null };
  if (plan) liveRoute(l, plan);
  if (saved) Object.assign(l, { km: saved.km, join: saved.join ?? null, joined: !!saved.joined }); else if (plan) say('Guidage lancé.');        // l'iPhone n'autorise la voix qu'après un toucher
  S.sel = null; S.segEdit = null; render(true); liveWake(); if (plan) liveKeep();
  clearInterval(liveTimer); liveTimer = setInterval(() => { const q = S.live; if (q?.pos && !q.rest && !document.hidden && Date.now() - q.at > 30000) { q.gps = 'Position perdue. Le guidage reprendra dès que le GPS revient.'; liveShow(); } }, 10000);
}
const liveWake = () => { liveGps(); liveAwake(); };
/* Batterie : le GPS et l'écran ne servent que pendant le détour. En mode économe (par défaut), l'iPhone se met en veille comme d'habitude et l'application
   redemande la position dès qu'on le rallume ; une page web ne reçoit plus rien écran éteint, donc ni suivi ni voix pendant ce temps. */
function liveSleep() {
  if (liveWatch != null) navigator.geolocation.clearWatch(liveWatch); liveWatch = null;
  const k = S.live?.lock; if (k) { S.live.lock = null; k.release().catch(() => {}); }
}
function liveRest(text) {
  const l = S.live; l.rest = true; liveSleep(); say(text); db.setKV('live', null).catch(() => {});
}
function liveCenter() { const l = S.live; l.center = true; if (l.pos) map.setView(l.pos, Math.max(map.getZoom(), 16)); }
function liveStop() {
  const l = S.live; S.live = null; clearInterval(liveTimer);
  if (liveWatch != null) navigator.geolocation.clearWatch(liveWatch); liveWatch = null;
  l?.lock?.release().catch(() => {}); globalThis.speechSynthesis?.cancel();
  db.setKV('live', null).catch(() => {}); render(true);
}
// Gardé sur l'appareil : si l'iPhone ferme l'application en poche, le guidage reprend à la réouverture.
const liveKeep = () => { const l = S.live; if (l?.pts && l.stage === 'go' && !l.rest) db.setKV('live', { name: l.name, type: l.type, pts: l.pts, stats: l.stats, km: l.km, join: l.join, joined: l.joined, home: l.home, dest: l.dest, at: Date.now() }).catch(() => {}); };
async function liveAwake() {
  const l = S.live; if (!l || l.rest || document.hidden) return;
  if (!S.settings.liveOn) { l.dim = false; const k = l.lock; l.lock = null; k?.release().catch(() => {}); return; }
  if (l.lock && !l.lock.released) return;
  try { const k = await navigator.wakeLock.request('screen'); if (S.live !== l) return k.release(); l.lock = k; l.dim = false; } catch (_) { l.dim = true; }
  if (S.live === l && l.stage === 'go') liveShow();
}
function say(text) {
  if (!S.live?.sound || !globalThis.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u);
}

function liveGps() {
  const l = S.live, fail = msg => { l.gps = msg; l.bad = true; if (l.stage === 'go') liveShow(); else render(); };
  if (!navigator.geolocation) return fail('La localisation n\'est pas disponible sur cet appareil.');
  if (liveWatch != null) navigator.geolocation.clearWatch(liveWatch);
  liveWatch = navigator.geolocation.watchPosition(g => {
    if (S.live !== l) return;
    l.pos = S.pos = [g.coords.latitude, g.coords.longitude]; l.acc = Math.round(g.coords.accuracy); l.at = Date.now(); l.bad = false; l.gps = ''; showPos();
    if (l.stage === 'find') { if (l.acc <= 60) liveFind(); else { l.gps = `Position encore imprécise (à ${l.acc} m près)…`; render(); } }
    else if (l.stage === 'go') liveMove(); else if (l.stage === 'pick' && l.needFit) { l.needFit = false; render(true); }
  }, e => { if (S.live === l && (e.code === 1 || !l.pos)) fail(e.code === 1 ? 'Localisation refusée. Autorisez-la pour ce site dans les réglages de l\'iPhone.' : 'Position introuvable pour l\'instant. Restez à découvert.'); },
  { enableHighAccuracy: true, timeout: 60000, maximumAge: 2000 });
}
function liveFind() {
  const l = S.live, hits = plansAt(plans(), l.pos);
  // Hors de tout parcours connu, on peut encore aller à un point choisi.
  if (!hits.length && l.free) { const p = [...l.pos, 0]; l.home = null; liveRoute(l, { name: 'Point choisi', type: mainType(), pts: [p, p], stats: { km: 0, dplus: null } }); l.km = 0; l.d = 0; l.alone = true; return livePick(); }
  if (!hits.length) { l.bad = true; l.gps = 'Aucun de vos parcours ne passe à moins de 1,5 km d\'ici. Le parcours suivi sur le Garmin doit être gardé dans « Parcours ».'; return render(); }
  l.near = hits.map(h => h.t); return liveOn(0);
}
// Parcours reconnu d'après la position ; un autre qui passe au même endroit peut être choisi.
function liveOn(n) {
  const l = S.live; l.nth = n; liveRoute(l, l.near[n]); l.home = l.pts[0];
  // Le parcours peut passer deux fois ici : on part du premier passage, et on laisse choisir l'autre.
  const turns = passes(l.pts, l.c, l.pos).filter((x, i, a) => !i || x.km - a[i - 1].km > 0.3);
  l.km = turns[0].km; l.d = turns[0].d; return liveBlock(turns, true);
}

function liveMove() {
  const l = S.live; if (l.rest) return;
  const x = locateOn(l.pts, l.c, l.pos, l.km), was = l.off.off;
  l.d = x.d; if (l.km != null) l.off = offState(l.off, x.d, l.acc);          // pas d'alerte avant d'avoir rejoint le tracé une première fois
  if (!l.off.off && x.d <= 60) l.km = x.km;
  if (l.off.off && (!was || Date.now() - l.told > 60000)) { l.told = Date.now(); say('Attention, vous êtes hors du tracé.'); }
  if (was && !l.off.off) say('Vous êtes de nouveau sur le tracé.');
  if (l.join != null && !l.joined && !l.off.off && x.d <= OFF && l.km > l.join + 0.03) { l.joined = true; l.joinedAt = Date.now(); liveRest('Vous avez rejoint le parcours. Le Garmin peut reprendre.'); }
  if (l.km != null && liveEnd(l) > 0.2 && liveEnd(l) - l.km < 0.04 && !l.done) { l.done = true; liveRest('Vous êtes arrivé.'); }
  if (l.center) map.setView(l.pos, Math.max(map.getZoom(), 15), { animate: false });
  if (liveLine) { liveLine.remove(); liveLine = null; }
  if (l.off.off) { const p = pointAt(l.pts, l.c, x.km); l.side = sideWord(bearing(l.pos, p)); liveLine = L.polyline([l.pos, [p[0], p[1]]], { color: C.ban, weight: 4, dashArray: '4 8', interactive: false }).addTo(map); }
  if (l.rest) return render();
  if (Date.now() - (l.kept || 0) > 5000) { l.kept = Date.now(); liveKeep(); }
  liveShow();
}
// Seuls les chiffres changent à chaque position : redessiner toute la page gênerait les touchers.
function liveShow() {
  const el = $('#live-now'); if (el && S.live?.stage === 'go') el.innerHTML = liveNow();
}
function liveNow() {
  const l = S.live, left = l.km == null ? liveEnd(l) : liveEnd(l) - l.km, up = l.stats.dplus == null ? null : climb(slice(l.pts, l.c, l.km ?? 0, liveEnd(l)));
  const [cls, text] = l.gps ? ['wait', esc(l.gps)] : l.done ? ['ok', 'Vous êtes arrivé.'] : l.off.off ? ['off', `Hors du tracé. Il est à ${fr(l.d)} m, vers ${l.side}.`] : l.d > 60 ? ['wait', `Le tracé est à ${l.d < 1000 ? `${fr(l.d)} m` : `${fr(l.d / 1000, 1)} km`}.`] : ['ok', 'Vous êtes sur le tracé.'];
  return `<p class="live-state ${cls}">${text}</p>
  <p class="live-nums">${l.join != null && !l.joined ? `<span><b>${fr(Math.max(0, l.join - (l.km ?? 0)), 1)}</b> km avant le parcours</span>` : ''}<span><b>${fr(Math.max(0, left), 1)}</b> km restants</span>${up == null ? '' : `<span><b>${fr(up)}</b> m à monter</span>`}</p>
  ${l.dim ? '<p class="small muted">L\'écran ne peut pas être gardé allumé ici. Dans Réglages de l\'iPhone, Luminosité et affichage, mettez « Verrouillage auto » sur « Jamais ».</p>' : ''}`;
}

/* Chemin bloqué : la suite du tracé est barrée, et on cherche comment rejoindre le parcours plus loin pour le continuer (goal 'join'), ou comment rentrer
   à l'arrivée ('home'). Deux façons à chaque fois : par les chemins déjà roulés, calculée sur l'appareil donc même sans réseau, et par tous les chemins
   de la carte, demandée à brouter.de. */
function liveBlock(turns = null, cold = false) {
  const l = S.live; if (!l.pos || l.km == null && l.d == null) return toast('Position pas encore trouvée, un instant…');
  const x = turns ? turns[0] : locateOn(l.pts, l.c, l.pos, l.km);
  l.stage = 'block'; l.block = { free: l.free, turns: turns || [x], n: 0, cold, goal: l.goal || (l.free ? 'home' : 'join'), keep: true, why: 'prive' };
  return liveRoutes();
}
async function liveRoutes() {
  const l = S.live, b = l.block; if (b.goal === 'point' && !l.dest) return livePick();
  const x = b.turns[b.n], from = [...l.pos], end = liveEnd(l), target = b.goal === 'point' ? l.dest.p : l.home || l.pts[l.pts.length - 1], far = x.d > ON_PLAN, len = b.wide ? WIDE : LEN;
  const after = Math.min(end, b.free ? x.km : x.km + len + 0.15), canJoin = !l.alone && end - after > 0.3 && !(b.free && x.d <= OFF); if (!canJoin && b.goal === 'join') b.goal = 'home'; const join = b.goal === 'join';
  Object.assign(b, { bad: b.free ? [] : far ? around(l.pts, l.c, x.km, len) : ahead(l.pts, l.c, x.km, len), ban: b.free || far ? [] : ahead(l.pts, l.c, x.km), opts: [], pick: null, busy: true, msg: '', far, canJoin, after }); const run = b.run = (b.run || 0) + 1;
  const mine = () => S.live === l && l.block === b && b.run === run;
  render(true); await new Promise(ok => setTimeout(ok, 60));
  // On est peut-être déjà sur un segment interdit, comme l'accès à une propriété : il faut pouvoir en sortir.
  const bans = segsOf(l.type).filter(s => isForbidden(s) && kmNear(s.pts, cumKm(s.pts), from).d > 40);
  const wall = b.bad.length ? [{ id: 'live', type: l.type, pts: b.bad, km: pathKm(b.bad), fwd: 'avoid', back: 'avoid' }] : [];
  const done = x.km > 0.05 && !far ? [{ pts: slice(l.pts, l.c, 0, x.km) }] : [], both = s => markOf(s, false) === 'avoid' && markOf(s, true) === 'avoid', known = rides().filter(t => hav(t.pts[0], from) < 30000);
  const clean = way => way?.length > 1 && !measure(way, [...wall, ...bans]).bad.size;
  const plain = way => analyse(way.map(p => ({ lat: p[0], lon: p[1], ele: p[2] ?? null, t: null })));
  // way : chemin nouveau ; at : km du parcours où il le reprend, ou null pour aller au départ ou au point choisi.
  const add = (k, label, way, at) => {
    if (!clean(way)) return false;
    const n = plain(way), cells = riddenCells([...known, ...done], n.pts), steps = resample(n.pts, 20), all = steps.reduce((v, r) => v + r[4], 0);
    const o = { k, label, type: l.type, pts: n.pts, stats: n.stats, way: n.pts, link: n.stats, at, cost: n.stats.km, known: steps.reduce((v, r) => v + (isRidden(cells, r) ? r[4] : 0), 0) / (all || 1) };
    if (at != null) {
      // Le chemin nouveau, puis la fin du parcours telle qu'elle était prévue.
      const rest = slice(l.pts, l.c, at, end), sum = (p, q) => p == null || l.stats.dplus == null ? null : p + q, rise = climb(rest), fall = climb([...rest].reverse());
      o.pts = [...n.pts, ...rest]; o.rest = end - at; o.cost = joinCost(n.stats.km, at - after);
      o.stats = { ...n.stats, km: +(n.stats.km + o.rest).toFixed(2), dplus: sum(n.stats.dplus, rise), dminus: sum(n.stats.dminus, fall), loop: false };
      const bad = [...measure(rest, bans).bad.keys()]; if (bad.length) o.warn = `Plus loin, le parcours passe par ${banNames(bad)}, que vous avez interdit.`;
    }
    b.opts = b.opts.filter(q => q.k !== k).concat(o);
    // Les chemins déjà roulés passent d'abord, sauf s'ils demandent un grand détour ; un choix fait à la main est gardé.
    const [own, map1] = ['own', 'map'].map(q => b.opts.find(v => v.k === q));
    if (own && map1 && map1.known > 0.95 && map1.cost <= own.cost) b.opts = [map1];
    if (!b.touched || !b.opts.some(q => q.k === b.pick)) b.pick = own && map1 && b.opts.length > 1 ? (own.cost <= map1.cost * 1.3 ? 'own' : 'map') : b.opts[0].k;
    return true;
  };
  const OWN = 'Par vos chemins déjà roulés', MAP = 'Le plus direct, par tous les chemins';
  try {
    const like = rides().filter(t => (t.type === l.type || (l.type === 'vtt' && t.type === 'gravel')) && hav(t.pts[0], from) < 30000);
    const net = like.length + done.length ? buildNetwork([...like, ...done], [...bans, ...wall]) : null, s = net && nearest(net, from);
    if (net && s.dist < 150) {
      const all = pathsFrom(net, s.node), full = (way, p) => way && [[from[0], from[1], way[0][2]], ...way, [p[0], p[1], way[way.length - 1][2]]];
      if (!join) { const e = nearest(net, target); if (e.dist < (b.goal === 'point' ? 60 : 150)) add('own', OWN, full(all.to(e.node), target), null); }
      else {
        const spots = joinSpots(l.pts, l.c, after, 0.1).map(q => ({ ...q, ...nearest(net, q.p) })).filter(q => q.dist < 25).map(q => ({ ...q, cost: joinCost(all.km(q.node), q.km - after) })).filter(q => isFinite(q.cost)).sort((p, q) => p.cost - q.cost);
        for (const q of spots.slice(0, 8)) if (add('own', OWN, full(all.to(q.node), q.p), q.km)) break;
      }
    }
  } catch (err) { console.warn('Chemins connus impossibles', err); }
  if (!mine()) return; if (b.opts.length) render(true);
  let net = true;
  try {
    const avoid = bans.filter(both).filter(s => s.pts.some(p => hav(p, from) < 10000 || hav(p, target) < 10000)), stop = Date.now() + 45000;
    const ask = async to => {
      if (!navigator.onLine) throw new Error('hors ligne');
      const go = async () => {
        try { return await brRoute(l.type, [from, to.slice(0, 2)], avoid, [], [], null, wall); }
        catch (err) { if (err.status && err.status !== 429) throw err; return withHeights(await routeThrough(l.type, [from, to.slice(0, 2)], [...avoid, ...wall])); }
      };
      return Promise.race([go(), new Promise((_, no) => setTimeout(() => no(new Error('trop long')), Math.max(1000, stop - Date.now())))]);
    };
    if (!join) { const way = await ask(target); if (!mine()) return; add('map', MAP, way, null); }
    else {
      // Quelques points de reprise, de plus en plus loin, tant qu'ils peuvent encore faire mieux à vol d'oiseau.
      let best = null, err = null;
      for (const d of [0.1, 1, 2.5, 5, 9]) {
        const km = after + d; if (km > end - 0.1) break;
        const p = pointAt(l.pts, l.c, km); if (best && joinCost(hav(from, p) / 1000, d) >= best.cost) break;
        try {
          const way = await ask(p); if (!mine()) return;
          const j = bestJoin(way, l.pts, l.c, after); if (!j || best && j.cost >= best.cost) continue;
          const part = slice(way.map(q => [q[0], q[1], q[2] ?? 0]), cumKm(way), 0, j.at);
          if (add('map', MAP, part, j.km)) { best = j; render(); }
        } catch (e) { err = e; if (!e.status) break; }
      }
      if (!best && err) throw err;
    }
  } catch (err) { console.warn('Calcul par la carte impossible', err); net = !!err.status; }
  if (!mine()) return;
  b.busy = false;
  const what = join ? 'chemin pour rejoindre le parcours' : 'chemin';
  if (!b.opts.length) b.msg = net ? `Aucun ${what} trouvé d'ici. Revenez sur vos pas jusqu'au dernier croisement, puis réessayez.` : `Pas de réseau, et aucun de vos anciens chemins ne convient. Revenez sur vos pas, puis réessayez.`;
  else if (!net) b.msg = navigator.onLine ? 'Le service de calcul n\'a pas répondu : seuls vos chemins déjà roulés sont proposés.' : 'Sans réseau, seuls vos chemins déjà roulés sont proposés.';
  else if (!b.opts.some(o => o.k === 'map')) b.msg = `Aucun autre ${what} trouvé par les chemins de la carte.`;
  render(true);
}
/* Point choisi sur la carte, sur le parcours ou ailleurs. Pour une voiture, il est déplacé sur la route ouverte aux voitures la plus proche, lue par Valhalla. */
function livePick() { const l = S.live; l.stage = 'pick'; l.was = l.dest && { ...l.dest }; l.car ??= true; l.needFit = !l.pos; render(true); }
async function liveDest(p) {
  const l = S.live, d = l.dest = { at: p, p, road: '', state: l.car ? 'wait' : 'ok', msg: '' }; render();
  if (!l.car) return;
  try {
    if (!navigator.onLine) throw new Error('hors ligne');
    const late = new Promise((_, no) => setTimeout(() => no(new Error('trop long')), 15000));
    const look = () => valhalla('/locate', { costing: 'auto', verbose: true, locations: [{ lat: p[0], lon: p[1], minimum_reachability: 50, search_filter: { min_road_class: 'residential', exclude_ferry: true } }] });
    const [j] = await Promise.race([look().catch(() => new Promise(ok => setTimeout(ok, 1500)).then(look)), late]);      // service public parfois surchargé : un second essai suffit en général
    const e = (j.edges || []).filter(q => q.correlated_lat != null).sort((a, b) => a.distance - b.distance)[0];
    if (S.live !== l || l.dest !== d) return;
    if (!e) { d.state = 'ok'; d.msg = 'Aucune route pour une voiture près de ce point. Touchez un autre endroit.'; d.none = true; return render(); }
    Object.assign(d, { p: [e.correlated_lat, e.correlated_lon], state: 'ok', road: (e.edge_info?.names || []).join(', ') });
    const m = hav(p, d.p); d.msg = `Rendez-vous sur ${d.road || 'une route sans nom'}${m > 30 ? `, à ${m < 1000 ? `${fr(m)} m` : `${fr(m / 1000, 1)} km`} du point touché` : ''}.`;
  } catch (_) { if (S.live !== l || l.dest !== d) return; d.state = 'ok'; d.msg = `Accès en voiture non vérifié : ${navigator.onLine ? 'le service des routes n\'a pas répondu' : 'pas de réseau'}. Visez une route de la carte.`; }
  render();
}
async function liveSend() {
  const { p, road } = S.live.dest, at = `${p[0].toFixed(5)},${p[1].toFixed(5)}`, text = `Rendez-vous ici${road ? `, sur ${road}` : ''} : https://www.google.com/maps/search/?api=1&query=${at} (GPS ${at.replace(',', ', ')})`;
  if (navigator.share) { try { return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Rendez-vous copié. Collez-le dans un message.'); } catch (_) { toast(`Rendez-vous : ${at}`); }
}
async function liveTake() {
  const l = S.live, b = l.block, o = b.opts.find(q => q.k === b.pick); if (!o) return;
  if (b.keep && b.ban.length) {
    const now = Date.now(), dir = { fwd: 'avoid', back: 'avoid' };
    S.segs.push({ id: uid(), name: `Chemin bloqué le ${new Date(now).toLocaleDateString('fr-FR')}`, ...dir, mark: 'avoid', why: b.why, level: null, tags: [], way: '', type: l.type, trackId: null, pts: b.ban, km: +pathKm(b.ban).toFixed(2), dplus: 0, createdAt: now, updatedAt: now });
    try { await saveSegs(); } catch (_) { toast('L\'interdiction n\'a pas pu être enregistrée sur cet appareil.'); }
  }
  const base = l.name.replace(/^(Retour|Suite|Rendez-vous), /, ''), kind = o.at != null ? 'Suite' : b.goal === 'point' ? 'Rendez-vous' : 'Retour'; if (b.goal !== 'point') l.dest = null;
  liveRoute(l, { ...o, name: l.alone ? kind : `${kind}, ${base}` }); Object.assign(l, { stage: 'go', block: null, free: false, goal: null, near: null, center: true, done: false, rest: false, km: 0, d: 0, join: o.at == null ? null : pathKm(o.way), joined: false });
  say(o.at == null ? 'Nouveau tracé. Suivez la ligne.' : 'Suivez la ligne pour rejoindre le parcours.'); liveWake(); liveKeep(); render(true);
}

function viewLive() {
  const l = S.live, b = l.block, d = l.dest;
  if (l.stage === 'pick') return `<h1>Aller à un point</h1>
  <p role="status">${!d ? 'Touchez la carte à l\'endroit voulu, sur le parcours ou ailleurs.' : d.state === 'wait' ? 'Recherche de la route la plus proche…' : d.msg || 'Point placé. Touchez ailleurs pour le déplacer.'}</p>
  <label class="check"><input type="checkbox" id="live-car"${l.car ? ' checked' : ''}> Une voiture vient me chercher</label>
  <div class="row live-main"><button class="btn" data-act="livepickback">Annuler</button><button class="btn primary" data-act="livepickok"${d && d.state === 'ok' && !d.none ? '' : ' disabled'}>Y aller</button></div>`;
  if (l.stage === 'go' && l.rest) return `<p class="live-state ok">${l.done ? 'Vous êtes arrivé.' : 'Parcours rejoint : le Garmin peut reprendre.'}</p>
  <p class="small muted">Guidage arrêté : il n'utilise plus ni le GPS ni l'écran.</p>
  <div class="row live-main"><button class="btn primary" data-act="livestop">Terminer</button>${l.done ? '' : '<button class="btn" data-act="livemore">Continuer ici</button>'}</div>
  ${d ? '<div class="row"><button class="link" data-act="livesend">Envoyer le rendez-vous</button></div>' : ''}`;
  if (l.stage === 'find') return `<h1>${l.free ? 'Aller ailleurs' : 'Chemin bloqué'}</h1><p role="status"${l.bad ? ' class="edit-msg"' : ''}>${l.gps}</p><div class="row"><button class="btn" data-act="livestop">Fermer</button></div>`;
  if (l.stage === 'go') return `<div id="live-now" role="status">${liveNow()}</div>
  <div class="row live-main"><button class="btn danger" data-act="liveblock">Chemin bloqué</button><button class="btn" data-act="livestop">Arrêter</button></div>
  <div class="row live-links">${d ? '<button class="link" data-act="livesend">Envoyer le rendez-vous</button>' : ''}<button class="link" data-act="liveelse">Aller ailleurs</button><button class="link" data-act="liveon" aria-pressed="${!!S.settings.liveOn}">Écran toujours allumé : ${S.settings.liveOn ? 'oui' : 'non'}</button><button class="link" data-act="livesound" aria-pressed="${l.sound}">Voix : ${l.sound ? 'oui' : 'non'}</button><button class="link" data-act="liveshare">Envoyer au Garmin</button></div>
  ${S.settings.liveOn ? '' : '<p class="small muted">Mode économe : l\'iPhone peut se mettre en veille. Rallumez-le aux croisements, votre position est alors remise à jour. Écran éteint, ni suivi ni voix.</p>'}`;
  const join = b.goal === 'join', point = b.goal === 'point', first = b.free ? (b.far ? `Vous en êtes à ${fr(b.turns[b.n].d)} m.` : '') : b.far ? `Vous en êtes à ${fr(b.turns[b.n].d)} m. En rouge, sa partie la plus proche, évitée par prudence.` : b.bad.length ? 'En rouge, la suite du chemin est barrée.' : 'Rien à barrer devant vous.';
  const sub = o => `${join ? `Parcours repris au km ${fr(o.at, 1)}, dans ${fr(o.link.km, 1)} km` : `${fr(o.stats.km, 1)} km`}${o.link.dplus == null ? '' : ` · ${fr(o.link.dplus)} m D+`} · ${Math.round(o.known * 100)} % déjà roulé`, cur = b.opts.find(o => o.k === b.pick), other = l.near?.length > 1 && l.near[(l.nth + 1) % l.near.length];
  return `<h1>Où aller ?</h1>
  <div class="seg3 live-goal" role="group" aria-label="Destination">${[['join', 'Le parcours', !b.canJoin], ['home', 'Le départ', !l.home], ['point', 'Un point']].map(([k, label, off]) => `<button data-act="livegoal" data-v="${k}" aria-pressed="${b.goal === k}"${off ? ' disabled' : ''}>${label}</button>`).join('')}</div>
  ${point ? `<p class="small">${d.msg || 'Point choisi sur la carte.'} <button class="link" data-act="livemove">Déplacer</button> <button class="link" data-act="livesend">Envoyer le rendez-vous</button></p>` : ''}
  <p class="small muted">${b.cold && !l.alone ? `Parcours « ${esc(l.name)} », km ${fr(b.turns[b.n].km, 1)}. ` : ''}${first}</p>
  ${b.turns.length > 1 ? `<p><button class="link" data-act="liveturn">Ce n'est pas ce passage : je suis au km ${fr(b.turns[(b.n + 1) % b.turns.length].km, 1)}</button></p>` : ''}
  ${b.cold && other ? `<p><button class="link" data-act="liveother">Je suivais un autre parcours : « ${esc(other.name)} »</button></p>` : ''}
  <div class="live-opts" role="group" aria-label="Chemins proposés">${b.opts.map(o => `<button data-act="livepick" data-k="${o.k}" aria-pressed="${o.k === b.pick}"><b>${o.label}</b><span>${sub(o)}</span></button>`).join('')}</div>
  ${b.busy ? `<p role="status">${b.opts.length ? 'Recherche d\'un chemin plus direct…' : 'Calcul du chemin…'}</p>` : ''}
  ${b.msg ? `<p class="small${b.opts.length ? ' muted' : ' edit-msg'}" role="status">${b.msg}</p>` : ''}
  ${cur?.warn ? `<p class="small edit-msg">${esc(cur.warn)}</p>` : ''}
  ${!b.busy ? `<div class="row">${b.bad.length && !b.wide ? '<button class="link" data-act="livewide">M\'éloigner davantage</button>' : ''}${b.opts.length && !b.opts.some(o => o.k === 'map') ? '<button class="link" data-act="liveretry">Réessayer</button>' : ''}</div>` : ''}
  ${b.ban.length ? `<label class="check"><input type="checkbox" id="live-keep"${b.keep ? ' checked' : ''}> Ne plus jamais proposer ce chemin</label>
  ${b.keep ? `<div class="quals">${REASONS.map(([k, label]) => `<button data-act="livewhy" data-v="${k}" aria-pressed="${b.why === k}">${label}</button>`).join('')}</div>` : ''}` : ''}
  <div class="row live-main"><button class="btn" data-act="liveback">Annuler</button>${b.opts.length ? '<button class="btn primary" data-act="livetake">Suivre ce chemin</button>' : b.busy ? '' : '<button class="btn primary" data-act="liveretry">Réessayer</button>'}</div>`;
}
function drawLive(fit) {
  const l = S.live, line = (pts, o) => trackLayer.addLayer(L.polyline(pts.map(p => [p[0], p[1]]), { interactive: false, ...o }));
  if (liveLine && l.stage !== 'go') { liveLine.remove(); liveLine = null; }
  if (l.stage === 'find') { if (l.pos) map.setView(l.pos, 15); return; }
  if (l.stage === 'pick') {
    if (!l.alone) { drawDfci(l); line(l.pts, { color: C.white, weight: 9 }); line(l.pts, { color: TYPES[l.type].color, weight: 5 }); arrowPts = l.pts; drawArrows(); }
    if (l.dest) trackLayer.addLayer(L.circleMarker(l.dest.p, { radius: 11, color: C.white, weight: 3, fillColor: LOOP_COLORS[0], fillOpacity: 1, interactive: false }).bindTooltip('Rendez-vous', { permanent: true, direction: 'top', offset: [0, -10], className: 'endtip' }));
    if (fit && l.pos) { const q = L.latLng(l.pos[0], l.pos[1]).toBounds(4000); if (l.dest) q.extend(l.dest.p); map.fitBounds(q, { padding: [10, 10] }); }
    return;
  }
  if (l.stage === 'go') {
    drawDfci(l); drawSlopes(l, []); if (!slopesOf(l)) line(l.pts, { color: TYPES[l.type].color, weight: 6 });
    drawSigns(segsOf(l.type)); drawEnds(l); arrowPts = l.pts; drawArrows();
    if (fit) { if (l.pos && l.center) map.setView(l.pos, 16); else map.fitBounds(L.latLngBounds(l.pts.map(p => [p[0], p[1]])), { padding: [30, 30] }); }
    return;
  }
  const b = l.block, cur = b.opts.find(o => o.k === b.pick);
  if (cur) drawDfci(cur);
  line(l.pts, { color: C.old, weight: 4, opacity: 0.8, dashArray: '4 8' });
  for (const o of b.opts) if (o !== cur) line(o.way, { color: LOOP_COLORS[1], weight: 4, opacity: 0.7, dashArray: '8 8' });
  if (cur) {
    if (cur.at != null) { const rest = slice(l.pts, l.c, cur.at, liveEnd(l)); line(rest, { color: C.white, weight: 9 }); line(rest, { color: TYPES[l.type].color, weight: 5 }); }
    line(cur.way, { color: C.white, weight: 10 }); line(cur.way, { color: LOOP_COLORS[0], weight: 6 }); arrowPts = cur.way; drawArrows();
    if (cur.at != null) { const p = pointAt(l.pts, l.c, cur.at); trackLayer.addLayer(L.circleMarker([p[0], p[1]], { radius: 8, color: C.white, weight: 3, fillColor: LOOP_COLORS[0], fillOpacity: 1, interactive: false }).bindTooltip('Reprise', { permanent: true, direction: 'top', offset: [0, -8], className: 'endtip' })); }
  }
  if (b.bad.length) { line(b.bad, { color: C.white, weight: 11 }); line(b.bad, { color: C.ban, weight: 7 }); }
  const goal = b.goal, home = goal === 'point' ? l.dest.p : goal === 'home' ? l.home : l.pts[l.pts.length - 1];
  trackLayer.addLayer(L.circleMarker([home[0], home[1]], { radius: 8, color: C.white, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false }).bindTooltip(goal === 'point' ? 'Rendez-vous' : goal === 'home' ? 'Départ' : 'Arrivée', { permanent: true, direction: 'bottom', offset: [0, 8], className: 'endtip' }));
  if (fit) map.fitBounds(L.latLngBounds([l.pos, ...(b.opts.length ? b.opts.flatMap(o => o.way) : b.bad)].map(p => [p[0], p[1]])), { padding: [30, 30], maxZoom: 16 });
}
document.addEventListener('visibilitychange', () => { if (!S.live) return; if (S.live.rest) return; if (document.hidden) { liveKeep(); return liveSleep(); } liveWake(); });
addEventListener('pagehide', () => { if (S.live) liveKeep(); });

/* ---------- Montées, descentes et plat ---------- */

// Portions d'une sortie ou d'une boucle selon la pente, gardées tant que le tracé et la limite du plat ne changent pas ; null sans altitude.
const slopeCache = new WeakMap();
function slopesOf(t) {
  const st = t.stats; if (st.dplus == null || (st.eleMin != null && st.eleMin === st.eleMax)) return null;
  const flat = S.settings.flat, c = slopeCache.get(t.pts);
  if (c?.flat === flat) return c.v;
  const v = slopes(t.pts, flat); slopeCache.set(t.pts, { flat, v });
  return v;
}
const FLAT_MAX = 6;
function slopeLegend(t) {
  const s = slopesOf(t); if (!s) return '';
  const opts = Array.from({ length: FLAT_MAX }, (_, i) => [String(i + 1), `moins de ${i + 1} %`]), m = marksOf(t);
  return `<div class="slopes"><ul>${Object.entries(SLOPES).map(([k, v]) => `<li style="--sc:${v.color}">${v.label} <b>${fr(s.km[k], 1)} km</b></li>`).join('')}</ul>
    <label>Plat : ${sel('data-flat', String(S.settings.flat), opts, 'flat')}</label>
    ${m.like || m.avoid ? `<p class="muted small">Sur la carte, un segment ${[m.like && 'favori est entouré de vert', m.avoid && 'interdit est entouré de pointillés noirs'].filter(Boolean).join(', un segment ')}.</p>` : ''}</div>`;
}

/* ---------- Enregistrement ---------- */

let syncTimer;
function scheduleSync() {
  const g = S.settings.gh;
  if (!g.owner || !g.repo || !g.token) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(() => doSync(true), 15000);
}
const saveSettings = () => db.setKV('settings', S.settings);
async function saveTrack(t) { t.updatedAt = Date.now(); await db.putTrack(t); scheduleSync(); }
async function saveBikes() { S.settings.bikesAt = Date.now(); await db.setKV('bikes', S.bikes); await saveSettings(); scheduleSync(); }

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3500);
}

/* ---------- Carte ---------- */

let map, dfciNet, dfciToggle, trackLayer, arrowLayer, arrowPts, arrowFocus, arrowDots, segLine, posMarker, hoverMarker, pickMarker;
const LOOP_COLORS = [C.plan, C.plan2, C.plan3];
function initMap() {
  map = L.map('map', { zoomControl: false, renderer: L.canvas({ tolerance: 10 }) }).setView([46.6, 2.4], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  map.attributionControl.setPrefix(false);
  const geopf = (layer, fmt) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=image/${fmt}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
  const base = {
    'Topographique': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap, SRTM · OpenTopoMap' }),
    'Vélo et VTT': L.tileLayer('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', { maxZoom: 20, attribution: '© OpenStreetMap · CyclOSM' }),
    'Plan IGN': L.tileLayer(geopf('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png'), { maxZoom: 19, attribution: '© IGN' }),
    'Satellite IGN': L.tileLayer(geopf('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg'), { maxZoom: 19, attribution: '© IGN' }),
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }),
  };
  (base[S.settings.base] || base['Topographique']).addTo(map);
  // Pistes DFCI sous les tracés : toutes celles de la carte (au choix, et toujours pendant la modification d'un tracé), et la bande jaune du tracé choisi.
  for (const [pane, z] of [['dfcinet', 380], ['dfci', 390]]) { const el = map.createPane(pane); el.style.zIndex = z; el.style.pointerEvents = 'none'; }
  dfciNet = L.layerGroup().addTo(map); dfciToggle = L.layerGroup();
  if (S.settings.dfci) dfciToggle.addTo(map);
  L.control.layers(base, { 'Pistes DFCI': dfciToggle }, { position: 'topright' }).addTo(map);
  const flip = on => e => { if (e.layer !== dfciToggle) return; S.settings.dfci = on; saveSettings(); drawNet(); if (on && map.getZoom() < NET_ZOOM) toast('Zoomez sur la carte pour voir les pistes DFCI.'); };
  map.on('overlayadd', flip(true)); map.on('overlayremove', flip(false)); map.on('moveend', drawNet);
  map.on('baselayerchange', e => { S.settings.base = e.name; saveSettings(); });
  trackLayer = L.layerGroup().addTo(map);
  map.on('moveend', drawArrows);
  // Dans la rubrique Idées, un clic sur la carte place le point de départ de la boucle à créer.
  map.on('dragstart', () => { if (S.live) S.live.center = false; });
  map.on('click', e => {
    if (S.live) { if (S.live.stage === 'pick') liveDest([e.latlng.lat, e.latlng.lng]); return; }
    if (S.edit) return editTap([e.latlng.lat, e.latlng.lng]);
    if (S.picking) { S.picking.p = [e.latlng.lat, e.latlng.lng]; return render(); }
    if (S.drawing) return drawTap([e.latlng.lat, e.latlng.lng]);
    if (S.tracing) return traceTap([e.latlng.lat, e.latlng.lng]);
    if (S.segEdit) return segTap([e.latlng.lat, e.latlng.lng]);
    if (S.segOn) pickSeg(null);      // toucher la carte efface la surbrillance
    if (S.sel || !((S.tab === 'idees' && S.step === 'loop') || (S.tab === 'carte' && S.idea.start === 'pick'))) return;
    if (S.idea.how !== 'loop' && S.idea.start !== 'pick') return;
    S.pick = [e.latlng.lat, e.latlng.lng]; S.idea.start = 'pick'; showPick();
    if (S.tab === 'carte') toast('Départ placé. Revenez à « Idées » pour lancer la recherche.'); else render();
  });
}

// Traces masquées pour voir les chemins du fond de carte : au choix (retenu sur l'appareil), ou le temps de regarder une note.
const bare = () => S.bareOnce || !!S.settings.bare;
function drawBareBtn(show) { const b = $('#bare'); b.hidden = !show; b.textContent = bare() ? 'Afficher les traces' : 'Masquer les traces'; }
// Notes encore à placer : un repère à toucher.
function drawNotes() {
  for (const n of openNotes()) trackLayer.addLayer(L.circleMarker(n.pos, { radius: 9, color: C.white, weight: 3, fillColor: C.plan, fillOpacity: 1, bubblingMouseEvents: false }).bindPopup(esc(noteWords(n.q) || n.text)));
}

// Quand une sortie est choisie ou qu'un parcours est proposé dans Idées, lui seul est tracé : les autres sorties le rendraient illisible.
function drawTracks(fit) {
  trackLayer.clearLayers(); hoverMarker = segLine = arrowLayer = arrowPts = arrowFocus = arrowDots = null;
  drawNet();
  showPick(); drawBareBtn(false);
  if (S.live) return drawLive(fit);
  if (S.picking) return drawPicking(fit);
  if (S.drawing) return drawDrawing(fit);
  if (S.tracing) return drawTracing(fit);
  if (S.edit) return drawEdit(fit);
  const planMap = S.tab === 'parcours' || (S.tab === 'carte' && S.mapOf === 'parcours');
  const showLoops = !S.sel && !!S.loops?.length && (S.tab === 'idees' || (S.tab === 'carte' && S.loopMap));
  const selected = S.tracks.filter(t => t.id === S.sel);
  // Dans Idées, seuls les tracés qui conviennent sont montrés ; pour créer, la carte reste vide.
  const asking = S.tab === 'idees' && !!S.step;
  const list = S.sel ? selected : showLoops || S.segList ? [] : asking ? (choosing() ? ideaList().shown.map(r => r.t) : []) : planMap ? plansShown() : visible();
  const all = !S.sel && !showLoops && !S.segList && !planMap && !asking, hide = all && bare(); let selLine;
  drawBareBtn(all);
  for (const t of hide ? [] : list) {
    const isSel = t.id === S.sel, color = TYPES[t.type].color;
    const line = L.polyline(t.pts.map(p => [p[0], p[1]]), { color, weight: isSel ? 6 : 4, opacity: 0.9 });
    if (!S.segEdit) line.on('click', () => asking && S.step === 'from' ? openFrom(t.id) : openTrack(t.id)).bindTooltip(esc(t.name), { sticky: true });
    trackLayer.addLayer(line);
    if (isSel) { if (!S.segEdit) { drawDfci(t); drawPicked(); } drawSlopes(t, S.segEdit ? [] : shownSegs(t).map(s => ({ pts: s.pts, mark: mainMark(s) }))); }
    if (!isSel) trackLayer.addLayer(L.circleMarker([t.pts[0][0], t.pts[0][1]], { radius: 5, color: C.white, weight: 2, fillColor: color, fillOpacity: 1, interactive: false }));
    if (isSel) { selLine = line; drawSigns(S.segEdit ? segsOf(t.type) : shownSegs(t)); drawEnds(t); if (!S.segEdit) drawPickedEnds(); arrowPts = t.pts; drawArrows(); }
  }
  if (!S.sel && S.tab === 'idees' && S.step === 'loop' || showLoops) drawArea();
  if (showLoops) {
    S.loops.forEach((lp, i) => {
      const on = i === S.loopSel;
      const line = L.polyline(lp.pts.map(p => [p[0], p[1]]), { color: LOOP_COLORS[i], weight: on ? 6 : 4, opacity: on ? 1 : 0.6, dashArray: on ? null : '8 8', bubblingMouseEvents: false });
      line.on('click', () => { S.loopSel = i; render(); }); trackLayer.addLayer(line);
    });
    // La boucle choisie passe au-dessus des autres, puis les départs.
    const cur = S.loops[S.loopSel]; if (cur) { drawDfci(cur); drawSlopes(cur, marksOf(cur).parts); arrowPts = cur.pts; drawArrows(); }
    S.loops.forEach((lp, i) => trackLayer.addLayer(L.circleMarker([lp.pts[0][0], lp.pts[0][1]], { radius: i === S.loopSel ? 8 : 6, color: C.white, weight: 2, fillColor: LOOP_COLORS[i], fillOpacity: 1, interactive: false })));
    if (cur) drawSigns(segsOf(cur.type));
    if (fit) { map.fitBounds(L.latLngBounds(S.loops.flatMap(lp => lp.pts.map(p => [p[0], p[1]]))), { padding: [30, 30] }); return; }
  }
  if (S.segEdit) drawSegEdit();
  else if (!S.sel) {
    if (S.segList) drawPicked();
    for (const s of S.tab === 'idees' || showLoops || planMap ? [] : segsOf(S.segList ? '' : S.f.type)) { drawSeg(s.pts, mainMark(s), s); drawSigns([s]); }
    if (S.segList) drawPickedEnds();
  }
  if (all && S.tab !== 'idees') drawNotes();
  const target = S.segFit && S.segs.find(s => s.id === S.segFit && !s.d); S.segFit = null;
  if (target) return map.fitBounds(L.latLngBounds(target.pts.map(p => [p[0], p[1]])), { padding: [30, 30], maxZoom: 16 });
  if (S.segList && !S.sel) { const all = segsOf(); if (fit && all.length) map.fitBounds(L.latLngBounds(all.flatMap(s => s.pts.map(p => [p[0], p[1]]))), { padding: [30, 30] }); return; }
  if (selLine) { if (fit) map.fitBounds(selLine.getBounds(), { padding: [30, 30] }); }
  else if (fit && list.length) map.fitBounds(L.latLngBounds(list.flatMap(t => t.pts.map(p => [p[0], p[1]]))), { padding: [30, 30] });
}

// Panneau sur chaque segment interdit, étoile sur chaque segment favori ; les toucher dit le sens et la raison, sauf pendant le choix d'une portion ou une retouche, où l'on vise la carte.
const SIGNS = {
  like: { word: 'favori', both: 'Favori dans les deux sens', svg: `<circle cx="13" cy="13" r="12" fill="${C.white}" stroke="${C.like}" stroke-width="2"/><path d="M13 4.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8-5.2-2.9-5.2 2.9 1.2-5.8-4.4-4 5.9-.7z" fill="${C.star}" stroke="${C.starEdge}" stroke-width="1" stroke-linejoin="round"/>` },
  avoid: { word: 'interdit', both: 'Interdit dans les deux sens', svg: `<circle cx="13" cy="13" r="12" fill="${C.ban}" stroke="${C.white}" stroke-width="2"/><rect x="5.5" y="10.5" width="15" height="5" rx="1" fill="${C.white}"/>` },
};
function drawSigns(segs) {
  for (const s of segs) for (const [k, sign] of Object.entries(SIGNS)) {
    const ways = waysOf(s.pts).filter(w => markOf(s, w.back) === k); if (!ways.length) continue;
    const p = signAt(s, k), why = k === 'avoid' && reasonLabel(whyOf(s)), free = !S.segEdit && !S.edit && !S.tracing;
    const icon = L.divIcon({ className: 'sign', iconSize: [26, 26], html: `<svg viewBox="0 0 26 26" aria-hidden="true">${sign.svg}</svg>` });
    const m = L.marker([p[0], p[1]], { icon, interactive: free, keyboard: free, title: free ? `${MARKS[k].label} : ${s.name}` : '' });
    if (free) m.bindPopup(`<b>${esc(s.name)}</b><br>${ways.length > 1 ? sign.both : `${ways[0].label} : ${sign.word}`}${why ? `<br>Raison : ${why.toLowerCase()}` : ''}`, { maxWidth: 190, autoPanPaddingTopLeft: [70, 12], autoPanPaddingBottomRight: [60, 12] });
    trackLayer.addLayer(m);
  }
}

// Segment choisi dans la liste : un large contour noir sous le tracé, avec son début et sa fin. Il vaut pour la page où il a été choisi.
const picked = () => S.segOn && S.segOn.on === S.sel ? S.segs.find(s => s.id === S.segOn.id && !s.d) : null;
function drawPicked() {
  const s = picked(); if (!s) return;
  for (const [color, weight] of [[C.ink, 28], [C.white, 20]]) trackLayer.addLayer(L.polyline(s.pts.map(p => [p[0], p[1]]), { color, weight, opacity: 1, interactive: false }));
}
function drawPickedEnds() {
  const s = picked(); if (!s) return;
  for (const [p, label] of [[s.pts[0], 'Début'], [s.pts[s.pts.length - 1], 'Fin']]) trackLayer.addLayer(L.circleMarker([p[0], p[1]], { radius: 7, color: C.white, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false }).bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -8], className: 'endtip' }));
}
/** Sans redessiner la page : un nom est peut-être en cours de saisie. La carte ne bouge que si le segment n'y est pas visible. */
function pickSeg(id) {
  const s = S.segs.find(x => x.id === id && !x.d); S.segOn = s ? { id, on: S.sel } : null;
  for (const el of document.querySelectorAll('[data-seg]')) el.classList.toggle('on', el.dataset.seg === id);
  if (s && !inView(s.pts)) S.segFit = id;
  drawTracks();
}

// Un segment marqué : trait coloré bordé de blanc, en pointillés quand il est à éviter, gris quand il est sans avis.
function drawSeg(pts, mark, s) {
  const ll = pts.map(p => [p[0], p[1]]);
  trackLayer.addLayer(L.polyline(ll, { color: C.white, weight: 9, opacity: 0.9, interactive: false }));
  const line = L.polyline(ll, { color: MARKS[mark]?.color || C.old, weight: 5, opacity: 1, dashArray: mark === 'avoid' ? '3 9' : null, interactive: !!s });
  if (s) line.bindTooltip(`${esc(s.name)}${waysOf(s.pts).filter(w => markOf(s, w.back)).map(w => `<br>${w.label} : ${MARKS[markOf(s, w.back)].label.toLowerCase()}`).join('')}`, { sticky: true }).on('click', () => { if (S.tracks.some(t => t.id === s.trackId)) openTrack(s.trackId); });
  trackLayer.addLayer(line);
}
/**
 * Tracé choisi : une couleur par pente, bordé de blanc. Les segments marqués l'entourent d'un contour au lieu de le recouvrir,
 * car le vert d'un segment apprécié se confondrait avec celui du plat. Sans altitude, le trait garde sa couleur et les segments le recouvrent.
 */
function drawSlopes(t, marked) {
  const s = slopesOf(t);
  if (!s) { for (const p of marked) drawSeg(p.pts, p.mark); return; }
  const line = (pts, o) => trackLayer.addLayer(L.polyline(pts.map(p => [p[0], p[1]]), { opacity: 1, interactive: false, ...o }));
  for (const p of marked) line(p.pts, { color: MARKS[p.mark]?.color || C.old, weight: 16, dashArray: p.mark === 'avoid' ? '3 9' : null, lineCap: 'butt' });
  // Le tracé recouvre la partie roulée du segment : il ne reste de ce trait que les chemins jamais pris.
  for (const p of marked) { line(p.pts, { color: C.white, weight: 10 }); line(p.pts, { color: MARKS[p.mark]?.color || C.old, weight: 5, dashArray: '8 8' }); }
  line(t.pts, { color: C.white, weight: 10 });
  for (const r of s.runs) line(r.pts, { color: SLOPES[r.k].color, weight: 6 });
}

/* Pistes DFCI */
const DFCI = { fill: C.dfci, edge: C.dfciEdge }, NET_ZOOM = 12;
const dfciRenderers = {}, dfciLines = new Map();
const dfciLine = (ll, pane, color, weight) => L.polyline(ll, { pane, renderer: dfciRenderers[pane] ||= L.canvas({ pane }), color, weight, opacity: 1, lineCap: 'butt', interactive: false });
/** Bande jaune sous les portions du tracé qui suivent une piste DFCI (absente pendant le marquage d'un segment, lui aussi en jaune) ; les pistes sont demandées à l'IGN la première fois. */
function drawDfci(t) {
  const d = dfciOf(t.pts); if (!d) return askDfci(t.pts);
  for (const [color, weight] of [[DFCI.edge, 16], [DFCI.fill, 14]]) for (const r of d.runs) trackLayer.addLayer(dfciLine(r.pts.map(p => [p[0], p[1]]), 'dfci', color, weight));
}
const dfciAsked = new WeakMap();               // tracé -> 'wait' ou heure de l'échec
async function askDfci(pts) {
  const was = dfciAsked.get(pts); if (was === 'wait' || Date.now() - (was || 0) < 60000) return;
  dfciAsked.set(pts, 'wait');
  const ok = await loadFor(pts); dfciAsked.set(pts, ok ? 0 : Date.now());
  if (ok) drawTracks(); fillDfci();
}
/** Toutes les pistes DFCI de la partie visible. */
async function drawNet() {
  dfciNet.clearLayers();
  if (!(map.hasLayer(dfciToggle) || S.edit) || map.getZoom() < NET_ZOOM) return;
  const b = map.getBounds(), keys = tilesIn({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() });
  const missing = keys.some(k => !linesOf(k));
  for (const k of keys) if (linesOf(k)) {
    if (!dfciLines.has(k)) dfciLines.set(k, [DFCI.edge, DFCI.fill].map(color => dfciLine(linesOf(k), 'dfcinet', color, 3)));
    dfciLines.get(k).forEach((l, i) => dfciNet.addLayer(l.setStyle({ weight: (map.getZoom() < 14 ? [3.5, 2] : [6, 3])[i] })));      // plus fin de loin, où les pistes se serrent
  }
  if (missing && await loadDfci(keys)) drawNet();
}
const dfciTarget = el => el.dataset.dfci === 'edit' ? S.edit?.cand || S.edit : el.dataset.dfci === 'loop' ? S.loops?.[el.dataset.n] : S.tracks.find(t => t.id === S.sel);
/** Remplit les emplacements prévus dans la page, sans la redessiner : les pistes arrivent parfois après elle. */
function fillDfci() {
  for (const el of document.querySelectorAll('[data-dfci]')) {
    const t = dfciTarget(el); if (!t) continue;
    const d = dfciOf(t.pts); if (!d) askDfci(t.pts);
    const pct = d && Math.round(d.share * 100);
    el.innerHTML = d ? (d.km >= 0.1 ? `<i></i>DFCI <b>${fr(d.km, 1)} km</b>, ${pct ? `${pct} %` : 'moins de 1 %'} du tracé` : 'Pas de piste DFCI')
      : dfciAsked.get(t.pts) === 'wait' ? 'Recherche des pistes DFCI…' : 'Pistes DFCI indisponibles : la carte de l\'IGN ne répond pas.';
  }
  for (const el of document.querySelectorAll('[data-pref]')) if (S.loops?.[el.dataset.pref]) el.innerHTML = prefHtml(S.loops[el.dataset.pref]);
  const g = !S.segEdit && $('#dfciband'), d = g && dfciOf(S.tracks.find(t => t.id === S.sel)?.pts || []); if (!d) return;
  const km = +g.dataset.km, x = v => PROFILE.l + Math.min(1, v / km) * (PROFILE.W - PROFILE.l - PROFILE.r);
  g.innerHTML = d.runs.map(r => `<rect x="${x(r.a).toFixed(1)}" y="${g.dataset.y}" width="${Math.max(1, x(r.b) - x(r.a)).toFixed(1)}" height="5" fill="${DFCI.fill}" stroke="${DFCI.edge}" stroke-width=".8"/>`).join('');
}

// Portion en cours de choix, redessinée pendant le déplacement des curseurs : un contour jaune, pour garder visibles les couleurs de pente.
function drawSegEdit() {
  if (segLine) { segLine.remove(); segLine = null; }
  if (!S.segEdit.hasA) return;
  const e = S.segEdit, t = S.tracks.find(x => x.id === S.sel), c = cumKm(t.pts), ll = segRange().map(p => [p[0], p[1]]), stroke = (pts, color, weight, lineCap = 'round') => L.polyline(pts, { color, weight, lineCap, opacity: 1, interactive: false }), end = (p, label) => L.circleMarker(p, { radius: 8, color: C.white, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false }).bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -8], className: 'endtip' });
  const runs = (slopesOf(t)?.runs || [{ k: '', a: 0, b: Infinity }]).map(r => ({ k: r.k, a: Math.max(r.a, e.a), b: Math.min(r.b, e.b) })).filter(r => r.b > r.a)
    .map(r => stroke(slice(t.pts, c, r.a, r.b).map(p => [p[0], p[1]]), SLOPES[r.k]?.color || TYPES[t.type].color, 6));
  for (const way of Object.values(e.ext || {})) for (const r of way ? slopes(way, S.settings.flat).runs : []) runs.push(stroke(r.pts.map(p => [p[0], p[1]]), SLOPES[r.k].color, 6));
  segLine = L.layerGroup([stroke(ll, C.ink, 20), stroke(ll, C.star, 17), stroke(ll, C.white, 9), ...runs, end(ll[0], 'Début'), ...(pathKm(segRange()) > 0.01 ? [end(ll[ll.length - 1], 'Fin')] : [])]).addTo(trackLayer);
  drawArrows();
}

// Sens de parcours du tracé choisi. Redessiné après chaque déplacement ou zoom, car les flèches sont réparties selon l'écran.
function drawArrows() {
  if (arrowLayer) { trackLayer.removeLayer(arrowLayer); arrowLayer = null; }
  if (!arrowPts) return;
  const z = map.getZoom(), b = map.getPixelBounds(), xy = arrowPts.map(p => { const q = map.project([p[0], p[1]], z); return [q.x, q.y]; });
  const tri = ({ x, y, ux, uy }) => [[10, 0], [-7, 7], [-3, 0], [-7, -7]].map(([f, r]) => map.unproject([x + ux * f - uy * r, y + uy * f + ux * r], z));
  const dots = (arrowDots || []).map(p => map.project([p[0], p[1]], z));
  arrowLayer = L.layerGroup(arrowsOn(xy, { x0: b.min.x, y0: b.min.y, x1: b.max.x, y1: b.max.y }, arrowFocus).filter(a => !dots.some(q => Math.hypot(q.x - a.x, q.y - a.y) < 14))      // les points posés sur le tracé restent visibles
    .map(a => L.polygon(tri(a), { color: C.white, weight: 2, fillColor: C.ink, fillOpacity: 1, interactive: false, smoothFactor: 0 }))).addTo(trackLayer);
}
// Départ et arrivée nommés sur le tracé choisi ; sous les points, car « Début » et « Fin » d'un segment s'écrivent au-dessus.
function drawEnds(t) {
  const end = (p, label, direction = 'bottom') => trackLayer.addLayer(L.circleMarker([p[0], p[1]], { radius: 8, color: C.white, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false }).bindTooltip(label, { permanent: true, direction, offset: direction === 'left' ? [-8, 0] : [0, 8], className: 'endtip' }));
  if (t.stats.loop) return end(t.pts[0], 'Départ et arrivée');
  end(t.pts[t.pts.length - 1], 'Arrivée', 'left'); end(t.pts[0], 'Départ');
}

function showPos() {
  if (!S.pos) return;
  if (!posMarker) posMarker = L.circleMarker(S.pos, { radius: 8, color: C.white, weight: 3, fillColor: C.me, fillOpacity: 1 }).addTo(map).bindTooltip('Vous êtes ici');
  posMarker.setLatLng(S.pos);
}

function showPick() {
  const p = S.picking ? S.picking.p : S.pick;
  if (!p) { if (pickMarker) pickMarker.remove(); pickMarker = null; return; }
  if (!pickMarker) pickMarker = L.circleMarker(p, { radius: 10, color: C.white, weight: 3, fillColor: C.plan, fillOpacity: 1, interactive: false }).addTo(map);
  pickMarker.setLatLng(p);
}

/* Choix du départ sur téléphone : la carte occupe l'écran, centrée sur la position, avec un cercle de 5 km pour repère.
   S.picking garde le point en cours (p), l'état de la localisation (gps) et de quoi revenir en arrière. */
const PICK_KM = 5;
const isPhone = () => innerWidth < 900;
function openPick(start = S.idea.start) {
  S.picking = { p: S.pick, start, gps: '', scroll: $('#panel').scrollTop };
  render(true); pickLocate();
}
function pickLocate() {
  const k = S.picking, failed = msg => { if (S.picking === k) { k.gps = msg; render(); } };
  if (!navigator.geolocation) return failed('La localisation n\'est pas disponible sur cet appareil. Déplacez la carte à la main.');
  k.gps = 'Recherche de votre position…'; render();
  navigator.geolocation.getCurrentPosition(g => {
    S.pos = [g.coords.latitude, g.coords.longitude]; showPos();
    if (S.picking === k) { k.gps = ''; render(true); }
  }, () => failed('Position introuvable. Autorisez la localisation pour ce site dans les réglages de l\'iPhone, ou déplacez la carte à la main.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function closePick(ok) {
  const k = S.picking; S.picking = null;
  if (ok) { S.pick = k.p; S.idea.start = 'pick'; } else S.idea.start = k.start;
  render(); $('#panel').scrollTop = k.scroll;
}
function drawPicking(fit) {
  if (S.pos) trackLayer.addLayer(L.circle(S.pos, { radius: PICK_KM * 1000, color: C.me, weight: 2, dashArray: '6 6', fillOpacity: 0.05, interactive: false }));
  if (!fit) return;
  // Sans position connue, la carte s'ouvre sur le départ de la dernière sortie plutôt que sur toute la France.
  const last = S.tracks.reduce((a, t) => !a || (t.date || '') > (a.date || '') ? t : a, null), c = S.pos || S.picking.p || last?.pts[0];
  if (!c) return;
  const b = L.latLng(c[0], c[1]).toBounds(PICK_KM * 2000);
  if (S.picking.p) b.extend(S.picking.p);
  map.fitBounds(b, { padding: [4, 4] });
}
const pickDist = p => S.pos ? `à ${fr(hav(S.pos, p) / 1000, 1)} km de vous` : '';
function viewPick() {
  const { p, gps } = S.picking;
  return `<h1>Point de départ</h1>
  <p class="${p ? '' : 'muted'}">${p ? `<b>Départ placé${S.pos ? ' ' + pickDist(p) : ''}.</b> Touchez ailleurs pour le déplacer.` : `Touchez la carte à l'endroit du départ.${S.pos ? ` Le cercle bleu marque ${PICK_KM} km autour de vous.` : ''}`}</p>
  ${gps ? `<p class="muted small">${gps}</p>` : ''}
  <div class="row"><button class="btn" data-act="pickcancel">Annuler</button><button class="btn primary" data-act="pickok"${p ? '' : ' disabled'}>Partir d'ici</button></div>`;
}

/* Zone ou points de passage d'un tracé à créer, posés en touchant la carte.
   S.drawing = { key: 'zone' | 'vias', pts, gps, scroll } ; les points ne remplacent ceux de la demande (S.idea) qu'une fois validés. */
const VIA_MAX = 30;
const DRAWN = {
  zone: { title: 'Zone du tracé', min: ZONE_MIN, max: ZONE_MAX, ok: 'Valider la zone', full: `${ZONE_MAX} points au plus. Faites glisser un point pour changer la zone.` },
  vias: { title: 'Points de passage', min: 2, max: VIA_MAX, ok: 'Valider les points', full: `${VIA_MAX} points au plus.` },
};
function openDraw() {
  const key = S.idea.how === 'zone' ? 'zone' : 'vias', k = S.drawing = { key, pts: [...S.idea[key]], gps: '', scroll: $('#panel').scrollTop };
  render(true); if (!k.pts.length && (isPhone() || (!S.pos && map.getZoom() < 11))) drawLocate();
}
function drawLocate() {
  const k = S.drawing, failed = msg => { if (S.drawing === k) { k.gps = msg; render(); } };
  if (!navigator.geolocation) return failed('La localisation n\'est pas disponible sur cet appareil. Déplacez la carte à la main.');
  k.gps = 'Recherche de votre position…'; render();
  navigator.geolocation.getCurrentPosition(g => {
    S.pos = [g.coords.latitude, g.coords.longitude]; showPos();
    if (S.drawing === k) { k.gps = ''; render(); map.setView(S.pos, 13); }
  }, () => failed('Position introuvable. Déplacez la carte à la main.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function drawTap(p) {
  const k = S.drawing, D = DRAWN[k.key];
  if (k.pts.length >= D.max) return toast(D.full);
  k.pts.push(p); render();
}
function closeDraw(ok) {
  const k = S.drawing; S.drawing = null;
  if (ok) { S.idea[k.key] = k.pts; S.loops = null; S.loopMsg = ''; }
  render(); $('#panel').scrollTop = k.scroll;
}
const areaShape = (key, pts) => key === 'zone' ? L.polygon(outline(pts), { color: C.plan, weight: 3, dashArray: '8 6', fillOpacity: 0.08, interactive: false }) : null;
function drawDrawing(fit) {
  const k = S.drawing, shape = k.pts.length > 1 && areaShape(k.key, k.pts); if (shape) trackLayer.addLayer(shape);
  k.pts.forEach((p, n) => {
    const m = L.marker(p, { draggable: true, keyboard: false, icon: L.divIcon({ className: 'viapt', iconSize: [30, 30], html: String(n + 1) }) });
    m.on('drag', () => { k.pts[n] = [m.getLatLng().lat, m.getLatLng().lng]; if (shape) shape.setLatLngs(outline(k.pts)); });
    m.on('dragend', () => render());
    trackLayer.addLayer(m);
  });
  if (!fit) return;
  if (k.pts.length) return map.fitBounds(L.latLngBounds(k.pts), { padding: [40, 40], maxZoom: 15 });
  homeView();
}
// Zone ou points validés, rappelés sous les itinéraires proposés.
function drawArea() {
  const i = S.idea; if (i.how === 'loop') return;
  const key = i.how === 'zone' ? 'zone' : 'vias', pts = i[key], shape = pts.length > 1 && areaShape(key, pts); if (shape) trackLayer.addLayer(shape);
  if (key === 'vias') pts.forEach((p, n) => trackLayer.addLayer(L.marker(p, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'viapt small', iconSize: [22, 22], html: String(n + 1) }) })));
}
function viewDraw() {
  const { key, pts, gps } = S.drawing, D = DRAWN[key], n = pts.length, left = D.min - n;
  const say = key === 'zone' ? (left > 0 ? `Touchez la carte pour poser les coins de la zone : ${ZONE_MIN} à ${ZONE_MAX} points.` : `<b>Zone de ${fr(areaKm2(outline(pts)), 1)} km².</b> ${n < ZONE_MAX ? 'Ajoutez un point ou faites' : 'Faites'} glisser un point pour l'ajuster.`)
    : n ? `<b>${plural(n, 'point')}.</b> Touchez la carte pour en ajouter, faites glisser un point pour le déplacer.` : 'Touchez la carte à chaque endroit où vous voulez passer.';
  return `<h1>${D.title}</h1>
  <p role="status">${say}</p>
  ${gps ? `<p class="muted small">${gps}</p>` : ''}
  ${n ? `<div class="row draw-tools"><button class="btn" data-act="drawundo">Enlever le dernier</button><button class="btn" data-act="drawclear">Tout effacer</button></div>` : ''}
  <div class="row"><button class="btn" data-act="drawcancel">Annuler</button><button class="btn primary" data-act="drawok"${left > 0 ? ' disabled' : ''}>${D.ok}</button></div>`;
}

// forFilter : position demandée par le filtre de proximité ; la carte cadre alors les sorties trouvées, et le filtre est retiré en cas d'échec.
function locate(forFilter = false) {
  const failed = msg => { toast(msg); if (forFilter) { S.f.near = ''; render(); } };
  if (!navigator.geolocation) return failed('La localisation n\'est pas disponible sur cet appareil.');
  toast('Recherche de votre position…');
  navigator.geolocation.getCurrentPosition(p => {
    S.pos = [p.coords.latitude, p.coords.longitude]; showPos();
    if (S.f.sort === 'date') S.f.sort = 'near';
    if (!S.sel) map.setView(S.pos, Math.max(map.getZoom(), 11));
    toast('Position trouvée. Les sorties sont classées par proximité.'); render(forFilter);
  }, () => failed('Position introuvable. Autorisez la localisation pour ce site dans les réglages du navigateur.'), { enableHighAccuracy: true, timeout: 15000 });
}

/* ---------- Import, export, partage ---------- */

// Un fichier horodaté est une activité, sauf s'il est importé depuis « Parcours » : c'est alors un tracé à suivre, même enregistré par quelqu'un d'autre.
async function importFiles(files) {
  if (S.edit || S.tracing) return toast('Terminez d\'abord la modification en cours.');
  const txt = files.filter(f => /\.(txt|text)$/i.test(f.name) || f.type === 'text/plain'); files = files.filter(f => !txt.includes(f));
  for (const f of txt) await importNotes(await f.text());
  if (!files.length) return;
  let added = 0, planned = 0, dup = 0, bad = 0; const fresh = [], asPlan = S.tab === 'parcours';
  for (const file of files) {
    try {
      for (const g of parseGpx(await file.text(), file.name)) {
        const type = importType(g.type), { pts, stats } = analyse(g.raw, onFoot(type) ? 0.3 : 0.5), plan = asPlan || !stats.mov;
        const same = S.tracks.find(t => isPlan(t) === plan && hav(t.pts[0], pts[0]) < 150 && Math.abs(t.stats.km - stats.km) < 0.3 && Math.abs((t.stats.dplus || 0) - (stats.dplus || 0)) < 30);
        if (same) { dup++; continue; }
        const date = plan ? null : g.date;
        const t = { id: uid(), name: g.name, type, typeSure: !!g.type, date, pts, stats: plan ? { ...stats, mov: null } : stats, sector: 'À classer', startLabel: '',
          bikeId: defBike(type, date), status: plan ? 'afaire' : 'fait', diff: null, notes: '', createdAt: Date.now(), ...(TYPES[type].run && !plan ? { run: effort(g.raw) } : {}) };
        S.tracks.push(t); fresh.push(t); await saveTrack(t); if (plan) planned++; else added++;
      }
    } catch (e) { bad++; console.warn(file.name, e); }
  }
  toast([added && `${added} sortie${added > 1 ? 's' : ''} importée${added > 1 ? 's' : ''}`, planned && `${planned} parcours mémorisé${planned > 1 ? 's' : ''} dans « Parcours »`, dup && `${dup} déjà présent${dup > 1 ? 's' : ''}`, bad && `${bad} fichier${bad > 1 ? 's' : ''} illisible${bad > 1 ? 's' : ''}`].filter(Boolean).join(' · ') || 'Aucun fichier GPX reconnu');
  if (fresh.length) { S.sel = null; S.tab = added ? 'sorties' : 'parcours'; S.pType = ''; render(true); locateSectors(fresh); }
}

// Commune et rue du point de départ, demandées au service de géocodage d'OpenStreetMap (une requête par seconde au plus).
async function locateSectors(list) {
  for (const t of list) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=fr&lat=${t.pts[0][0]}&lon=${t.pts[0][1]}`);
      const a = (await r.json()).address || {};
      const commune = a.village || a.town || a.city || a.municipality || a.hamlet || '';
      t.startLabel = [a.road, commune].filter(Boolean).join(', ');
      if (commune && t.sector === 'À classer') t.sector = commune;
      await saveTrack(t); render();
    } catch (e) { /* hors ligne : le secteur reste à classer */ }
    await new Promise(r => setTimeout(r, 1100));
  }
}

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'parcours';

function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const gpxFile = (t, type = 'application/gpx+xml') => new File([buildGpx(t)], slug(t.name) + '.gpx', { type });

// Safari refuse certains types de fichier dans la feuille de partage : on essaie plusieurs déclarations
// du même fichier .gpx (iOS choisit les applications proposées d'après l'extension du nom).
async function shareTrack(t) {
  if (navigator.canShare) {
    for (const type of ['application/gpx+xml', 'application/xml', 'text/xml', 'application/octet-stream', 'text/plain']) {
      const file = gpxFile(t, type);
      if (!navigator.canShare({ files: [file] })) continue;
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === 'AbortError') return; break; }
    }
  }
  const file = gpxFile(t); download(file, file.name);
  toast('Partage direct indisponible ici : le fichier GPX a été téléchargé.');
}

// Sur iPhone, Garmin Connect n'apparaît jamais dans le partage ouvert par une application web, quel que soit le type déclaré :
// il ne prend un GPX que depuis Fichiers (constaté par Papy). La fenêtre reste ouverte derrière le partage pour montrer la suite.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let garminTrack = null;
function sendGarmin(t) {
  garminTrack = t;
  const d = $('#garmin-send');
  d.innerHTML = `<h2 id="garmin-send-t">Envoyer vers Garmin</h2>
  ${IOS ? `<p>L'iPhone ne propose pas Garmin Connect directement : le fichier passe par l'application Fichiers.</p>
  <ol><li>Touchez le bouton vert, puis <b>« Enregistrer dans Fichiers »</b>. Choisissez <b>« Sur mon iPhone »</b>, pas OneDrive, et validez.</li>
    <li>Ouvrez l'application <b>Fichiers</b> (pas OneDrive) et retrouvez <b>${esc(slug(t.name))}.gpx</b>.</li>
    <li>Appuyez longuement dessus, puis touchez <b>« Partager »</b>.</li>
    <li>Choisissez <b>« Connect »</b>, au besoin au bout de la rangée, sous « Plus ».</li>
    <li>Enregistrez le parcours, puis envoyez-le vers votre montre ou votre compteur.</li></ol>
  <div class="row"><button class="btn primary" data-act="garminfile">Enregistrer le fichier</button><button class="btn" data-act="garminclose">Fermer</button></div>`
  : `<ol><li>Téléchargez le fichier.</li>
    <li>Ouvrez vos parcours sur le site de Garmin et touchez <b>« Importer »</b>.</li>
    <li>Choisissez <b>${esc(slug(t.name))}.gpx</b> dans vos téléchargements et enregistrez le parcours.</li>
    <li>Envoyez-le vers votre montre ou votre compteur.</li></ol>
  <div class="row"><button class="btn primary" data-act="garminfile">Télécharger le fichier</button><a class="btn" href="https://connect.garmin.com/modern/courses" target="_blank" rel="noopener">Mes parcours ↗</a><button class="btn" data-act="garminclose">Fermer</button></div>`}`;
  d.showModal();
}
function garminFile() {
  if (IOS) return shareTrack(garminTrack);
  const f = gpxFile(garminTrack); download(f, f.name);
}

function backup() {
  const s = { ...S.settings, gh: { ...S.settings.gh, token: '' }, orsKey: '' };
  download(new Blob([JSON.stringify({ app: 'vtt-gps', v: 1, date: new Date().toISOString(), tracks: S.tracks, bikes: S.bikes, segs: S.segs, notes: S.notes, asks: S.asks, settings: s })], { type: 'application/json' }),
    `vtt-gps-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`);
}
async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'vtt-gps' || !Array.isArray(d.tracks)) throw new Error('format');
    let n = 0;
    for (const t of d.tracks) {
      const cur = S.tracks.find(x => x.id === t.id);
      if (!cur) { S.tracks.push(t); await db.putTrack(t); n++; }
      else if ((t.updatedAt || 0) > (cur.updatedAt || 0)) { Object.assign(cur, t); await db.putTrack(cur); n++; }
    }
    if (!S.bikes.length && d.bikes?.length) { S.bikes = d.bikes; S.settings.defaults = d.settings?.defaults || {}; await saveBikes(); }
    if (Array.isArray(d.segs)) { S.segs = mergeSegments(S.segs, d.segs); await saveSegs(); }
    if (Array.isArray(d.notes)) { S.notes = mergeSegments(S.notes, d.notes); await saveNotes(); }
    if (Array.isArray(d.asks)) { S.asks = mergeAsks(S.asks, d.asks); await saveAsks(); }
    toast(`${n} sortie${n > 1 ? 's' : ''} restaurée${n > 1 ? 's' : ''}.`); render(true);
  } catch (e) { toast('Ce fichier n\'est pas une sauvegarde de Traces & Trail.'); }
}

async function doSync(silent) {
  const g = S.settings.gh;
  if (!g.owner || !g.repo || !g.token) { S.syncMsg = 'Renseignez le compte, le dépôt et la clé.'; return render(); }
  S.syncMsg = 'Synchronisation en cours…'; if (!silent) render();
  try {
    const r = await syncNow(g, {
      tracks: S.tracks, bikes: S.bikes, bikesAt: S.settings.bikesAt, defaults: S.settings.defaults, tombs: S.settings.tombs, segs: S.segs, notes: S.notes, asks: S.asks, shots: { list: [...S.shotq], read: id => db.getKV('shot:' + id), done: shotDone }, profil: S.settings.profil, htSha: S.htSha, first: !S.settings.lastSync,
      putTrack: t => db.putTrack(t), delTrack: id => db.delTrack(id),
      setBikes: async (b, at, def) => { S.bikes = b; S.settings.bikesAt = at; S.settings.defaults = def; await db.setKV('bikes', b); },
      setSegs: async remote => { S.segs = mergeSegments(S.segs, remote); await db.setKV('segs', S.segs); },
      setNotes: async remote => { S.notes = mergeSegments(S.notes, remote); await db.setKV('notes', S.notes); },
      setAsks: async list => { const news = list.filter(a => !a.d && a.status !== 'soumise' && !S.asks.some(b => b.id === a.id && b.status === a.status && b.reply === a.reply)); S.asks = mergeAsks(S.asks, list); await db.setKV('asks', S.asks); if (news.length && S.settings.lastSync) toast(`Réponse à ${news.length > 1 ? `${news.length} demandes` : `la demande ${news[0].ref}`} : voir « Mes demandes » dans Réglages.`); },
      setProfil: async p => { S.settings.profil = p; await saveSettings(); },
      setMassifs: async days => { S.massifs = days; await db.setKV('massifs', days); fillReady(); },
      setHt: async (list, sha) => { S.ht = list; S.htSha = sha; await db.setKV('ht', { list, sha }); },
    });
    S.tracks = await db.allTracks();
    S.settings.lastSync = Date.now(); await saveSettings();
    S.syncMsg = `Synchronisé : ${r.down} reçue${r.down > 1 ? 's' : ''}, ${r.up} envoyée${r.up > 1 ? 's' : ''}, ${r.del} supprimée${r.del > 1 ? 's' : ''}.${r.shotErr ? ' Une image jointe partira à la prochaine synchronisation.' : ''}`;
    if (!silent || r.down || r.del || r.segs || r.notes || r.asks || r.ht || r.profil) render(!!r.down && !S.segEdit && !S.edit && !S.live);
    return true;
  } catch (e) { S.syncMsg = 'Échec : ' + e.message; if (!silent) render(); return false; }
}

// Sans tout redessiner : une saisie peut être en cours dans les réglages.
function garminState(msg, busy) {
  S.garmin = { msg, busy };
  const p = $('#garmin-msg'), b = $('#garmin-btn');
  if (p) p.textContent = msg;
  if (b) b.disabled = busy;
}
async function fetchGarmin() {
  const g = S.settings.gh;
  if (S.garmin.busy) return;
  if (!g.owner || !g.repo || !g.token) return garminState('Renseignez d\'abord le compte, le dépôt et la clé dans « Synchronisation », plus bas.', false);
  garminState('Demande envoyée à Garmin…', true);
  try {
    const id = await askGarmin(g), end = Date.now() + 10 * 60000;
    garminState('Récupération en cours. Comptez une à cinq minutes, vous pouvez continuer à utiliser l\'application.', true);
    let r = null;
    while (!r && Date.now() < end) {
      await new Promise(ok => setTimeout(ok, 10000));
      try { r = await garminAnswer(g, id); } catch (e) { if (e.status) throw e; }   // réseau coupé un instant : réessayer
    }
    if (!r) return garminState('Garmin n\'a pas encore répondu. Les sorties arriveront à une prochaine synchronisation.', false);
    if (!r.ok) return garminState('Échec de la récupération : ' + r.message, false);
    const synced = await doSync(true), n = r.ajoutees, many = n > 1 ? 's' : '', h = r.seances || 0;
    garminState((n ? `${n} nouvelle${many} sortie${many} récupérée${many}.` : h ? '' : 'Aucune nouvelle sortie de vos sports dans Garmin.')
      + (h ? `${n ? ' ' : ''}${plural(h, 'séance')} de home trainer récupérée${h > 1 ? 's' : ''}.` : '')
      + (r.restantes ? ` Il en reste ${r.restantes} à récupérer\u00a0: touchez de nouveau le bouton.` : '')
      + (r.erreurs ? ` ${r.erreurs} activité${r.erreurs > 1 ? 's' : ''} illisible${r.erreurs > 1 ? 's' : ''}.` : '')
      + (synced ? '' : ' La synchronisation a échoué : touchez « Synchroniser maintenant ».'), false);
    toast(S.garmin.msg);
  } catch (e) { garminState('Échec : ' + e.message, false); }
}

/* ---------- Vues ---------- */

const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
const sel = (attr, cur, options, id) => `<select ${attr} id="${id}">${options.map(o => opt(o[0], o[1], cur)).join('')}</select>`;
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'].map((m, i) => [String(i + 1).padStart(2, '0'), m]);
const typeOpts = (...more) => shownTypes(...more).map(k => [k, TYPES[k].label]);

function cardHtml(t, extra = '') {
  const lv = LEVELS[levelOf(t)], d = fromMe(t);
  return `<li class="starred"><button class="card" data-act="open" data-id="${t.id}" style="--tc:${TYPES[t.type].color}">
    <span class="ttl">${esc(t.name)}</span>
    <span class="sub">${TYPES[t.type].label} · ${esc(t.sector)}${t.date ? ' · ' + frDate(t.date) : ''}</span>
    <span class="nums"><span><b>${fr(t.stats.km, 1)}</b> km</span><span><b>${fr(t.stats.dplus)}</b> m D+</span><span><b>${fmtDur(durOf(t))}</b></span>${isRun(t) && t.stats.mov ? `<span><b>${pace(t.stats.mov, t.stats.km)}</b> /km</span>${t.run?.fc ? `<span><b>${t.run.fc}</b> bpm</span>` : ''}` : ''}</span>
    <span class="foot"><span class="pill" style="--lc:${lv.color}">${lv.label}</span>${t.diff != null ? '<span class="tag">Votre ressenti</span>' : ''}${isRun(t) && !isPlan(t) && kindOf(t) ? `<span class="tag">${KINDS[kindOf(t)].label}</span>` : ''}${isPlan(t) && S.tab !== 'parcours' ? '<span class="tag">Parcours</span>' : ''}${d != null ? `<span class="tag">à ${fr(d, d < 10 ? 1 : 0)} km de vous</span>` : ''}${extra}</span>
  </button>${starHtml(t)}</li>`;
}

const starHtml = t => `<button class="star" data-act="fav" data-id="${t.id}" aria-pressed="${!!t.fav}" aria-label="${t.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" title="${t.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${t.fav ? '★' : '☆'}</button>`;
const feelHtml = t => `<div class="feel" role="group" aria-label="Difficulté ressentie">${LEVELS.map((l, i) => `<button data-act="feel" data-id="${t.id}" data-v="${i}" aria-pressed="${t.diff === i}" style="--lc:${l.color}">${l.label}</button>`).join('')}</div>`;

// Reprise de l'historique : filtre « Pas encore notées » actif, la fiche propose de passer à la sortie suivante de la liste.
const rating = t => S.f.diff === 'none' && S.queue.includes(t.id);
const queued = t => S.queue.slice(S.queue.indexOf(t.id) + 1).map(id => S.tracks.find(x => x.id === id)).filter(x => x && toRate(x));
function nextHtml(t) {
  const n = queued(t).length;
  return n ? `<div class="askfoot"><button class="btn${t.diff != null ? ' primary' : ''}" data-act="ratenext">${t.diff != null ? 'Sortie suivante' : 'Passer à la suivante'} ›</button><span class="muted small">Encore ${n} à noter ensuite</span></div>`
    : '<p class="muted small">C\'est la dernière sortie de cette liste.</p>';
}

// Question posée en haut de la liste après une sortie récente.
function askHtml() {
  const list = askList(), t = list[0];
  if (!t) return '';
  return `<div class="box ask"><p><b>Comment avez-vous ressenti cette sortie ?</b></p>
    <p class="muted small">${esc(t.name)} · ${frDate(t.date)} · ${fr(t.stats.km, 1)} km · ${fr(t.stats.dplus)} m D+</p>
    ${feelHtml(t)}
    <div class="askfoot"><button class="link" data-act="noask" data-id="${t.id}">Ne pas noter</button>${list.length > 1 ? `<span class="muted small">Encore ${list.length - 1} à noter ensuite</span>` : ''}</div></div>`;
}

function viewList() {
  const f = S.f, list = visible();
  const years = [...new Set(rides().map(t => (t.date || '').slice(0, 4)))].filter(Boolean).sort().reverse();
  const same = a => a.map(v => [v, v]);
  const chip = (v, label, color) => `<button class="chip" data-act="ftype" data-v="${v}" aria-pressed="${f.type === v}" style="--tc:${color}">${label}</button>`;
  return `<div class="ph"><h1>Mes sorties</h1><span class="count">${list.length} sur ${rides().length}</span><button class="btn" data-act="segs">Segments</button>${S.ht.length ? '<button class="btn" data-act="ht">Home trainer</button>' : ''}${rides().some(isRun) ? '<button class="btn" data-act="runs">Statistiques</button>' : ''}<button class="btn" data-act="import">Importer</button></div>
  <button class="btn primary block only-mobile notebtn" data-act="note">Noter le sentier où je suis</button>
  ${welcomeHtml()}${plans().length ? BLOCKED_BTN : ELSE_BTN}
  ${notesHtml()}${askHtml()}
  <div class="chips">${chip('', 'Toutes', 'var(--muted)')}${shownTypes().map(k => chip(k, TYPES[k].label, TYPES[k].color)).join('')}<button class="chip favchip" data-act="ffav" aria-pressed="${f.fav}">★ Favoris</button><button class="chip" data-act="frate" aria-pressed="${f.diff === 'none'}" style="--tc:var(--accent)">Pas encore notées (${fr(rides().filter(toRate).length)})</button></div>
  <div class="filters">
    ${sel('data-f="near" aria-label="Départ près de ma position"', f.near, [['', 'Départ : partout'], ...['5', '10', '20', '50'].map(k => [k, `À moins de ${k} km de moi`])], 'f-near')}
    ${sel('data-f="year" aria-label="Année"', f.year, [['', 'Toutes les années'], ...same(years)], 'f-year')}
    ${sel('data-f="month" aria-label="Mois"', f.month, [['', 'Tous les mois'], ...MONTHS], 'f-month')}
    ${sel('data-f="country" aria-label="Pays"', f.country, [['', 'Tous les pays'], ...same(countries())], 'f-country')}
    ${sel('data-f="region" aria-label="Région"', f.region, [['', 'Toutes les régions'], ...same(regionsIn(f))], 'f-region')}
    ${sel('data-f="sector" aria-label="Secteur"', f.sector, [['', 'Tous les secteurs'], ...same(sectorsIn(f))], 'f-sector')}
    ${sel('data-f="km" aria-label="Distance"', f.km, [['', 'Toutes distances'], ['0-20', 'Moins de 20 km'], ['20-35', '20 à 35 km'], ['35-50', '35 à 50 km'], ['50+', 'Plus de 50 km']], 'f-km')}
    ${sel('data-f="dp" aria-label="Dénivelé"', f.dp, [['', 'Tous dénivelés'], ['0-400', 'Moins de 400 m'], ['400-800', '400 à 800 m'], ['800-1200', '800 à 1 200 m'], ['1200+', 'Plus de 1 200 m']], 'f-dp')}
    ${sel('data-f="dur" aria-label="Durée"', f.dur, [['', 'Toutes durées'], ['0-1.5', 'Moins de 1 h 30'], ['1.5-2.5', '1 h 30 à 2 h 30'], ['2.5-4', '2 h 30 à 4 h'], ['4+', 'Plus de 4 h']], 'f-dur')}
    ${sel('data-f="diff" aria-label="Difficulté"', f.diff, [['', 'Toutes difficultés'], ...LEVELS.map((l, i) => [i, l.label]), ['none', 'Pas encore notées']], 'f-diff')}
    ${rides().some(isRun) ? sel('data-f="kind" aria-label="Type de séance"', f.kind, [['', 'Toutes les séances'], ...Object.entries(KINDS).map(([k, v]) => [k, v.label])], 'f-kind') : ''}
    ${sel('data-f="sort" aria-label="Tri"', f.sort, [['date', 'Tri : plus récentes'], ['km', 'Tri : distance'], ['dp', 'Tri : dénivelé'], ['name', 'Tri : nom'], ...(S.pos ? [['near', 'Tri : proximité']] : [])], 'f-sort')}
  </div>
  ${!rides().length ? `<div class="empty"><p><b>Aucune sortie pour l'instant.</b></p><p class="muted">Importez vos fichiers GPX exportés de Garmin Connect ou de Strava, ou reçus d'amis. Sur ordinateur, vous pouvez aussi les glisser sur cette page.</p><button class="btn primary" data-act="import">Importer des GPX</button></div>`
    : !list.length ? `<div class="empty"><p class="muted">${f.fav && !rides().some(t => t.fav) ? 'Vous n\'avez pas encore de favori. Touchez l\'étoile ☆ d\'une sortie pour l\'ajouter.' : f.diff === 'none' && !rides().some(toRate) ? 'Bravo, toutes vos sorties sont notées.' : 'Aucune sortie ne correspond à ces filtres.'}</p><button class="btn" data-act="resetf">Effacer les filtres</button></div>`
    : `<ul class="cards">${list.map(t => cardHtml(t)).join('')}</ul>`}`;
}

// Devant une barrière, l'application s'ouvre sur « Sorties » ou « Parcours » : le bouton est en tête des deux.
const ELSE_BTN = '<button class="btn block only-mobile notebtn" data-act="elsewhere">Rentrer, ou aller à un point</button>', BLOCKED_BTN = '<button class="btn danger block only-mobile notebtn" data-act="blocked">Chemin bloqué devant moi</button>' + ELSE_BTN;
function viewPlans() {
  const all = plans(), list = plansShown(), types = Object.keys(TYPES).filter(k => all.some(t => t.type === k));
  const chip = (v, label, color) => `<button class="chip" data-act="ptype" data-v="${v}" aria-pressed="${S.pType === v}" style="--tc:${color}">${label}</button>`;
  return `<div class="ph"><h1>Mes parcours</h1><span class="count">${all.length}</span><button class="btn primary" data-act="toideas">Créer un parcours</button><button class="btn" data-act="import">Importer des GPX</button></div>
  <p class="muted small">Les tracés gardés pour une prochaine sortie. Ils ne comptent pas dans vos sorties${hasBikes() ? ', ni dans les kilomètres de vos vélos' : ''}.</p>
  ${all.length ? BLOCKED_BTN : ''}
  ${types.length > 1 ? `<div class="chips">${chip('', 'Tous', 'var(--muted)')}${types.map(k => chip(k, TYPES[k].label, TYPES[k].color)).join('')}</div>` : ''}
  ${list.length ? `<ul class="cards">${list.map(t => cardHtml(t, marksTags(t))).join('')}</ul>`
    : `<div class="empty"><p><b>Aucun parcours mémorisé.</b></p><p class="muted">Importez un fichier GPX, ou touchez « Créer un parcours ».</p></div>`}`;
}

// Dessin du profil, assez grand pour être lu sur un iPhone.
const PROFILE = { W: 400, H: 130, l: 40, r: 8, top: 18, bot: 20 };
function profileSvg(t) {
  const sl = slopesOf(t); if (!sl) return '';
  const { W, H, l, r, top, bot } = PROFILE;
  const c = cumKm(t.pts), km = c[c.length - 1];
  let lo = Infinity, hi = -Infinity; for (const p of t.pts) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); }
  lo = Math.floor(lo / 50) * 50; hi = Math.max(Math.ceil(hi / 50) * 50, lo + 50);
  const x = d => l + d / km * (W - l - r), y = e => top + (hi - e) / (hi - lo) * (H - top - bot);
  const mid = (lo + hi) / 2;
  const runs = sl.runs.map(r => {
    const rc = cumKm(r.pts), line = r.pts.map((p, i) => `${i ? 'L' : 'M'}${x(Math.min(km, r.a + rc[i])).toFixed(1)} ${y(p[2]).toFixed(1)}`).join(''), color = SLOPES[r.k].color;
    return `<path d="${line}L${x(r.b).toFixed(1)} ${y(lo)}L${x(r.a).toFixed(1)} ${y(lo)}Z" fill="${color}" opacity=".22"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('');
  const kmStep = km > 60 ? 20 : km > 25 ? 10 : 5; let ticks = '';
  for (let d = 0; d <= km; d += kmStep) ticks += `<text x="${x(d)}" y="${H - 6}" text-anchor="middle">${d}</text>`;
  return `<div class="profile" id="profile"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Profil altimétrique">
    ${[lo, mid, hi].map(e => `<line x1="${l}" x2="${W - r}" y1="${y(e)}" y2="${y(e)}" stroke="var(--line)"/><text x="${l - 5}" y="${y(e) + 4}" text-anchor="end">${Math.round(e)}</text>`).join('')}
    ${runs}<g id="dfciband" data-km="${km}" data-y="${y(lo)}"></g>${ticks}<text id="unit" x="${W - r}" y="12" text-anchor="end">altitude en m, distance en km</text>
    <g id="cursor" visibility="hidden"><line y1="${top}" y2="${H - bot}" stroke="var(--ink)"/><text class="tip" y="12"></text></g>
  </svg></div>`;
}

function bindProfile(t) {
  const box = $('#profile'); if (!box) return;
  const svg = box.querySelector('svg'), cur = svg.querySelector('#cursor'), unit = svg.querySelector('#unit'), { W, l, r } = PROFILE;
  const c = cumKm(t.pts), km = c[c.length - 1], grade = grader(t.pts, c);
  const move = ev => {
    const b = svg.getBoundingClientRect(), px = (ev.clientX - b.left) / b.width * W;
    const d = Math.max(0, Math.min(km, (px - l) / (W - l - r) * km));
    let i = 0; while (i < c.length - 1 && c[i] < d) i++;
    const x = l + c[i] / km * (W - l - r);
    cur.setAttribute('visibility', 'visible'); unit.setAttribute('visibility', 'hidden'); cur.querySelector('line').setAttribute('x1', x); cur.querySelector('line').setAttribute('x2', x);
    const tip = cur.querySelector('text'); tip.textContent = `km ${fr(c[i], 1)} · ${Math.round(t.pts[i][2])} m · pente ${fr(Math.round(grade(c[i])) || 0)} %`;
    tip.setAttribute('x', Math.min(Math.max(x, 110), W - 110)); tip.setAttribute('text-anchor', 'middle');
    if (!hoverMarker) hoverMarker = L.circleMarker([0, 0], { radius: 7, color: C.white, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false }).addTo(trackLayer);
    hoverMarker.setLatLng([t.pts[i][0], t.pts[i][1]]);
  };
  box.addEventListener('pointermove', move); box.addEventListener('pointerdown', move);
}

// Un avis pour chaque sens : en descendant, en montant. `attr` désigne le segment, `get` donne l'avis actuel d'un sens.
const waysHtml = (pts, attr, get, why) => waysOf(pts).map((w, n) => `<div class="way"><span>${w.label}</span><div class="seg3" role="group" aria-label="${w.label}">${[['like', '★ Favori'], ['', 'Sans avis'], ['avoid', 'Interdire']]
  .map(([k, label]) => `<button data-act="segway" ${attr} data-n="${n}" data-v="${k}" aria-pressed="${get(w, n) === k}">${label}</button>`).join('')}</div></div>`).join('')
  + (waysOf(pts).every((w, n) => get(w, n) === 'avoid') ? '' : `<button class="btn ban" data-act="segban" ${attr}>Interdire dans les deux sens</button>`)
  + (waysOf(pts).some((w, n) => get(w, n) === 'avoid') ? `<div class="way why"><span>Raison de l'interdiction (facultatif)</span><div class="quals" role="group" aria-label="Raison de l'interdiction">${REASONS.map(([k, label]) => `<button data-act="segwhy" ${attr} data-v="${k}" aria-pressed="${why === k}">${label}</button>`).join('')}</div></div>` : '');

// Qualificatifs : difficulté, agrément, type de voie. q : segment enregistré, ou choix en cours.
const QUAL_TITLES = { level: 'Difficulté', tags: 'Impression', way: 'Type de voie' };
const qualHtml = (q, attr) => Object.entries(QUALITIES).map(([key, list]) => `<div class="way"><span>${QUAL_TITLES[key]}${key === 'way' && q.way && q.wayAuto ? ' (d\'après la carte, à confirmer)' : ''}</span><div class="quals" role="group" aria-label="${QUAL_TITLES[key]}">${list
  .map(([v, label]) => `<button data-act="segqual" ${attr} data-k="${key}" data-v="${v}" aria-pressed="${key === 'tags' ? !!q.tags?.includes(v) : q[key] === v}">${label}</button>`).join('')}</div></div>`).join('');

function segRow(s) {
  const attr = `data-id="${s.id}"`, open = S.segOpen === s.id;
  const says = waysOf(s.pts).filter(w => markOf(s, w.back)).map(w => { const k = markOf(s, w.back); return `<span class="tag mark" style="--mc:var(--${k})">${k === 'like' ? '★ ' : ''}${w.label} : ${MARKS[k].label.toLowerCase()}</span>`; });
  const both = markOf(s, false) === 'avoid' && markOf(s, true) === 'avoid' ? ['<span class="tag mark" style="--mc:var(--avoid)">Interdit</span>'] : says;
  const quals = [reasonLabel(whyOf(s)), s.level != null && LEVELS[s.level]?.label, ...QUALITIES.tags.filter(([v]) => s.tags?.includes(v)).map(([, l]) => l), wayLabel(s.way)].filter(Boolean).map(l => `<span class="tag">${l}</span>`);
  return `<li><div class="card${picked() === s ? ' on' : ''}" data-seg="${s.id}" style="--tc:var(--${mainMark(s) || 'muted'})">
    <input class="title-input seg-name" type="text" data-sn="${s.id}" id="sn-${s.id}" value="${esc(s.name)}" aria-label="Nom du segment">
    <span class="sub">${TYPES[s.type].label} · ${fr(s.km, 1)} km · ${fr(climb(s.pts))} m D+ · ${fr(climb([...s.pts].reverse()))} m D−</span>
    ${both.length + quals.length ? `<span class="foot">${both.join('')}${quals.join('')}</span>` : ''}
    ${!says.length && !open ? '<span class="sub">Pour afficher l\'étoile, touchez « Modifier », puis « ★ Favori ».</span>' : ''}
    ${open ? waysHtml(s.pts, attr, w => markOf(s, w.back), whyOf(s)) + qualHtml(s, attr) : ''}
    <span class="foot"><button class="btn" data-act="segopen" ${attr} aria-expanded="${open}">${open ? 'Terminé' : 'Modifier'}</button><button class="btn" data-act="segshow" ${attr}>Voir</button>${open ? `<button class="btn danger" data-act="segdel" ${attr}>Retirer</button>` : ''}</span></div></li>`;
}

function viewSegments() {
  const all = segsOf().sort((a, b) => a.name.localeCompare(b.name, 'fr')), part = (k, title) => { const l = all.filter(s => mainMark(s) === k); return l.length ? `<h2>${title}</h2><ul class="cards">${l.map(segRow).join('')}</ul>` : ''; };
  return `<button class="back" data-act="segback">‹ Toutes les sorties</button>
  <div class="ph"><h1>Mes segments</h1></div>
  <p class="muted small">Les boucles proposées dans « Idées » passent de préférence par les segments favoris ★, dans le sens choisi. Un segment interdit n'est jamais proposé dans le sens interdit.</p>
  ${all.length ? part('like', '★ Favoris') + part('avoid', 'Interdits') + part('', 'Sans avis') : '<div class="empty"><p><b>Aucun segment pour l\'instant.</b></p><p class="muted">Ouvrez une sortie, puis touchez « Marquer un segment ».</p></div>'}`;
}

function segInfo() {
  const e = S.segEdit, pts = segRange();
  return `<b>${fr(pathKm(pts), 1)}</b> km · <b>${fr(climb(pts))}</b> m D+ · <b>${fr(climb([...pts].reverse()))}</b> m D− <span class="muted">(du km ${fr(e.a, 1)} au km ${fr(e.b, 1)}${e.ext?.a || e.ext?.b ? ' de la sortie' : ''})</span>`;
}

// Avis venus d'une note : ils suivent le sens de la portion tant qu'on n'y a pas touché.
function segVotes() { const e = S.segEdit, n = e.note && !e.touched && S.notes.find(x => x.id === e.note); if (n?.q) e.v = votes(n.q, segRange()); return e; }
const segEditWays = () => segVotes() && waysHtml(segRange(), '', (w, n) => S.segEdit.v[n], S.segEdit.why);

// Chemins jamais pris, avant ou après la portion roulée.
const SEG_ADD = { a: 'Commencer sur un autre chemin', b: 'Finir sur un autre chemin' };
function segPaths() {
  const e = S.segEdit, side = { a: 'avant le début', b: 'après la fin' };
  const help = e.busy ? 'Calcul du chemin…' : e.msg || (e.add && (e.ext?.[e.add] ? 'Touchez plus loin pour prolonger ce chemin, ou « Terminé ».' : `Touchez sur la carte l'autre chemin, là où le segment doit ${e.add === 'a' ? 'commencer' : 'finir'}.`)) || (e.ext?.a && !e.hasB ? 'Touchez maintenant la fin du segment sur votre sortie. Ou enregistrez-le tel quel : il s\'arrête où le chemin rejoint la sortie.' : '');
  return `<div class="box"><p class="small">Le segment peut aussi passer par un chemin que vous n'avez jamais pris, s'il touche la portion choisie.</p>
    ${['a', 'b'].filter(k => e.ext?.[k]).map(k => `<p><b>${fr(pathKm(e.ext[k]), 1)} km</b> de chemin ajouté ${side[k]} <button class="link" data-act="segcut" data-k="${k}">Retirer</button></p>`).join('')}
    ${e.joined && !e.busy ? `<p>${e.joined}</p>` : ''}
    ${help ? `<p class="${e.msg && !e.busy ? 'edit-msg' : 'seg-step'}" role="status">${help}</p>` : ''}
    <div class="row">${['a', 'b'].filter(k => k === 'a' || e.hasA).map(k => `<button class="btn${e.add === k ? ' primary' : ''}" data-act="segadd" data-k="${k}" aria-pressed="${e.add === k}"${e.busy ? ' disabled' : ''}>${e.add === k ? 'Terminé' : SEG_ADD[k]}</button>`).join('')}</div></div>`;
}

function viewSegEdit(t) {
  const e = S.segEdit, c = cumKm(t.pts), km = c[c.length - 1].toFixed(2);
  return `<button class="back" data-act="segcancel">‹ Annuler</button>
  <h1>Marquer un segment</h1>
  <p class="seg-step" id="seg-step">${e.add ? 'Touchez sur la carte <b>l\'autre chemin</b>.' : `Touchez sur la carte <b>${e.next === 'a' ? 'le début' : 'la fin'}</b> du segment.`}</p>
  ${profileSvg(t)}
  <div class="seg-range"><label for="se-a">Début</label><input type="range" id="se-a" data-se="a" min="0" max="${km}" step="0.02" value="${e.a}"></div>
  <div class="seg-range"><label for="se-b">Fin</label><input type="range" id="se-b" data-se="b" min="0" max="${km}" step="0.02" value="${e.b}"></div>
  <p class="nums" id="seg-info">${segInfo()}</p>
  <div id="seg-paths">${segPaths()}</div>
  <div id="seg-ways">${segEditWays()}</div>
  <div id="seg-quals">${qualHtml(e.q, '')}</div>
  <div class="field"><label for="se-name">Nom (facultatif)</label><input type="text" id="se-name" data-se="name" value="${esc(e.name)}" placeholder="Ex. : descente du vallon"></div>
  <button class="btn primary block" data-act="segsave">Enregistrer le segment</button>`;
}

// Surligne sur le profil la portion en cours de choix.
function segBand(t) {
  const svg = $('#profile svg'); if (!svg) return;
  const c = cumKm(t.pts), km = c[c.length - 1], x = d => PROFILE.l + d / km * (PROFILE.W - PROFILE.l - PROFILE.r), e = S.segEdit;
  let r = svg.querySelector('#band');
  if (!r) { r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.id = 'band'; r.setAttribute('y', PROFILE.top); r.setAttribute('height', PROFILE.H - PROFILE.top - PROFILE.bot); r.setAttribute('fill', C.star); r.setAttribute('opacity', '.4'); svg.prepend(r); }
  r.setAttribute('visibility', e.hasA ? 'visible' : 'hidden'); r.setAttribute('x', x(e.a)); r.setAttribute('width', Math.max(2, x(e.b) - x(e.a)));
}

function viewDetail(t) {
  const st = t.stats, T = TYPES[t.type], p0 = t.pts[0], ll = `${p0[0]},${p0[1]}`;
  const sectors = [...new Set(S.tracks.map(x => x.sector))];
  const plan = isPlan(t), queue = !plan && rating(t);
  const feel = `<h2>${plan ? 'Difficulté' : 'Difficulté ressentie'}</h2>
  <div class="box${queue ? ' ask' : ''}">${plan ? '' : feelHtml(t)}<p class="muted small">${plan ? '' : t.diff != null ? 'Touchez de nouveau votre choix pour l\'effacer. ' : ''}Difficulté calculée : ${LEVELS[calcLevel(t.type, st)].label.toLowerCase()}, d'après la distance, le dénivelé, votre rythme et vos sorties habituelles.</p>${queue ? nextHtml(t) : ''}</div>`;
  return `<button class="back" data-act="close">‹ ${S.tab === 'parcours' || (S.tab === 'carte' && plan) ? 'Mes parcours' : S.tab === 'sorties' || S.tab === 'carte' ? 'Toutes les sorties' : 'Retour'}</button>
  <div class="titlerow"><input class="title-input" type="text" id="d-name" data-d="name" value="${esc(t.name)}" aria-label="${plan ? 'Nom du parcours' : 'Nom de la sortie'}">${starHtml(t)}</div>
  <p class="muted small">${t.date ? frDate(t.date) + ' · ' : ''}${st.loop ? 'Boucle' : 'Aller simple (arrivée différente du départ)'}${!t.typeSure ? ' · type à confirmer' : ''}</p>
  ${queue ? feel : ''}
  <div class="stats">
    <div><b>${fr(st.km, 1)} km</b><span>Distance</span></div>
    <div><b>${fr(st.dplus)} m</b><span>Dénivelé positif</span></div>
    <div><b>${fmtDur(durOf(t))}</b><span>${st.mov ? 'Temps de déplacement' : 'Durée estimée'}</span></div>
    <div><b>${fr(st.dminus)} m</b><span>Dénivelé négatif</span></div>
    <div><b>${fr(st.eleMin)} – ${fr(st.eleMax)}</b><span>Altitude min – max (m)</span></div>
    <div><b>${st.maxGrade != null ? st.maxGrade + ' %' : '—'}</b><span>Pente max sur 100 m</span></div>
  </div>
  ${runHtml(t)}
  ${profileSvg(t)}
  ${slopeLegend(t)}
  <p class="dfci" data-dfci="track"></p>
  ${readyHtml(t, plan)}
  <h2>${plan ? 'Retravailler ce parcours' : 'Refaire cette sortie autrement'}</h2>
  <div class="box"><p class="muted small">${plan ? 'Changez une partie du tracé pour passer ailleurs. La distance, le dénivelé et la durée suivent.' : 'Changez une partie du tracé : le résultat devient un nouveau parcours, votre sortie reste intacte.'}</p>
    <button class="btn primary" data-act="edit">Modifier ${plan ? 'le tracé' : 'une copie du tracé'}</button></div>
  ${queue ? '' : feel}
  <h2>Segments</h2>
  ${shownSegs(t).length ? `<ul class="cards" style="margin-bottom:8px">${shownSegs(t).map(segRow).join('')}</ul>` : ''}
  <button class="btn" data-act="segnew">Marquer un segment</button>
  ${plan ? `<h2>Sur le terrain</h2>
  <div class="box"><p class="muted small">Votre position sur le tracé, la distance restante et une alerte si vous vous en écartez, tant que l'écran est allumé.</p>
    <button class="btn primary" data-act="live">Suivre en direct</button></div>` : ''}
  <h2>Envoyer vers le GPS</h2>
  <div class="row"><button class="btn primary" data-act="garminsend">Envoyer vers Garmin</button><button class="btn" data-act="share">Partager</button><button class="btn" data-act="dl">Télécharger le .GPX</button></div>
  <h2>Point de départ</h2>
  <div class="box"><p><b>${esc(t.startLabel || t.sector)}</b></p><p class="muted small">GPS : ${p0[0].toFixed(5)}, ${p0[1].toFixed(5)}</p>
    <div class="row"><a class="btn" href="https://maps.apple.com/?daddr=${ll}&dirflg=d" target="_blank" rel="noopener">Plans</a><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${ll}" target="_blank" rel="noopener">Google Maps</a><a class="btn" href="https://waze.com/ul?ll=${ll}&navigate=yes" target="_blank" rel="noopener">Waze</a></div></div>
  <h2>Classement</h2>
  <div class="grid2">
    <div class="field"><label for="d-type">Type de sortie</label>${sel('data-d="type"', t.type, typeOpts(t.type), 'd-type')}</div>
    <div class="field"><label for="d-sector">Secteur</label><input type="text" id="d-sector" data-d="sector" value="${esc(t.sector)}" list="sectors"><datalist id="sectors">${sectors.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
    <div class="field"><label for="d-status">Rangé dans</label>${sel('data-d="status"', t.status, [['fait', 'Mes sorties (déjà faite)'], ['afaire', 'Mes parcours (à faire)']], 'd-status')}</div>
  </div>
  ${plan ? '<p class="muted small">Laissez-le ici même après l\'avoir suivi : votre sortie arrivera de Garmin de son côté.</p>' : ''}
  ${T.bike && !plan ? `<div class="field"><label for="d-bike">Vélo utilisé</label>${sel('data-d="bikeId"', t.bikeId || '', [['', S.bikes.length ? 'Non renseigné' : 'Aucun vélo enregistré (rubrique Vélos)'], ...bikeChoices(t.type).map(b => [b.id, `${b.name} (${bikeKind(b).label})`])], 'd-bike')}</div>${S.bikes.length ? '' : `<p><button class="btn" data-act="newbike" data-type="${t.type}">Ajouter un vélo</button></p>`}` : ''}
  <div class="field"><label for="d-notes">Notes (état du terrain, passages techniques…)</label><textarea id="d-notes" data-d="notes">${esc(t.notes)}</textarea></div>
  <button class="btn danger" data-act="del">Supprimer ${plan ? 'ce parcours' : 'cette sortie'}</button>`;
}

/* ---------- Feu vert avant de partir ---------- */

const wx = new Map(), wxBusy = new Set(), wxFail = new Map(), onMassifs = new WeakMap();
let massifs = null;                                       // contours, chargés seulement en saison
// Un parcours montre son feu vert tout seul ; pour une sortie déjà faite, il faut le demander.
function readyHtml(t, plan) {
  if (!plan && S.ready?.id !== t.id) return `<p><button class="btn" data-act="ready">Feu vert pour la refaire</button></p>`;
  return `<h2>Feu vert avant de partir</h2><div class="box ready" id="ready"></div>`;
}
async function askWeather(key) {
  if (wxBusy.has(key) || Date.now() - (wxFail.get(key) || 0) < 60000) return;
  wxBusy.add(key);
  try {
    if (!wx.size) for (const [k, w] of (await db.getKV('meteo')) || []) wx.set(k, w);      // dernière météo lue, encore utile sans réseau
    if (Date.now() - (wx.get(key)?.at || 0) > FRESH) {
      const w = await fetchWeather(key); wx.delete(key); wx.set(key, w);
      await db.setKV('meteo', [...wx].slice(-10)).catch(() => {});
    }
  } catch (_) { wxFail.set(key, Date.now()); } finally { wxBusy.delete(key); }
  fillReady();
}
async function askMassifs() {
  if (massifs) return; massifs = [];
  try { const r = await fetch('data/massifs-13.json'); if (!r.ok) throw 0; massifs = (await r.json()).massifs; } catch (_) { massifs = null; return; }
  fillReady();
}
function fillReady() {
  const box = $('#ready'), t = S.tracks.find(x => x.id === S.sel); if (!box || !t) return;
  const key = placeKey(t.pts[0]), w = wx.get(key), sec = durOf(t), now = localIso(new Date()), today = now.slice(0, 10), old = !w || Date.now() - w.at > FRESH;
  if (old) askWeather(key);
  if (S.ready?.id !== t.id) S.ready = { id: t.id };
  const q = S.ready;
  if (!q.day || q.day < today) { if (!w && wxBusy.has(key)) { box.innerHTML = '<p class="muted">Lecture de la météo…</p>'; return; } Object.assign(q, defaultStart(now, sec, w)); }
  const start = `${q.day}T${String(q.hour).padStart(2, '0')}:00`, k = w && during(w, start, sec), season = inSeason(q.day);
  let acc = null, wait = !w && wxBusy.has(key);
  if (season) {
    if (!massifs?.length) { askMassifs(); acc = { closed: [], unknown: [{ nom: 'massifs en cours de lecture' }], open: [], away: false }; }
    else { if (!onMassifs.has(t.pts)) onMassifs.set(t.pts, massifsOn(t.pts, massifs)); acc = access(onMassifs.get(t.pts), S.massifs, q.day); }
  }
  const v = verdict(k, acc, start, now), face = k && k.wind >= 15 && headwind(t.pts, w, k), side = face && Math.abs(face[1] - face[0]) > 0.25 ? (face[1] > face[0] ? 'surtout de face au retour' : 'surtout de face à l\'aller') : '';
  const dayName = ['Aujourd\'hui', 'Demain', 'Après-demain'];
  box.innerHTML = `<div class="grid2"><div class="field"><label for="rd-day">Jour</label>${sel('data-rd="day"', q.day, dayName.slice(0, DAYS).map((l, n) => [addDays(today, n), l]), 'rd-day')}</div>
    <div class="field"><label for="rd-hour">Départ</label>${sel('data-rd="hour"', q.hour, Array.from({ length: 17 }, (_, n) => [n + 5, `${n + 5} h`]), 'rd-hour')}</div></div>
    ${wait ? '<p class="muted">Lecture de la météo…</p>' : `<p class="light l${v.level}" role="status"><i></i><b>${['Feu vert', 'Prudence', 'Mieux vaut éviter'][v.level]}</b></p>
    ${v.why.length ? `<ul class="why">${v.why.map(x => `<li>${esc(x[1])}</li>`).join('')}</ul>` : ''}
    ${k ? `<dl><dt>Température</dt><dd>${fr(Math.round(k.tmin))} à ${fr(Math.round(k.tmax))} °C</dd><dt>Pluie</dt><dd>${k.rain < 0.1 ? 'aucune' : fr(k.rain, 1) + ' mm'}</dd><dt>Vent</dt><dd>${fr(Math.round(k.wind))} km/h, rafales ${fr(Math.round(k.gust))} km/h${side ? `, ${side}` : ''}</dd><dt>Arrivée</dt><dd>vers ${clock(k.end)}, sans les pauses</dd>${k.sunset ? `<dt>Coucher du soleil</dt><dd>${clock(k.sunset)}</dd>` : ''}</dl>` : ''}
    ${acc?.open.length ? `<p class="small">Accès autorisé : ${esc(acc.open.map(m => m.nom).join(', '))}.</p>` : ''}`}
    ${season ? `<p class="small"><a href="${OFFICIAL}" target="_blank" rel="noopener">Carte officielle d'accès aux massifs ↗</a></p>` : ''}
    <p class="muted small">${w ? `Météo lue ${Date.now() - w.at < 20 * H1 ? 'à' : 'le ' + new Date(w.at).toLocaleDateString('fr-FR') + ' à'} ${clock(localIso(new Date(w.at)))}, au départ du parcours. ` : wait ? '' : 'Météo indisponible : vérifiez votre connexion. '}Une aide, pas une garantie. Source : Open-Meteo, qui reçoit le lieu de départ arrondi à 1 km.</p>`;
}
const H1 = 3600e3;

// Trois choix d'abord, puis une page par choix : tout demander au même endroit devenait confus.
const CHOICES = {
  draw: '<path d="M6 30c8-2 5-12 13-13s7-10 13-11"/><circle cx="6" cy="30" r="3.5"/><circle cx="19" cy="17" r="3.5"/><circle cx="32" cy="6" r="3.5"/>',
  edit: '<path d="M4 28h8M26 28h8"/><path d="M12 28c0-20 14-20 14 0" stroke-dasharray="3 4"/><circle cx="12" cy="28" r="3.5"/><circle cx="26" cy="28" r="3.5"/>',
  pick: '<path d="M5 9h20M5 19h12M5 29h9"/><circle cx="26" cy="23" r="6.5"/><path d="M31 28l5 5"/>',
  loop: '<path d="M9 28C-1 12 16 2 27 8s9 20-5 22"/><path d="M26 25l-5 5 6 4"/>',
};
const choice = (act, v, icon, title, text) => `<button class="choice" data-act="${act}" data-v="${v}"><svg viewBox="0 0 38 38" width="42" height="42" aria-hidden="true">${CHOICES[icon]}</svg><span><b>${title}</b><span>${text}</span></span><i aria-hidden="true">›</i></button>`;
const choosing = () => S.step === 'pick' || S.step === 'from';
function viewIdeas() {
  fillAsk();
  if (S.step === 'create') return `<button class="back" data-act="step" data-v="">‹ Retour</button>
  <h1>Créer un parcours</h1><p class="muted">Qui dessine le tracé ?</p>
  <div class="choices">${choice('step', 'loop', 'loop', 'L\'application propose', 'Vous donnez vos critères : temps ou distance, départ, zone. Elle trace jusqu\'à trois parcours.')}
  ${choice('trace', '', 'draw', 'Je place mes points', 'Carte vide. À chaque point, le tracé suit les chemins, avec les kilomètres, la montée et le temps.')}</div>`;
  if (S.step === 'loop') return `<button class="back" data-act="step" data-v="create">‹ Retour</button><h1>L'application propose</h1>${loopsHtml()}${loopFavsHtml()}`;
  if (choosing()) return viewChoose();
  return `<div class="ph"><h1>Que voulez-vous faire ?</h1></div>
  <div class="choices">${choice('step', 'create', 'draw', 'Créer un parcours', 'Sur une carte vide, sans vos anciennes traces.')}
  ${choice('step', 'from', 'edit', 'Partir d\'un tracé existant', 'Reprendre une sortie ou un parcours et en changer une partie.')}
  ${choice('step', 'pick', 'pick', 'Choisir un parcours', 'Retrouver, parmi les vôtres, celui qui convient à votre temps.')}</div>`;
}

const askMode = () => { const i = S.idea; return `<div class="field"><label for="i-mode">Je raisonne en</label>${sel('data-i="mode"', i.mode, [['dur', 'Temps disponible'], ['km', 'Distance et dénivelé']], 'i-mode')}</div>
      ${i.mode === 'dur' ? `<div class="field"><label for="i-dur">Nombre d'heures</label><input type="number" id="i-dur" data-i="dur" min="0.5" max="12" step="0.25" value="${i.dur}"></div>${wantsDp() ? dpField() : ''}`
        : `<div class="field"><label for="i-km">Distance (km)</label><input type="number" id="i-km" data-i="km" min="1" max="300" value="${i.km}"></div>${dpField()}`}`; };

/** Choisir un parcours, ou le tracé à reprendre : les mêmes filtres, appliqués tout de suite. */
function viewChoose() {
  const i = S.idea, from = S.step === 'from', { favs, rest, banned, close } = ideaList(), only = (v, label) => `<button class="chip plain" data-act="pickonly" data-v="${v}" aria-pressed="${S.pickOnly === v}">${label}</button>`;
  const cards = l => from ? ideaCards(l).replaceAll('data-act="open"', 'data-act="openfrom"') : ideaCards(l);
  return `<button class="back" data-act="step" data-v="">‹ Retour</button>
  <h1>${from ? 'Quel tracé reprendre ?' : 'Choisir un parcours'}</h1>
  <p class="muted">${from ? 'L\'original est gardé : vous modifiez une copie.' : 'Touchez un tracé pour ouvrir sa fiche.'}</p>
  <div class="box"><div class="grid2">
      <div class="field"><label for="i-type">Pratique</label>${sel('data-i="type"', i.type, [['', 'Toutes'], ...typeOpts()], 'i-type')}</div>
      ${askMode()}
    </div>
    ${runHint()}
    <label class="check"><input type="checkbox" id="i-near" data-i="near"${i.near ? ' checked' : ''}> Départ à moins de <input type="number" id="i-radius" data-i="radius" min="1" max="300" value="${i.radius}" style="width:74px" aria-label="Rayon en km"> km de ma position</label>
    ${i.near && !S.pos ? '<p class="small">Votre position n\'est pas connue. <button class="link" data-act="ideapos">Me localiser</button></p>' : ''}</div>
  <div class="chips">${only('', 'Tous')}${only('plan', 'À faire')}${only('done', 'Déjà faits')}${only('fav', '★ Favoris')}</div>
  ${favs.length + rest.length ? `${close ? '' : '<p><b>Aucun ne correspond vraiment. Voici les plus proches.</b></p>'}${favs.length ? `<h2>Dans vos favoris</h2>${cards(favs)}` : ''}${rest.length ? `<h2>${favs.length ? 'Vos autres tracés' : 'Les plus proches de votre demande'}</h2>${cards(rest)}` : ''}`
    : '<div class="empty"><p class="muted">Aucun tracé ne convient. Élargissez la pratique, le rayon ou le choix juste au-dessus.</p></div>'}
  ${banned ? `<p class="muted small" style="margin-top:8px">${banned > 1 ? `${banned} tracés laissés de côté : ils passent` : 'Un tracé laissé de côté : il passe'} par un segment interdit.</p>` : ''}`;
}

// En course, le dénivelé se choisit aussi quand on raisonne en temps ; à vélo, seulement avec la distance.
const ideaType = () => S.idea.type || mainType();
const wantsDp = () => S.idea.mode === 'km' || onFoot(ideaType());
const dpField = () => `<div class="field"><label for="i-dp">Dénivelé (m, facultatif)</label><input type="number" id="i-dp" data-i="dp" min="0" max="6000" step="50" value="${esc(S.idea.dp)}"></div>`;

// Demande réglée d'avance sur les capacités (i.fit : easy, usual, long), jusqu'à ce que la personne écrive ses propres valeurs (i.fit vide).
function fillAsk() {
  const i = S.idea, type = ideaType(); if (!i.fit) return;
  if (!onFoot(type)) { if (i.fitted) Object.assign(i, { dur: 2, km: 30, dp: '', fitted: false }); return; }
  Object.assign(i, askValues(type, i.fit), { fitted: true });
}
function askValues(type, level) {
  const a = askFor(capOf(type), level), T = TYPES[type], h = Math.max(0.5, Math.floor(a.sec / 900 + 0.3) / 4), dp = Math.round(Math.min(a.dp, a.dp * h * 3600 / a.sec) / 50) * 50;
  // En ville (course à pied, marche), pas de dénivelé imposé : celui du quartier convient.
  return { dur: h, dp: !T.town && dp ? dp : '', km: Math.max(2, Math.round((h / factor(type) - dp / T.climb) * T.flat)) };
}
const asked = type => { const i = S.idea; return { sec: i.mode === 'dur' ? +i.dur * 3600 : estimate(type, +i.km, +i.dp || 0, factor(type)), dp: wantsDp() ? +i.dp || 0 : 0 }; };
// Dépassement d'un parcours proposé. Ce que la personne demande elle-même n'est pas compté contre lui : elle est prévenue au moment de la demande.
function beyond(type, sec, dp) {
  if (!onFoot(type)) return 0;
  const c = capOf(type), a = asked(type);
  return overFit({ max: Math.max(c.max, a.sec * 1.1), dpMax: Math.max(c.dpMax, a.dp * 1.1) }, sec, dp);
}
const beyondTag = (type, sec, dp) => onFoot(type) && overFit(capOf(type), sec, dp) > 0.05 ? `<span class="tag">⚠︎ ${capOf(type).state === 'new' ? 'long pour débuter' : 'au-dessus de vos sorties récentes'}</span>` : '';

// Choix à la mesure de la personne, et ce sur quoi ils reposent.
function runHint() {
  const i = S.idea, type = ideaType(); if (!onFoot(type)) return '';
  const c = capOf(type), a = asked(type), name = TYPES[type].label.toLowerCase(), doing = TYPES[type].run ? 'en courant' : 'à pied';
  const chip = k => { const v = askValues(type, k); return `<button class="chip${i.fit === k ? ' on' : ''}" aria-pressed="${i.fit === k}" data-act="askfit" data-v="${k}">${LEVELS_ASK[k]} : ${i.mode === 'dur' ? fmtDur(v.dur * 3600) : `${v.km} km`}${v.dp ? `, ${fr(v.dp)} m D+` : ''}</button>`; };
  const why = c.state === 'new' ? 'Pas encore assez de sorties pour vous connaître : ces propositions sont prudentes et les durées sont des moyennes. Elles s\'ajusteront après trois sorties chronométrées. Si vous sortez déjà régulièrement, indiquez vos propres valeurs.'
    : c.state === 'back' ? `${c.n ? `Seulement ${c.n} sortie${c.n > 1 ? 's' : ''} ${doing}` : `Aucune sortie ${doing}`} depuis 3 mois : ces propositions sont réduites pour une reprise.`
    : `D'après vos ${c.n} sorties ${doing} des 3 derniers mois. Parmi les plus grosses : ${fmtDur(c.long)}${c.high ? ` et ${fr(c.high)} m D+` : ''}.`;
  const long = a.sec > c.max * 1.02, high = a.dp > c.dpMax * 1.02;
  return `<div class="field"><span class="muted small">À votre mesure (${name})</span><div class="chips">${Object.keys(LEVELS_ASK).map(chip).join('')}</div></div>
    <p class="muted small">${why}</p>
    ${long || high ? `<p class="small edit-msg">Votre demande (environ ${fmtDur(a.sec)}${a.dp ? `, ${fr(a.dp)} m D+` : ''}) dépasse nettement ${c.state === 'new' ? 'une première sortie prudente' : 'ce que vous faites en ce moment'}. Restez plutôt sous ${[long && fmtDur(Math.floor(c.max / 300) * 300), high && `${fr(Math.floor(c.dpMax / 10) * 10)} m D+`].filter(Boolean).join(' et ')}, puis augmentez par étapes.</p>` : ''}`;
}

// Classe des sorties selon leur écart avec la demande (temps, ou distance et dénivelé).
function rankIdeas(list, all) {
  const i = S.idea;
  return list.filter(t => all || !isBanned(t)).map(t => {
    const gk = t.stats.km - +i.km, gd = i.dp && wantsDp() ? (t.stats.dplus || 0) - +i.dp : 0;
    if (i.mode === 'dur') { const d = durOf(t); return { t, s: Math.abs(d / 3600 - +i.dur) / +i.dur + (gd ? Math.abs(gd) / +i.dp : 0), why: gapTag(d, +i.dur) + (i.dp && wantsDp() ? `, ${gd >= 0 ? '+' : '−'} ${fr(Math.abs(gd))} m` : '') }; }
    return { t, s: Math.abs(gk) / +i.km + (i.dp ? Math.abs(gd) / +i.dp : 0), why: `${gk >= 0 ? '+' : '−'} ${fr(Math.abs(gk), 1)} km${i.dp ? `, ${gd >= 0 ? '+' : '−'} ${fr(Math.abs(gd))} m` : ''}` };
  }).map(r => ({ ...r, s: r.s + beyond(r.t.type, durOf(r.t), r.t.stats.dplus) })).sort((a, b) => a.s - b.s);
}
// Trois favoris au plus, sans ceux qui s'écartent de plus de moitié de la demande.
const favIdeas = ranked => ranked.filter(r => r.t.fav && r.s <= 0.5).slice(0, 3);

// Favoris proposés à côté des nouvelles boucles quand le départ est la position actuelle.
function favsForLoops() {
  const i = S.idea;
  if (!S.pos || (i.start !== 'pos' && i.start !== 'around')) return null;
  const km = i.start === 'pos' ? 15 : +(i.around === 'x' ? i.aroundKm : i.around);
  return { km, list: favIdeas(rankIdeas(S.tracks.filter(t => t.type === (i.type || mainType()) && fromMe(t) <= km && (i.dir === '' || offDir(t, +i.dir) <= DIR_MAX)))) };
}
const ideaCards = res => `<ul class="cards">${res.map(r => cardHtml(r.t, `<span class="tag">${r.why}</span>${beyondTag(r.t.type, durOf(r.t), r.t.stats.dplus)}${marksTags(r.t)}`)).join('')}</ul>`;
function loopFavsHtml() {
  const f = S.loopFavs; if (!f) return '';
  return `<h2>Vos favoris au départ de votre position</h2>${f.list.length ? ideaCards(f.list)
    : `<p class="muted small">${S.tracks.some(t => t.fav) ? `Aucun de vos favoris ne part à moins de ${fr(f.km)} km de vous avec ces critères.` : 'Vous n\'avez pas encore de favori. Touchez l\'étoile ☆ d\'une sortie pour qu\'elle soit proposée ici.'}</p>`}`;
}

/** Tracés qui vont avec la demande : favoris d'abord, huit au plus en tout. close : l'un d'eux au moins s'en approche vraiment. */
function ideaList() {
  const i = S.idea, v = S.pickOnly; let list = S.tracks.filter(t => (!i.type || t.type === i.type) && (v === 'plan' ? isPlan(t) : v === 'done' ? !isPlan(t) : v !== 'fav' || t.fav));
  if (i.near && S.pos) list = list.filter(t => fromMe(t) <= +i.radius);
  // Pour modifier un tracé, un passage interdit n'écarte rien : c'est justement lui qu'on voudra changer.
  const banned = S.step === 'from' ? [] : list.filter(isBanned), ranked = rankIdeas(list, S.step === 'from'), favs = v === 'fav' ? [] : favIdeas(ranked);
  // Léger avantage aux sorties qui passent par des segments appréciés plutôt que mis à part ; seules les mieux placées sont comparées.
  const liking = new Map(ranked.slice(0, 40).map(r => [r, r.s + marksScore(r.t) * 0.3])), rest = [...liking.keys()].filter(r => !favs.includes(r)).sort((a, b) => liking.get(a) - liking.get(b)).slice(0, 8 - favs.length), shown = [...favs, ...rest];
  return { favs, rest, shown, banned: banned.length, close: shown.some(r => r.s <= 0.5) };
}
function openFrom(id) { const t = S.tracks.find(x => x.id === id); openEdit({ id: t.id, copy: true }, t, t.name); render(true); }

// Barre de progression des calculs de boucles : elle saute à chaque étape et avance doucement entre deux étapes.
let progTimer;
function progress(frac, msg, next) {
  S.loopBusy = true; S.loopMsg = msg; S.loopProg = frac; S.loopNext = next ?? frac; S.loops = null;
  const bar = $('#lp-bar');
  if (!bar) render(); else { bar.style.width = (frac * 100).toFixed(1) + '%'; $('#lp-msg').textContent = msg; $('#lp-wrap').setAttribute('aria-valuenow', Math.round(frac * 100)); }
  clearInterval(progTimer);
  progTimer = setInterval(() => {
    S.loopProg += (S.loopNext - S.loopProg) * 0.04;
    const b = $('#lp-bar'); if (b) b.style.width = (S.loopProg * 100).toFixed(1) + '%';
  }, 400);
}
function progressEnd() { clearInterval(progTimer); S.loopBusy = false; }

// Dénivelé habituel (m de montée par km) des sorties d'une pratique, de préférence celles parties à moins de 30 km du départ voulu.
function usualClimb(type, start) {
  const ts = rides().filter(t => t.type === type && t.stats.km > 0 && t.stats.dplus != null), near = ts.filter(t => hav(start, t.pts[0]) < 30000);
  const r = (near.length >= 3 ? near : ts).map(t => t.stats.dplus / t.stats.km).sort((a, b) => a - b);
  return r.length ? r[Math.floor(r.length / 2)] : 15;
}

// Directions proposées pour une boucle, en degrés depuis le nord.
const DIRS = [['0', 'Nord', 'le nord'], ['45', 'Nord-est', 'le nord-est'], ['90', 'Est', 'l\'est'], ['135', 'Sud-est', 'le sud-est'],
  ['180', 'Sud', 'le sud'], ['225', 'Sud-ouest', 'le sud-ouest'], ['270', 'Ouest', 'l\'ouest'], ['315', 'Nord-ouest', 'le nord-ouest']];
const dirName = deg => DIRS[Math.round(deg / 45) % 8][2];
const DIR_MAX = 50;       // écart toléré, en degrés, entre la direction voulue et celle de la boucle
const offDir = (t, dir) => dir == null ? 0 : turn(heading(t.pts), dir);
const dirScore = (t, dir) => offDir(t, dir) / 180;      // à qualité égale, la boucle la mieux orientée passe devant

// Options de tracé demandées, ou null. Elles ont besoin du type de chaque voie : ni pour les autres pratiques, ni pour les boucles faites de vos seules traces.
const canPrefer = type => type === 'vtt' && (S.idea.how !== 'loop' || S.idea.net !== 'known');
const prefsOf = type => { const i = S.idea; return canPrefer(type) && (i.up || i.down) ? { up: i.up, down: i.down, min: +i.upMin, flat: S.settings.flat } : null; };

/**
 * Objectif d'une recherche de boucles : une durée ou une distance, et une direction facultative (dir, en degrés, ou null).
 * En durée, km n'est qu'une première distance à essayer : chaque boucle tracée est ensuite jugée sur sa durée estimée, dénivelé compris.
 * ratio(stats) vaut 1 quand l'objectif est atteint, 1,2 quand la boucle est 20 % trop longue.
 */
function loopGoal(type, start) {
  const i = S.idea, hours = i.mode === 'dur' ? +i.dur : null, f = factor(type), climb = usualClimb(type, start);
  const est = st => estimate(type, st.km, st.dplus ?? st.km * climb, f);
  // Dénivelé voulu : en temps, il prend sa part de la durée et la distance se contente du reste.
  const dp = i.dp && wantsDp() ? +i.dp : 0;
  const km = hours && dp && onFoot(type) ? (hours / f - dp / TYPES[type].climb) * TYPES[type].flat : hours ? hours * 3600 / (est({ km: 100, dplus: 100 * climb }) / 100) : +i.km;
  return { hours, km, dp, steep: !!dp && onFoot(type), town: !!TYPES[type].town, dir: i.dir === '' ? null : +i.dir, prefs: prefsOf(type), est, ratio: st => hours ? est(st) / 3600 / hours : st.km / km };
}
// Écart avec le dénivelé voulu, plus ce qui dépasse les capacités de la personne en courant.
const dpGap = (l, goal) => (goal.dp ? Math.abs((l.stats.dplus || 0) - goal.dp) / goal.dp : 0) + beyond(l.type, goal.est(l.stats), l.stats.dplus);
const offGoal = (l, goal) => Math.abs(goal.ratio(l.stats) - 1) + dpGap(l, goal) * 0.7;
const gapTag = (sec, hours) => { const gap = sec / 3600 - hours; return Math.abs(gap) < 0.1 ? 'pile dans le temps' : `${gap > 0 ? '+' : '−'} ${fmtDur(Math.abs(gap) * 3600)}`; };

// Calcul d'itinéraires : serveur Valhalla public d'OpenStreetMap (FOSSGIS), sans compte ni clé.
const VALHALLA = 'https://valhalla1.openstreetmap.de';
const COSTING = {
  vtt:    ['bicycle', { bicycle: { bicycle_type: 'Mountain', use_ferry: 0, use_roads: 0.1, avoid_bad_surfaces: 0, use_hills: 0.8 } }],
  gravel: ['bicycle', { bicycle: { bicycle_type: 'Cross', use_ferry: 0, use_roads: 0.25, avoid_bad_surfaces: 0.2, use_hills: 0.6 } }],
  route:  ['bicycle', { bicycle: { bicycle_type: 'Road', use_ferry: 0, use_roads: 0.6, avoid_bad_surfaces: 0.9 } }],
  rando:  ['pedestrian', { pedestrian: { use_ferry: 0, use_hills: 0.8 } }],
  trail:  ['pedestrian', { pedestrian: { use_ferry: 0, use_hills: 1, use_tracks: 1, walkway_factor: 1.5, sidewalk_factor: 3, max_hiking_difficulty: 3 } }],
  marche: ['pedestrian', { pedestrian: { use_ferry: 0, walkway_factor: 0.8, max_hiking_difficulty: 1 } }],
  course: ['pedestrian', { pedestrian: { use_ferry: 0, walkway_factor: 0.8, max_hiking_difficulty: 1 } }],
};

/** Décode une polyligne Valhalla (précision 6) en [[lat, lon]]. */
function decode6(str) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += next(); lon += next(); out.push([lat / 1e6, lon / 1e6]); }
  return out;
}

/** Point situé à dist mètres de p dans la direction bearing (degrés). */
function dest(p, bearing, dist) {
  const R = 6371000, d = dist / R, b = bearing * Math.PI / 180, la = p[0] * Math.PI / 180, lo = p[1] * Math.PI / 180;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [la2 * 180 / Math.PI, lo2 * 180 / Math.PI];
}

async function valhalla(path, body) {
  const r = await fetch(VALHALLA + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const e = new Error('valhalla'); e.status = r.status; try { e.detail = (await r.json()).error; } catch (_) {} throw e; }
  return r.json();
}

async function routeThrough(type, pts, avoid) {
  const [costing, costing_options] = COSTING[type];
  const j = await valhalla('/route', { costing, costing_options, units: 'kilometers', directions_type: 'none',
    ...(avoid.length ? { exclude_locations: avoidPoints(avoid, 40).map(p => ({ lat: p[0], lon: p[1] })) } : {}),
    locations: pts.map((p, i) => ({ lat: p[0], lon: p[1], type: i === 0 || i === pts.length - 1 ? 'break' : 'through', minimum_reachability: 50, search_filter: { exclude_ferry: true } })) });
  if (j.trip.summary.has_ferry) { const e = new Error('ferry'); e.status = 400; e.detail = 'ce parcours demanderait de prendre un bateau'; throw e; }
  return j.trip.legs.flatMap(l => decode6(l.shape));
}

// Nature du terrain autour de points, d'après le nombre de voies à moins de 150 m : de 0 (nature) à 1 (rues serrées), et 2 en mer ou loin de tout chemin.
// town : pratique qui accepte la ville (course à pied), seule la mer compte alors.
// Renvoie null si le service ne répond pas : les boucles se calculent alors sans cette aide.
const LAND_MAX = 70, landCache = new Map();
async function builtUp(pts, town) {
  const key = p => p[0].toFixed(4) + ',' + p[1].toFixed(4), todo = [...new Map(pts.filter(p => !landCache.has(key(p))).map(p => [key(p), p])).values()];
  try {
    for (let k = 0; k < todo.length; k += LAND_MAX) {
      const part = todo.slice(k, k + LAND_MAX);
      const found = await valhalla('/locate', { costing: 'pedestrian', locations: part.map(p => ({ lat: p[0], lon: p[1], radius: 150, search_filter: { exclude_ferry: true } })) });
      part.forEach((p, n) => {
        const edges = found[n].edges || [], off = Math.min(...edges.map(e => hav(p, [e.correlated_lat, e.correlated_lon])));
        landCache.set(key(p), off < 400 ? Math.min(1, new Set(edges.map(e => e.way_id)).size / 40) : 2);
      });
    }
  } catch (_) { return null; }
  return pts.map(p => { const v = landCache.get(key(p)); return town && v < 2 ? 0 : v; });
}
const mean = a => a.reduce((n, v) => n + v, 0) / a.length;

/** Déplace les points de passage tombés en mer ou en ville vers l'endroit le plus naturel des environs. */
async function toNature(points, radius, town) {
  const around = points.map(p => [p, ...[0.3, 0.6].flatMap(f => [0, 60, 120, 180, 240, 300].map(a => dest(p, a, radius * f)))]);
  const land = await builtUp(around.flat(), town);
  if (!land) return points;
  return around.map((list, k) => {
    const cost = list.map((q, n) => land[k * list.length + n] + hav(points[k], q) / radius * 0.5);
    return list[cost.indexOf(Math.min(...cost))];
  });
}

// Points de passage d'un parcours dont le dénivelé est choisi : parmi des endroits voisins de chaque point, ceux dont les altitudes
// s'enchaînent avec la montée voulue, hors des villes autant que possible. climb : montée voulue de point en point, à vol d'oiseau.
async function toRelief(points, radius, start, climb, town) {
  const around = points.map(p => [p, ...[0.35, 0.7, 1.1].flatMap(f => [0, 60, 120, 180, 240, 300].map(a => dest(p, a, radius * f)))]), all = around.flat();
  const [land, h] = await Promise.all([builtUp(all, town), valhalla('/height', { range: false, shape: [start, ...all].map(p => ({ lat: p[0], lon: p[1] })) }).then(j => j.height, () => null)]);
  if (!h || h.some(v => v == null)) return { ring: await toNature(points, radius, town), up: 0 };
  const list = around.map((a, k) => a.map((q, n) => { const at = k * a.length + n; return { q, h: h[at + 1], c: (land ? land[at] : 0) + hav(points[k], q) / radius * 0.3 }; }));
  let best = null;
  for (const a of list[0]) for (const b of list[1]) for (const c of list[2]) {
    const up = [h[0], a.h, b.h, c.h, h[0]].reduce((n, v, i, s) => n + (i ? Math.max(0, v - s[i - 1]) : 0), 0), cost = a.c + b.c + c.c + 4 * Math.abs(up - climb) / Math.max(climb, 50);
    if (!best || cost < best.cost) best = { cost, up, ring: [a.q, b.q, c.q] };
  }
  return best;
}

/** Choisit n directions bien écartées, en laissant de côté celles qui mènent à la mer ou à la ville. */
async function openAims(start, goal, n, first) {
  const base = first ?? Math.random() * 360, all = Array.from({ length: 12 }, (_, k) => base + k * 30), radius = firstRadius(goal);
  const rings = all.map(a => { const c = dest(start, a, radius); return [60, 105, 150, 180, 210, 255, 300].map(b => dest(c, a + 180 + b, radius)); });
  const land = await builtUp(rings.flat(), goal.town);
  if (!land) return Array.from({ length: n }, (_, k) => base + k * 360 / n);
  // Un peu de hasard, pour ne pas proposer toujours les mêmes boucles.
  const cost = rings.map((ring, k) => mean(land.slice(k * ring.length, (k + 1) * ring.length)) + Math.random() * 0.15), aims = first == null ? [] : [first];
  while (aims.length < n) {
    const free = all.map((a, k) => ({ a, c: cost[k] })).filter(x => aims.every(b => turn(((x.a % 360) + 360) % 360, ((b % 360) + 360) % 360) >= 59));
    aims.push(free.sort((x, y) => x.c - y.c)[0].a);
  }
  return aims;
}

/** Écarte les départs situés en pleine ville ; un village, entouré de campagne, convient. S'il n'y a que la ville, garde les moins urbains. */
async function outOfTown(cands) {
  const spots = cands.map(c => [c.p, ...[0, 120, 240].map(a => dest(c.p, a, 1200))]), land = await builtUp(spots.flat());
  if (!land) return cands;
  const town = new Map(cands.map((c, k) => [c, mean(land.slice(k * 4, k * 4 + 4).map(v => Math.min(1, v)))]));
  const good = cands.filter(c => town.get(c) < 0.6);
  return good.length ? good : [...cands].sort((a, b) => town.get(a) - town.get(b)).slice(0, 3);
}

// Calcul sur sentiers : serveur public BRouter (brouter.de), sans compte, avec des profils qui fuient le goudron.
const BROUTER = 'https://brouter.de/brouter';
const BR_PROFILE = { vtt: { file: 'mtb' }, gravel: { file: 'gravel' }, rando: { file: 'hiking-mountain', set: { path_preference: 4 } }, trail: { file: 'hiking-mountain', set: { path_preference: 4, hiking_routes_preference: 0.1 } },
  course: { file: 'hiking-mountain', set: { consider_town: 'false', consider_noise: 'true', hiking_routes_preference: 0, SAC_scale_limit: 1 },
    // Pistes cyclables d'abord, rues ensuite : le profil d'origine les met à égalité.
    swap: [[/(highway=cycleway +then.*iswet +1\.0 )1\.1/, (_, a) => a + '1.0'], [/(highway=residential\|living_street\s+then.*iswet +1\.0 )1\.1/, (_, a) => a + '1.5'], [/(highway=service +then.*iswet +1\.1 )1\.2/, (_, a) => a + '1.5']] }, route: { builtin: 'fastbike', opts: '&profile:allow_ferries=0&profile:consider_town=1' } };
BR_PROFILE.marche = BR_PROFILE.course;
const brIds = {};
async function brProfile(type, force, prefs) {
  const p = BR_PROFILE[type], id = type + (prefs ? JSON.stringify(prefs) : '');
  if (p.builtin) return p.builtin;
  if (brIds[id] && !force) return brIds[id];
  let text = await (await fetch(`profiles/${p.file}.brf`)).text();
  for (const [k, v] of Object.entries(p.set || {})) text = text.replace(new RegExp(`(assign +${k} +(?:= *)?)[^\\s=]+`), `$1${v}`);
  for (const [re, by] of p.swap || []) { if (!re.test(text)) throw new Error('profil inattendu : ' + re); text = text.replace(re, by); }
  if (prefs) text = tuneProfile(text, prefs);
  const j = await (await fetch(BROUTER + '/profile', { method: 'POST', body: text })).json();
  if (j.error || !j.profileid) throw new Error('profil refusé : ' + j.error);       // sans « status » : on passe au calculateur de secours
  return (brIds[id] = j.profileid);
}
// Les segments interdits deviennent des zones très « coûteuses » de 20 m de rayon : le calcul les contourne sans rester bloqué, et un tracé qui y passe quand même est écarté ensuite.
// block : tracés à quitter franchement, pour obtenir un vrai autre chemin. prefs : options de tracé (prefsOf).
// hard : segments interdits que le calcul ne peut pas traverser du tout, quand le détour « coûteux » n'a pas suffi.
async function brRoute(type, pts, avoid, shun = [], block = [], prefs = null, hard = []) {
  // Rues de village à contourner : zones « coûteuses » de 70 m de rayon, que le calcul évite s'il existe un autre chemin.
  const nogos = avoidPoints(avoid, 60).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)},20,400`).concat(shun.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)},70,40`), avoidPoints(block, 60).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)},20,400`), avoidPoints(hard, 60).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)},20`)).join('|');
  const ask = async id => fetch(`${BROUTER}?lonlats=${pts.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join('|')}&profile=${id}&alternativeidx=0&format=geojson${BR_PROFILE[type].opts || ''}${nogos ? '&nogos=' + nogos : ''}`);
  let r = await ask(await brProfile(type, false, prefs));
  if (!r.ok && !BR_PROFILE[type].builtin) {
    const txt = await r.clone().text();
    if (/profile/i.test(txt)) r = await ask(await brProfile(type, true, prefs));   // profil expiré côté serveur : on le renvoie
  }
  for (const wait of [2000, 5000]) {                                         // serveur surchargé : un nouvel essai suffit en général
    if (r.ok || !/watchdog|retry later/.test(await r.clone().text())) break;
    await new Promise(ok => setTimeout(ok, wait)); r = await ask(await brProfile(type, false, prefs));
  }
  if (!r.ok) {
    // Point de passage tombé sur un chemin sans issue vers le reste du réseau : on s'en passe.
    const k = +(/target island detected for section (\d+)/.exec(await r.clone().text())?.[1] ?? NaN) + 1;
    if (k > 0 && k < pts.length - 1 && pts.length > 4) return brRoute(type, pts.filter((_, n) => n !== k), avoid, shun, block, prefs, hard);
    const e = new Error('brouter'); e.status = r.status; e.detail = (await r.text()).slice(0, 200); throw e;
  }
  const f = (await r.json()).features[0], [head, ...rows] = f.properties.messages || [[]], tags = head.indexOf('WayTags');
  // Chaque ligne du calculateur décrit la portion qui finit à ses coordonnées : on note sur chaque point s'il est en grande ville, sur du goudron, dans une rue.
  const lon = head.indexOf('Longitude'), lat = head.indexOf('Latitude'); let row = 0;
  return f.geometry.coordinates.map(c => {
    // Une ligne peut manquer dans le tracé, près d'un point de passage : on regarde aussi les suivantes, sinon tout le reste garderait son type de voie.
    let n = row; while (n < row + 6 && rows[n] && !(Math.abs(+rows[n][lon] - c[0] * 1e6) < 1.5 && Math.abs(+rows[n][lat] - c[1] * 1e6) < 1.5)) n++;
    const hit = n < row + 6 && rows[n], t = (hit || rows[row])?.[tags] || '';
    if (hit) row = n + 1;
    return [c[1], c[0], c[2], { town: /estimated_town_class=[1-6]/.test(t), road: isPaved(t), street: isStreet(t), kind: wayKind(t), soft: /highway=(cycleway|footway|pedestrian|living_street|path|track)\b|sidewalk=(both|left|right|yes)/.test(t) }];
  });
}

// Un segment est-il du côté voulu ? Sans direction choisie, tous conviennent.
const inDir = (s, start, goal) => goal.dir == null || turn(bearing(start, s.pts[s.pts.length >> 1]), goal.dir) <= 60;

const firstRadius = goal => goal.km * 1000 / (2 * Math.PI * 1.4);
/** Kilomètres en grande ville et sur goudron, et rues de village à plus de 600 m du départ (celles du départ sont inévitables). */
function wayKinds(coords, start) {
  const streets = [], kinds = {}; let town = 0, road = 0, soft = 0, since = 1e9;
  for (let i = 1; i < coords.length; i++) {
    const c = coords[i], d = hav(coords[i - 1], c), k = c[3];
    kinds[k.kind] = (kinds[k.kind] || 0) + d / 1000;
    if (k.town) town += d / 1000;
    if (k.road) road += d / 1000;
    if (k.soft) soft += d / 1000;
    if (!k.street) { since = 1e9; continue; }
    since += d;
    if (since >= 110 && hav(c, start) > 600) { streets.push([c[0], c[1]]); since = 0; }
  }
  return { town, road, soft, streets, kinds };
}
/** Répartition d'une boucle par type de voie, du plus long au plus court ; vide si le calculateur ne la donne pas. */
const kindsHtml = l => { const all = Object.values(l.kinds || {}).reduce((n, v) => n + v, 0); return all ? `<span class="sub">${QUALITIES.way.map(([k, label]) => [l.kinds[k] || 0, k === 'dfci' ? 'Piste' : label]).filter(([v]) => v / all >= 0.01).sort((a, b) => b[0] - a[0]).map(([v, label]) => `${label} ${Math.round(v / all * 100)} %`).join(' · ')}</span>` : ''; };

// Type de voie d'un segment, demandé une fois à OpenStreetMap par le calculateur d'itinéraires ; proposé, jamais imposé.
const wayAsked = new Set();
async function guessWay(s) {
  if (s.way || wayAsked.has(s.id) || !navigator.onLine) return;
  wayAsked.add(s.id);
  try {
    const route = await brRoute(s.type, viaPoints(s, s.km), []), { kinds } = wayKinds(route, route[0]), all = Object.values(kinds).reduce((n, v) => n + v, 0);
    const [kind, km] = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0];
    // Seulement si le calcul a bien suivi le segment et qu'un type de voie domine.
    if (s.d || s.way || all > s.km * 1.4 || km < all * 0.6 || !measure(route, [s]).segs.length) return;
    Object.assign(s, { way: kind, wayAuto: true, updatedAt: Date.now() }); await saveSegs();
    if (!S.segEdit && !S.edit && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) render();
  } catch (_) { /* hors ligne ou service occupé : le type de voie reste à indiquer à la main */ }
}
// Options de tracé : ce que la boucle en respecte (fit), et ce que donnerait la même à l'envers (back) ; vide sans option.
const prefFit = (coords, prefs) => { const fit = prefs && fitOf(coords, prefs); return fit ? { prefs, fit, back: missOf(fitOf(coords, prefs, true), prefs) } : {}; };
const dfciClimb = l => { const d = l.prefs?.up && dfciOf(l.pts); return d ? climbsOn(l.fit, d.runs) : null; };
const prefMiss = l => l.fit ? missOf(l.fit, l.prefs, dfciClimb(l)) : 0;
const pctOf = (v, all) => `${Math.round(Math.min(1, v / all) * 100)} %`;
/** Options de tracé respectées, pour la fiche d'une boucle ; la part de DFCI s'ajoute quand la carte de l'IGN a répondu. */
function prefHtml(l) {
  if (!l.fit) return '';
  const { up, track, down, single } = l.fit, d = dfciClimb(l), rows = [];
  if (l.prefs.up) rows.push(up < 0.05 ? `Aucune montée de ${l.prefs.min} % ou plus` : `Montées de ${l.prefs.min} % ou plus : ${fr(up, 1)} km, ${pctOf(Math.max(track, d || 0), up)} sur piste${d == null ? '' : `, dont DFCI ${pctOf(d, up)}`}`);
  if (l.prefs.down) rows.push(down < 0.05 ? 'Presque pas de descente' : `Descentes : ${fr(down, 1)} km, ${pctOf(single, down)} en single`);
  return rows.join('<br>');
}
const townShare = l => TYPES[l.type].town ? 0 : (l.town || 0) / l.stats.km;
const roadShare = l => (l.road || 0) / l.stats.km;      // part de goudron (0 si le calculateur de secours ne la donne pas)
// Goudron à éviter, sauf sur route ; en course à pied, ce sont les voies sans trottoir ni piste cyclable.
const roadCost = l => l.type === 'route' ? 0 : TYPES[l.type].town ? (l.soft == null ? 0 : (1 - Math.min(1, l.soft / l.stats.km)) * 0.4) : roadShare(l) * 0.6;
const TOWN_MAX = 0.15;    // part de grande ville tolérée dans une boucle
// Garde les boucles qui restent hors des villes ; s'il n'y en a aucune, les montre quand même, la moins urbaine d'abord, en le disant.
function outside(loops) {
  const good = loops.filter(l => townShare(l) <= TOWN_MAX);
  if (good.length || !loops.length) return good;
  S.loopNote = `${S.loopNote} Aucune boucle n'évite vraiment la ville depuis ce départ : essayez un départ plus loin du centre.`.trim();
  return [...loops].sort((a, b) => townShare(a) - townShare(b));
}

// Une boucle = le départ et trois points répartis sur un cercle ; le rayon est ajusté pour approcher la durée ou la distance voulue.
async function makeLoop(type, start, goal, toward, clockwise, engine, net) {
  let radius = firstRadius(goal), best = null, bestGap = Infinity, rise = 1.6;       // rise : dénivelé réel pour 1 m de montée à vol d'oiseau
  const reach = s => Math.min(...s.pts.map(p => hav(start, p))) / 1000;
  // Interdits dans les deux sens : contournés d'office. Dans un seul sens : seulement si la boucle les prend dans ce sens.
  let avoid = segsOf(type).filter(s => markOf(s, false) === 'avoid' && markOf(s, true) === 'avoid' && reach(s) < goal.km / 2);
  let liked = net ? segsOf(type).filter(s => mainMark(s) === 'like' && reach(s) < goal.km / 2.5 && inDir(s, start, goal)) : [];
  for (let pass = 0; pass < (goal.steep ? 6 : goal.hours ? 4 : 3); pass++) {
    const center = dest(start, toward, radius), circle = [90, 180, 270].map(a => dest(center, toward + 180 + a, radius));
    const { ring, up } = goal.steep ? await toRelief(circle, radius, start, goal.dp / rise, goal.town) : { ring: await toNature(circle, radius, goal.town), up: 0 };
    // Les segments appréciés proches du cercle (deux au plus) remplacent le point de passage voisin ; on tourne dans le sens qui les enchaîne le mieux.
    // Ceux retenus au premier passage le restent quand le rayon est ajusté.
    const around = cw => {
      const w = cw ? ring : [...ring].reverse(), used = {}, kept = [];
      const near = liked.map(s => { const mid = s.pts[s.pts.length >> 1], d = w.map(p => hav(p, mid)), k = d.indexOf(Math.min(...d)); return { s, k, d: d[k] }; }).filter(x => pass || x.d < radius * 1.3).sort((a, b) => a.d - b.d);
      for (const x of near) if (!used[x.k] && Object.keys(used).length < 2) {
        // Dans le sens apprécié ; si les deux le sont, celui qui prolonge le mieux le parcours.
        const from = w[x.k - 1] || start, next = w[x.k + 1] || start, ends = v => hav(from, v[0]) + hav(v[v.length - 1], next);
        used[x.k] = [false, true].filter(b => markOf(x.s, b) === 'like').map(b => viaPoints(oriented(x.s, b), goal.km / 4)).sort((a, b) => ends(a) - ends(b))[0]; kept.push(x.s);
      }
      const stops = w.map((p, k) => used[k] || [p]), all = [start, ...stops.flat(), start];
      return { stops, kept, len: all.reduce((n, p, k) => n + (k ? hav(all[k - 1], p) : 0), 0) };
    };
    const one = around(clockwise), two = around(!clockwise), turn = two.len < one.len * 0.98 ? two : one, stops = turn.stops;
    liked = turn.kept;
    let knownParts = 0, way = stops.flat();
    if (net) {
      // Mélange : un point de passage proche d'un sentier connu est remplacé par un tronçon d'environ 1,5 km de ce sentier.
      let last = start; const mixed = [];
      for (const stop of stops) {
        if (stop.length > 1) { mixed.push(...stop); last = stop[stop.length - 1]; knownParts++; continue; }
        const w = stop[0], near = nearest(net, w, true);
        if (near.node < 0 || near.dist > Math.max(600, radius * 0.4)) { mixed.push(w); last = w; continue; }
        const a = [net.lat[near.node], net.lon[near.node]], far = along(net, near.node, 1500), b = [net.lat[far.node], net.lon[far.node]];
        if (!far.canReturn || hav(last, a) <= hav(last, b)) mixed.push(a, b); else mixed.push(b, a);
        last = mixed[mixed.length - 1]; knownParts++;
      }
      way = mixed;
    }
    const trace = async (shun = []) => {
      const pts = [start, ...way, start], raw = engine === 'valhalla' ? await withHeights(await routeThrough(type, pts, avoid)) : await brRoute(type, pts, avoid, shun, [], goal.prefs);
      // Les antennes en aller-retour sont retirées, sauf celles qui suivent un segment apprécié ; la distance perdue est retrouvée en élargissant la boucle.
      const coords = trimSpurs(raw, part => liked.length > 0 && measure(part, liked).like >= 0.2);
      return { type, knownParts, overlap: overlapOf(coords), ...(engine === 'valhalla' ? {} : { ...wayKinds(coords, start), ...prefFit(coords, goal.prefs) }), ...analyse(coords.map(c => ({ lat: c[0], lon: c[1], ele: c[2] ?? null, t: null }))) };
    };
    let loop;
    try { loop = await trace(); }
    catch (e) { if (best) break; throw e; }          // l'ajustement a échoué : la boucle précédente reste valable
    // Le calculateur ne connaît pas le sens interdit d'un segment : s'il l'a pris à contresens de l'avis donné, on recalcule en le contournant.
    const hits = [...marksOf(loop).bad.keys()];
    if (hits.length) {
      const before = avoid, better = async () => { try { const other = await trace(); if (marksOf(other).avoid < marksOf(loop).avoid - 0.05) loop = other; } catch (_) { /* on essaie autrement */ } };
      if (hits.some(s => !before.includes(s))) { avoid = [...new Set([...before, ...hits])]; await better(); }
      // Un point de passage tombé sur le segment interdit, ou tout près, y ramène toujours le calcul : on s'en passe.
      const free = way.filter(p => hits.every(s => Math.min(...s.pts.map(q => hav(p, q))) > 400));
      if (isBanned(loop) && free.length && free.length < way.length) { const all = way; way = free; await better(); if (isBanned(loop)) way = all; }
      // Contournement impossible : la même boucle dans l'autre sens, sauf si elle suit un segment apprécié dans un sens précis.
      if (isBanned(loop) && !liked.length && hits.every(s => markOf(s, false) !== markOf(s, true))) { avoid = before; way = [...way].reverse(); await better(); }
    }
    // Options de tracé : ce qui monte dans un sens descend dans l'autre. Si la boucle à l'envers les respecte mieux, on la calcule dans ce sens.
    if (loop.back != null && !liked.length && loop.back < prefMiss(loop) + 0.2) {
      const keep = way; way = [...way].reverse();
      try { const other = await trace(); if (prefMiss(other) < prefMiss(loop) && marksOf(other).avoid <= marksOf(loop).avoid && Math.abs(goal.ratio(other.stats) - 1) <= Math.abs(goal.ratio(loop.stats) - 1) + 0.15) loop = other; else way = keep; }
      catch (_) { way = keep; }
    }
    // La boucle traverse un village par ses rues : second calcul en les contournant, gardé s'il y a nettement moins de goudron sans trop changer la longueur.
    if (type !== 'route' && !TYPES[type].town && loop.streets && loop.streets.length >= 3) {
      try {
        const other = await trace(loop.streets.slice(0, 40));
        if (roadShare(other) < roadShare(loop) - 0.03 && Math.abs(goal.ratio(other.stats) - 1) <= Math.abs(goal.ratio(loop.stats) - 1) + 0.15 && marksOf(other).avoid <= marksOf(loop).avoid && prefMiss(other) <= prefMiss(loop) + 0.1) loop = other;
      } catch (_) { /* la boucle d'origine reste valable */ }
    }
    const ratio = goal.ratio(loop.stats), gap = Math.abs(ratio - 1), miss = gap + (isBanned(loop) ? 10 : 0) + townShare(loop) + loop.overlap * 0.8 + roadCost(loop) + prefMiss(loop) * 0.4 + dpGap(loop, goal) * (goal.steep || onFoot(type) ? 0.7 : 0);
    if (miss < bestGap) { best = loop; bestGap = miss; }
    if (gap < (goal.hours ? 0.1 : 0.2) && !isBanned(loop) && !(goal.steep && dpGap(loop, goal) > 0.15)) break;
    if (up > 20 && loop.stats.dplus) rise = Math.max(1, Math.min(6, loop.stats.dplus / up));
    radius *= Math.max(0.4, Math.min(2.5, 1 / ratio));
  }
  if (isBanned(best)) throw bannedError();
  // Presque tout était en aller-retour : mieux vaut essayer ailleurs que proposer un bout de chemin.
  if (goal.ratio(best.stats) < 0.5) { const e = new Error('aller-retour'); e.status = 400; e.detail = 'seulement des allers-retours dans cette direction'; throw e; }
  return best;
}

async function withHeights(coords) {
  let h = [];
  try { h = (await valhalla('/height', { range: false, shape: coords.map(c => ({ lat: c[0], lon: c[1] })) })).height || []; } catch (_) { /* sans altitude : la boucle reste utilisable */ }
  return coords.map((c, i) => [c[0], c[1], h[i]]);
}

// Réseau des sentiers connus, reconstruit seulement quand les sorties de la pratique changent.
let netCache = { sig: '', net: null };
function knownNetwork(type) {
  const ts = rides().filter(t => t.type === type), sig = type + ':' + ts.map(t => t.id + '@' + t.pts.length).join('|') + segSig(type);
  if (netCache.sig !== sig) netCache = { sig, net: buildNetwork(ts, segsOf(type)) };
  return netCache.net;
}

// Boucles sur sentiers connus, les plus proches de l'objectif d'abord. En durée, une seconde recherche corrige la distance si le relief l'exige.
function composeFor(net, node, type, goal) {
  const liked = segsOf(type).filter(s => mainMark(s) === 'like');
  const compose = km => composeLoops(net, node, km * 1000, goal.dir).map(f => trimSpurs(f.coords, part => liked.length > 0 && measure(part, liked).like >= 0.2))
    .map(coords => ({ type, known: true, overlap: overlapOf(coords), ...analyse(coords.map(c => ({ lat: c[0], lon: c[1], ele: c[2], t: null }))) })).filter(l => offDir(l, goal.dir) <= DIR_MAX);
  const score = l => Math.abs(goal.ratio(l.stats) - 1) + l.overlap * 1.5 + marksScore(l) + dirScore(l, goal.dir);
  const loops = compose(goal.km).sort((a, b) => score(a) - score(b));
  if (goal.hours && loops.length) {
    const r = goal.ratio(loops[0].stats);
    if (Math.abs(r - 1) > 0.05) loops.push(...compose(goal.km / r));
  }
  const free = loops.filter(l => !isBanned(l));
  goal.banned = loops.length > 0 && !free.length;
  return free.sort((a, b) => score(a) - score(b));
}

// Compose des boucles en enchaînant des tronçons de sorties déjà enregistrées.
function genKnownLoops(type, start, goal, fail) {
  const net = knownNetwork(type);
  if (!net) return false;
  const near = nearest(net, start);
  if (near.dist > 400) return false;
  const loops = composeFor(net, near.node, type, goal);
  if (!loops.length && goal.banned) return fail(BANNED_MSG);
  if (!loops.length && goal.dir != null) return fail(`Vos tracés ne permettent pas de boucle de cette longueur vers ${dirName(goal.dir)} depuis ce point. Essayez une autre direction, ou choisissez « Mélange ».`);
  if (!loops.length) return fail('Vos tracés ne permettent pas de boucle de cette longueur depuis ce point. Essayez une sortie plus courte ou un autre départ.');
  const score = l => Math.abs(goal.ratio(l.stats) - 1) + l.overlap * 1.5 + marksScore(l) + dirScore(l, goal.dir) + dpGap(l, goal);
  presentLoops(distinct(loops.sort((a, b) => score(a) - score(b))).slice(0, 3), goal);
  return true;
}

// Écarte les boucles presque identiques à une autre déjà retenue.
function distinct(loops) {
  const kept = [];
  for (const l of loops) if (!kept.some(k => Math.abs(k.stats.km - l.stats.km) < 0.3 && Math.abs((k.stats.dplus || 0) - (l.stats.dplus || 0)) < 15)) kept.push(l);
  return kept;
}

function presentLoops(loops, goal) {
  for (const l of loops) { l.est = goal.est(l.stats); l.hours = goal.hours; l.dpWish = goal.steep ? goal.dp : 0; l.dir = goal.dir == null ? null : heading(l.pts); l.wish = !!goal.prefs; }
  S.loops = loops; S.loopSel = 0; S.loopMsg = ''; progressEnd(); render(true);
}

// Données OpenStreetMap (service Overpass, deux serveurs) ; null si aucun ne répond.
async function overpass(q, ms = 30000) {
  for (const host of ['https://overpass-api.de', 'https://overpass.private.coffee']) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(host + '/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
      if (!r.ok) continue;
      const j = await r.json();
      if (j.remark && !j.elements.length) continue;          // demande interrompue par le serveur
      return j.elements;
    } catch (_) { /* serveur suivant */ } finally { clearTimeout(timer); }
  }
  return null;
}
// Parkings publics situés à moins de 150 m d'un sentier ou d'une piste.
async function trailheads(center, radius) {
  const q = `[out:json][timeout:25];way[highway~"^(path|track)$"](around:${Math.round(radius)},${center[0].toFixed(5)},${center[1].toFixed(5)})->.w;`
    + `nwr[amenity=parking][access!~"^(private|customers|no|permit|delivery)$"](around.w:150);out center tags 120;`;
  return (await overpass(q) || []).map(e => ({ p: [e.lat ?? e.center.lat, e.lon ?? e.center.lon], label: e.tags?.name ? `parking « ${e.tags.name} »` : 'parking au bord des sentiers' }));
}

// Boucles dont le départ se trouve dans un rayon autour de la position : une boucle par point de départ, trois départs bien répartis.
async function genAround(type, goal, fail) {
  const i = S.idea;
  const R = +(i.around === 'x' ? i.aroundKm : i.around);
  if (!(R >= 1 && R <= 200)) return fail('Indiquez un rayon entre 1 et 200 km.');
  const net = knownNetwork(type), cands = [];
  for (const t of S.tracks) {
    if (t.type !== type) continue;
    const p = [t.pts[0][0], t.pts[0][1]];
    if (hav(S.pos, p) / 1000 <= R && !cands.some(c => hav(c.p, p) < 400)) cands.push({ p, label: `départ de « ${t.name} »`, known: true });
  }
  let nKnown = cands.length;
  if (i.net !== 'known') {
    progress(0.02, `Recherche de parkings au bord des sentiers à moins de ${fr(R)} km…`, 0.2);
    for (const c of await trailheads(S.pos, R * 1000)) if (!cands.some(k => hav(k.p, c.p) < 400)) cands.push(c);
  }
  if (!cands.length) return fail(i.net === 'known' ? `Aucune de vos sorties ${TYPES[type].label} ne part à moins de ${fr(R)} km d'ici. Agrandissez le rayon ou choisissez « Mélange ».`
    : `Aucun point de départ trouvé à moins de ${fr(R)} km. Agrandissez le rayon, ou placez le départ à la main sur la carte.`);
  // Parmi vos départs et les parkings les plus divers, seuls ceux hors des villes sont gardés.
  if (i.net !== 'known') {
    const mix = a => a.map(c => [Math.random(), c]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const some = [...mix(cands.slice(0, nKnown)).slice(0, 20), ...mix(cands.slice(nKnown)).slice(0, 30)], kept = goal.town ? some : await outOfTown(some);
    cands.splice(0, cands.length, ...kept.filter(c => c.known), ...kept.filter(c => !c.known)); nKnown = kept.filter(c => c.known).length;
  }
  // Trois départs : un premier au hasard (parmi vos départs connus s'il y en a), puis les plus éloignés les uns des autres.
  const picked = cands.splice(Math.floor(Math.random() * (nKnown || cands.length)), 1);
  while (picked.length < 3 && cands.length) {
    let bi = 0, bd = -1;
    cands.forEach((c, k) => { const d = Math.min(...picked.map(q => hav(q.p, c.p))); if (d > bd) { bd = d; bi = k; } });
    picked.push(cands.splice(bi, 1)[0]);
  }
  const loops = [], mixNet = i.net === 'mix' ? net : null; let engine = 'brouter', lastErr = null;
  for (let n = 0; n < picked.length; n++) {
    const d = picked[n];
    progress(0.2 + 0.8 * n / picked.length, `Boucle ${n + 1} sur ${picked.length} (${d.label})…`, 0.2 + 0.8 * (n + 1) / picked.length);
    await new Promise(r => setTimeout(r, 30));
    try {
      let l = null;
      if (i.net === 'known') {
        l = composeFor(net, nearest(net, d.p).node, type, goal)[0];
      } else l = await makeLoop(type, d.p, goal, goal.dir ?? (await openAims(d.p, goal, 1))[0], n % 2 === 0, engine, mixNet);
      if (l) { l.from = d.label; l.fromKm = hav(S.pos, d.p) / 1000; loops.push(l); }
    } catch (e) { lastErr = e; if (!e.status && engine === 'brouter') { engine = 'valhalla'; n--; } }
  }
  if (!loops.length && (lastErr?.banned || goal.banned)) return fail(BANNED_MSG);
  if (!loops.length && !lastErr && goal.dir != null) return fail(`Aucune boucle de cette longueur ne part vers ${dirName(goal.dir)} depuis ces départs. Essayez une autre direction ou agrandissez le rayon.`);
  if (!loops.length) return fail(lastErr && !lastErr.status ? 'Le service de calcul est injoignable. Vérifiez votre connexion.'
    : 'Aucune boucle de cette longueur n\'a pu être tracée depuis ces départs. Essayez une autre distance.');
  S.loopEngine = engine; S.loopNote = ''; presentLoops(towardDir(outside(loops), goal), goal);
}

// Garde les boucles qui vont du côté voulu. S'il n'y en a aucune (mer, falaise, pas de chemin), on les montre quand même en le disant.
function towardDir(loops, goal) {
  const good = loops.filter(l => offDir(l, goal.dir) <= DIR_MAX);
  if (!good.length) S.loopNote = `${S.loopNote} Aucun chemin ne permet une boucle franchement vers ${dirName(goal.dir)} : voici les plus proches.`.trim();
  return good.length ? good : loops.sort((a, b) => offDir(a, goal.dir) - offDir(b, goal.dir));
}

// Voies et altitudes de la dernière zone demandée : changer une option relance la recherche sans rien télécharger.
let areaCache = {};
async function areaData(zone) {
  const q = zoneQuery(zone);
  if (areaCache.q !== q) { const ways = await overpass(q); if (!ways) return null; areaCache = { q, ways, ele: new Map() }; }
  return areaCache;
}
const HEIGHTS_MAX = 8000;
/** Altitude des points donnés, demandée une seule fois pour chacun ; null si le service ne répond pas. */
async function areaHeights(data, pts) {
  const key = p => p[0] + ',' + p[1], todo = [...new Map(pts.filter(p => !data.ele.has(key(p))).map(p => [key(p), p])).values()];
  try {
    for (let k = 0; k < todo.length; k += HEIGHTS_MAX) {
      const part = todo.slice(k, k + HEIGHTS_MAX), ask = () => valhalla('/height', { range: false, shape: part.map(p => ({ lat: p[0], lon: p[1] })) });
      const { height } = await ask().catch(ask);          // un second essai suffit en général
      part.forEach((p, n) => data.ele.set(key(p), height[n]));
    }
  } catch (_) { return null; }
  return pts.map(p => data.ele.get(key(p)) ?? null);
}

/**
 * Itinéraires dans une zone dessinée, ou par des points obligatoires : composés sur l'appareil à partir des voies d'OpenStreetMap,
 * sans prendre deux fois la même (js/zone.js). start : départ voulu, ou null pour laisser choisir.
 */
async function genArea(type, start, goal, fail) {
  const i = S.idea, inZone = i.how === 'zone', short = !inZone && !i.extend, from = start || (inZone ? null : i.vias[0]);
  const zone = inZone ? outline(i.zone) : zoneAround(start ? [start, ...i.vias] : i.vias, short ? 1000 : Math.max(700, Math.min(2500, goal.km * 60)));
  if (areaKm2(zone) > AREA_MAX) return fail(inZone ? `Cette zone est trop grande (${fr(areaKm2(zone))} km², ${AREA_MAX} au plus). Rapprochez ses points.` : 'Ces points sont trop éloignés les uns des autres, ou du départ. Rapprochez-les.');
  if (inZone && areaKm2(zone) < 0.05) return fail('Cette zone est trop petite. Écartez ses points.');
  progress(0.03, 'Lecture des sentiers de la zone…', 0.3);
  const data = await areaData(zone);
  if (!data) return fail('Le service qui fournit les sentiers ne répond pas. Vérifiez votre connexion, ou réessayez dans une minute.');
  progress(0.3, 'Lecture du relief…', 0.4); await new Promise(r => setTimeout(r, 30));
  // Départ laissé au choix : les départs de vos sorties dans la zone d'abord, puis un endroit où une route rencontre un chemin.
  const own = [];
  if (!from) for (const t of rides()) { const p = t.pts[0]; if (t.type === type && zone.length && hav(p, zone[0]) < 60000 && own.length < 12 && !own.some(o => hav(o.p, p) < 400) && L.latLngBounds(zone).contains([p[0], p[1]])) own.push({ p: [p[0], p[1]], label: `départ de « ${t.name} »` }); }
  const spots = from ? [from, ...(inZone ? [] : start ? i.vias : i.vias.slice(1))] : own.map(o => o.p);
  const g = buildZone(data.ways, zone, type, spots), nothing = `Aucun chemin praticable en ${TYPES[type].label} n'a été trouvé ${inZone ? 'dans cette zone. Agrandissez-la ou déplacez-la.' : 'autour de ces points.'}`;
  if (g.edges.length < 3) return fail(nothing);
  const far = spots.map((p, n) => g.at[n] < 0 ? Infinity : hav(p, g.nodes[g.at[n]]));
  if (from && far.includes(Infinity)) return fail(far[0] === Infinity ? 'Le départ est à plus de 3 km des chemins de la zone. Choisissez-en un plus proche.' : `Le point ${far.indexOf(Infinity) + (start ? 0 : 1)} est trop loin de tout chemin relié aux autres. Déplacez-le.`);
  const heights = await areaHeights(data, shapeOf(g)), avoidOld = i.net === 'new', prefs = goal.prefs;
  weigh(g, { heights, segs: segsOf(type), cells: riddenCells(rides().filter(t => avoidOld || t.type === type), zone), ridden: avoidOld ? 'avoid' : i.net === 'known' ? 'prefer' : '', prefs });
  const stops = from && !inZone ? g.at.slice(1) : [], roads = from ? [] : roadStarts(g), ok = [], past = new Uint8Array(g.edges.length); let banned = false, fix = 1;
  const ownAt = own.map((o, n) => ({ ...o, n: g.at[n] })).filter((o, n) => o.n >= 0 && far[n] < 150 && g.adj[o.n].some(k => !g.edges[k].bridge));
  for (let n = 0; n < 3; n++) {
    const lo = 0.4 + n * 0.2, tick = part => { const b = $('#lp-bar'); S.loopProg = lo + part * 0.2; if (b) b.style.width = (S.loopProg * 100).toFixed(1) + '%'; };
    progress(lo, `Itinéraire ${n + 1} sur 3…`); await new Promise(r => setTimeout(r, 30));
    // Une proposition sur trois au plus part d'un endroit nouveau quand vos propres départs suffisent.
    const mine = !from && ownAt.length && (n < 2 || !roads.length) ? ownAt.splice(Math.floor(Math.random() * ownAt.length), 1)[0] : null;
    const at = from ? g.at[0] : mine ? mine.n : roads[Math.floor(Math.random() * roads.length)];
    if (at == null) break;
    const order = i.ordered ? stops : orderStops(g, at, stops, i.back); let found = null;
    for (let pass = 0; pass < 3; pass++) {
      const seed = stops.length ? through(g, at, order, i.back) : found?.walk.steps;
      if (!seed && stops.length) { banned = segsOf(type).some(isForbidden); break; }
      const walk = await compose(g, at, { closed: i.back, past, seed, stops, ordered: i.ordered, short, tick, ms: pass ? 1200 : 2500, ratio: (km, up) => goal.ratio({ km, dplus: heights ? up * fix : null }) });
      if (!walk) break;
      const coords = coordsOf(g, walk.steps), share = sharesOf(g, walk.steps);
      const l = { type, how: i.how, overlap: overlapOf(coords), out: inZone ? share.out / 1000 : 0, ridden: share.ridden, crossed: walk.crossed, walk, ...wayKinds(coords, coords[0]), ...prefFit(coords, prefs), ...analyse(coords.map(c => ({ lat: c[0], lon: c[1], ele: c[2], t: null }))) };
      // Un segment interdit échappé au tri des voies : elles sont fermées, et la recherche recommence.
      if (isBanned(l)) { banned = true; for (const s of walk.steps) if (g.edges[s.k].bad[s.d] > 0) g.edges[s.k].ok[s.d] = false; found = null; continue; }
      if (!found || short || Math.abs(goal.ratio(l.stats) - 1) < Math.abs(goal.ratio(found.stats) - 1)) found = l;
      // Le dénivelé de la trace entière diffère de la somme de ses voies : on corrige l'estimation si l'écart compte.
      if (short || !goal.hours || !walk.dplus || Math.abs(goal.ratio(l.stats) - walk.ratio) < 0.05) break;
      fix = l.stats.dplus / walk.dplus;
    }
    if (!found) continue;
    for (const s of found.walk.steps) past[s.k] = 1;
    delete found.walk; if (mine) found.from = mine.label; ok.push(found);
  }
  if (!ok.length) return fail(banned ? 'Un segment interdit barre le passage. Changez la zone ou les points.' : nothing);
  const notes = [], best = Math.max(...ok.map(l => goal.ratio(l.stats))), least = Math.min(...ok.map(l => goal.ratio(l.stats)));
  if (!short && best < 0.88) notes.push(`${inZone ? 'La zone n\'a' : 'Les environs de ces points n\'ont'} pas assez de chemins différents pour atteindre ${goal.hours ? fmtDur(goal.hours * 3600) : fr(goal.km) + ' km'} sans repasser au même endroit.`);
  if (stops.length && !short && least > 1.15) notes.push('Passer par tous ces points demande plus que le temps ou la distance voulus.');
  if (from && far[0] > 200) notes.push(`Le départ est à ${fr(far[0])} m du chemin le plus proche : l'itinéraire commence là.`);
  spots.forEach((_, n) => { if (n && !inZone && far[n] > 200) notes.push(`Le point ${n + (start ? 0 : 1)} est à ${fr(far[n])} m du chemin le plus proche.`); });
  if (!heights) notes.push('Le relief n\'a pas pu être lu : le dénivelé est absent et la durée approximative.');
  if (prefs?.up) await Promise.race([Promise.all(ok.map(l => loadFor(l.pts))), new Promise(r => setTimeout(r, 6000))]).catch(() => {});
  const score = l => (short ? l.stats.km / Math.min(...ok.map(x => x.stats.km)) : Math.abs(goal.ratio(l.stats) - 1)) + prefMiss(l) * 0.5 + marksScore(l) + l.overlap * 0.8 + l.crossed * 0.05 + l.out / l.stats.km + roadCost(l) + (avoidOld ? l.ridden * 0.5 : 0) + dpGap(l, goal);
  S.loopEngine = 'zone'; S.loopNote = notes.join(' ');
  presentLoops(distinct(ok.sort((a, b) => score(a) - score(b))), short ? { ...goal, hours: null, dir: null } : { ...goal, dir: null });
}

// Trace plusieurs boucles, dans des directions différentes ou en éventail autour de la direction choisie, et garde les trois plus proches de la demande.
async function genLoops() {
  const i = S.idea, type = i.type || mainType();
  if (S.loopBusy) return;
  const fail = msg => { progressEnd(); S.loopMsg = msg; S.loops = null; render(); };
  const goal0 = g => g.steep && g.hours && g.km < 2 && 'Ce dénivelé demande à lui seul presque tout le temps disponible. Diminuez-le, ou prévoyez plus de temps.';
  const outOfRange = g => goal0(g) || !(g.km >= 2 && g.km <= 150 && (i.mode !== 'dur' || g.hours > 0)) && (i.mode === 'dur' ? 'Indiquez un temps disponible qui corresponde à une sortie de 2 à 150 km.' : 'La distance doit être comprise entre 2 et 150 km.');
  if (i.start === 'around') {
    if (!S.pos) { locate(); return fail('Localisation en cours. Relancez la recherche dans quelques secondes.'); }
    const g = loopGoal(type, S.pos), bad = outOfRange(g);
    return bad ? fail(bad) : genAround(type, g, fail);
  }
  if (i.how === 'zone' && i.zone.length < ZONE_MIN) return fail('Dessinez d\'abord la zone sur la carte.');
  if (i.how === 'via' && i.vias.length < 2) return fail('Posez d\'abord vos points de passage sur la carte.');
  let start;
  if (i.start === 'auto') start = null;
  else if (i.start === 'pos') { if (!S.pos) { locate(); return fail('Localisation en cours. Relancez la recherche dans quelques secondes.'); } start = S.pos; }
  else if (i.start === 'pick') { if (!S.pick) return fail('Placez d\'abord le point de départ sur la carte.'); start = S.pick; }
  else if (i.start === 'map') { const c = map.getCenter(); start = [c.lat, c.lng]; }
  else { const t = S.tracks.find(x => x.id === i.start); if (!t) return fail('Choisissez un point de départ.'); start = [t.pts[0][0], t.pts[0][1]]; }
  const goal = loopGoal(type, start || (i.how === 'zone' ? i.zone : i.vias)[0]), bad = (i.how !== 'via' || i.extend) && outOfRange(goal);
  if (bad) return fail(bad);
  if (i.how !== 'loop') {
    try { return await genArea(type, start, goal, fail); } catch (e) { console.warn(e); return fail('Le calcul de l\'itinéraire a échoué. Réessayez, ou changez la zone ou les points.'); }
  }
  const mixNet = i.net === 'mix' ? knownNetwork(type) : null;
  if (i.net === 'known') {
    progress(0.3, 'Composition de boucles sur vos sentiers…', 0.9);
    await new Promise(r => setTimeout(r, 30));          // laisser le message s'afficher avant le calcul
    if (genKnownLoops(type, start, goal, fail) !== false) return;
    S.loopNote = `Aucune de vos sorties ${TYPES[type].label} ne passe près de ce point : boucles calculées sur de nouveaux sentiers.`;
  } else S.loopNote = '';
  // Première boucle orientée vers un segment apprécié s'il y en a un à portée, les deux autres dans d'autres directions.
  const targets = i.net === 'mix' ? segsOf(type).filter(s => mainMark(s) === 'like' && hav(start, s.pts[0]) / 1000 < goal.km / 3 && inDir(s, start, goal)) : [];
  const aim = targets.length && targets[Math.floor(Math.random() * targets.length)].pts[0];
  const ok = [];
  // Trois essais (en éventail si une direction est choisie), puis un ou deux de plus si le relief ou la ville a gâché des boucles.
  const aims = goal.dir == null ? await openAims(start, goal, 4, aim ? bearing(start, aim) : null) : [0, -30, 30, -15, 15].map(a => goal.dir + a);
  if (goal.steep && goal.dir == null) aims.push(aims[0] + 30);
  const tries = aims.length; let lastErr = null, engine = 'brouter';
  for (let n = 0; n < aims.length; n++) {
    if (n > 2 && ok.filter(l => offDir(l, goal.dir) <= DIR_MAX && townShare(l) <= TOWN_MAX && (!goal.steep || offGoal(l, goal) < 0.35)).length > 2) break;
    progress(n / aims.length, n > 2 ? 'Encore un essai pour une meilleure boucle…' : `Boucle ${n + 1} sur 3 : recherche de sentiers pour environ ${goal.hours ? fmtDur(goal.hours * 3600) : fr(goal.km) + ' km'}…`, (n + 1) / aims.length);
    try { ok.push(await makeLoop(type, start, goal, aims[n], n % 2 === 0, engine, mixNet)); }
    catch (e) {
      lastErr = e;
      // Direction barrée par un segment interdit : on en essaie une autre, deux fois au plus.
      if (e.banned && aims.length < tries + 2) aims.push(aims[n] + (goal.dir == null ? 45 : 20));
      // Serveur de sentiers injoignable : on bascule sur le calculateur de secours pour le reste de la recherche.
      if (!e.status && engine === 'brouter') { engine = 'valhalla'; n--; }
    }
  }
  S.loopEngine = engine;
  if (!ok.length) {
    const e = lastErr || {};
    return fail(e.banned ? BANNED_MSG : e.status === 429 ? 'Le service de calcul est très sollicité. Réessayez dans une minute.'
      : e.status ? 'Aucun chemin trouvé depuis ce point. Placez le départ sur une route ou un chemin, ou changez la distance.' + (e.detail ? ' (Réponse du service : ' + String(e.detail).trim().slice(0, 160) + ')' : '')
      : 'Le service de calcul est injoignable. Vérifiez votre connexion.');
  }
  // Les pistes DFCI départagent les boucles si la carte de l'IGN répond vite ; sinon, toutes les pistes se valent.
  if (goal.prefs?.up) await Promise.race([Promise.all(ok.map(l => loadFor(l.pts))), new Promise(r => setTimeout(r, 6000))]).catch(() => {});
  const score = l => Math.abs(goal.ratio(l.stats) - 1) + prefMiss(l) * 0.5 + marksScore(l) + dirScore(l, goal.dir) + townShare(l) + l.overlap * 0.8 + roadCost(l) + dpGap(l, goal);
  // Durée et dénivelé voulus ensemble : une boucle loin des deux n'est montrée que s'il n'y a pas mieux.
  if (goal.steep && ok.some(l => offGoal(l, goal) < 0.5)) ok.splice(0, ok.length, ...ok.filter(l => offGoal(l, goal) < 0.5));
  if (goal.steep && ok.every(l => l.stats.dplus != null && l.stats.dplus < goal.dp * 0.75)) S.loopNote = `${S.loopNote} Le relief autour de ce départ ne permet pas ${fr(goal.dp)} m de dénivelé sur cette ${goal.hours ? 'durée' : 'distance'} : essayez un départ plus près des collines.`.trim();
  presentLoops(distinct(towardDir(outside(ok.sort((a, b) => score(a) - score(b))), goal)).slice(0, 3), goal);
}

const newPlan = (type, name, pts, stats, more) => ({ id: uid(), name, type, typeSure: true, date: null, pts, stats, sector: 'À classer', startLabel: '', bikeId: defBike(type), status: 'afaire', diff: null, notes: '', createdAt: Date.now(), ...more });
async function addPlan(t, msg) {
  S.tracks.push(t); await saveTrack(t); toast(msg); S.tab = 'parcours'; S.pType = S.step = ''; openTrack(t.id);
  if (t.sector === 'À classer') locateSectors([t]);
}
const loopWord = l => l.how ? 'Itinéraire' : 'Boucle';
const loopName = l => `${loopWord(l)} ${TYPES[l.type].label} ${fr(l.stats.km)} km`;
async function saveLoop(n) {
  const l = S.loops[n]; S.loops = null;
  await addPlan(newPlan(l.type, loopName(l), l.pts, l.stats), `${loopWord(l)} mémorisé${l.how ? '' : 'e'} dans « Parcours ».`);
}

/* ---------- Chemin par des points, calculé sur l'appareil ---------- */

const paths = { ways: new Map(), tiles: new Set(), sig: '', g: null, ele: new Map(), down: 0, queue: Promise.resolve() };
/** Réseau des chemins autour de ces points, lu une fois par carreau ; null si le service des cartes ne répond pas (il est alors laissé tranquille une minute). */
const pathsAround = (type, pts) => paths.queue = paths.queue.catch(() => {}).then(async () => {
  const all = [...new Set(pts.slice(1).flatMap((p, n) => tilesFor(pts[n], p)))]; let todo = all.filter(k => !paths.tiles.has(k));
  if (todo.length) {
    if (Date.now() - paths.down < 60000) return null;
    // Mémoire du téléphone : après une soixantaine de carreaux, on repart de ceux qui servent.
    if (paths.tiles.size > 60) { paths.ways.clear(); paths.tiles.clear(); todo = all; }
    const got = await overpass(tilesQuery(todo), 15000); if (!got) { paths.down = Date.now(); return null; }
    for (const w of got) paths.ways.set(w.id, w); for (const k of todo) paths.tiles.add(k); paths.g = null;
  }
  const sig = type + segSig(type);
  if (!paths.g || paths.sig !== sig) { paths.g = buildPaths(paths.ways.values(), type, segsOf(type)); paths.sig = sig; }
  return paths.g;
});
const pathErr = msg => Object.assign(new Error('chemin'), { status: 400, say: msg });
/**
 * Chemin qui passe par ces points, dans l'ordre : { pts: [[lat, lon, altitude ou null, type de voie]], spots: points posés sur les chemins, keys }.
 * used : chemins à ne pas reprendre si possible ; leave : tracés à quitter pour un autre chemin.
 * Calculé sur l'appareil ; si les chemins ne peuvent pas être lus, le calculateur de sentiers prend le relais.
 */
async function pathBy(type, pts, used, leave) {
  const far = pts.findIndex((p, n) => n && hav(pts[n - 1], p) > LEG_MAX); if (far > 0) throw pathErr(`Ce point est à plus de ${LEG_MAX / 1000} km du précédent. Posez un point plus près.`);
  const g = await pathsAround(type, pts);
  if (leave && g) used = new Set(leave.flatMap(l => [...keysAlong(g, l)]));
  if (!g && leave) return null;
  if (!g) {
    const avoid = bansNear(type, pts); let route;
    try { route = await brRoute(type, pts, avoid); } catch (err) { if (err.status) throw err; route = await withHeights(await routeThrough(type, pts, avoid)); }
    return { pts: route, spots: [route[0].slice(0, 2), ...pts.slice(1, -1), route[route.length - 1].slice(0, 2)], keys: [] };
  }
  const out = [], spots = [], keys = [];
  for (let n = 1; n < pts.length; n++) {
    const r = pathBetween(g, spots[n - 1] || pts[0], pts[n], used, leave ? 8 : undefined);
    if (r === 'a' || r === 'b') throw pathErr(`Aucun chemin à moins de ${SNAP_MAX} m ${r === 'a' ? 'du départ' : 'de ce point'}. Zoomez et touchez un chemin.`);
    if (!r) throw pathErr(segsOf(type).some(isForbidden) ? 'Aucun chemin ne mène à ce point sans prendre un passage que vous avez interdit ou un chemin fermé.' : 'Aucun chemin ne mène à ce point.');
    if (n === 1) spots.push(r.from); spots.push(r.to); keys.push(...r.keys); out.push(...(out.length ? r.pts.slice(1) : r.pts));
  }
  const line = dense(out.length > 1 ? out : [out[0], out[0]]), h = await areaHeights(paths, line);
  return { pts: line.map((p, n) => [p[0], p[1], h ? h[n] : null, p[3]]), spots, keys };
}

/* ---------- Création point par point ---------- */

/* S.tracing = { type, pts, legs, closed, busy, msg, show, scroll, good } : pts[0] est le départ ; legs[n] = { pts, keys } va de pts[n] à pts[n + 1], ou null tant qu'il n'est pas calculé ;
   closed : le dernier bout revient au départ ; show : anciennes traces montrées ; good : dernier état entièrement calculé, repris si un point ne mène nulle part. */
function openTrace() {
  S.tracing = { type: ideaType(), pts: [], legs: [], closed: false, busy: false, msg: '', show: false, good: null };
  render(true); if (!S.pos && (isPhone() || map.getZoom() < 11)) traceLocate();
}
function traceLocate() {
  const k = S.tracing, failed = () => { if (S.tracing === k) { k.msg = 'Position introuvable. Déplacez la carte à la main.'; render(); } };
  if (!navigator.geolocation) return failed();
  navigator.geolocation.getCurrentPosition(g => { S.pos = [g.coords.latitude, g.coords.longitude]; showPos(); if (S.tracing === k && !k.pts.length) { map.setView(S.pos, 14); render(); } else if (S.tracing === k) map.panTo(S.pos); }, failed, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function closeTrace(force) { if (!force && S.tracing.legs.length && !confirm('Abandonner ce tracé ?')) return false; S.tracing = null; return true; }
const traceSave = k => { k.good = { pts: [...k.pts], legs: [...k.legs], closed: k.closed }; };
function traceTap(p) {
  const k = S.tracing; k.msg = '';
  if (k.closed) return toast('La boucle est fermée. Touchez « Enlever le dernier » pour continuer.');
  if (!k.pts.length) { k.pts.push(p); traceSave(k); render(); pathsAround(k.type, [p, p]); return; }      // les chemins voisins sont lus d'avance
  if (k.legs.length && hav(p, k.pts[0]) < farTap(p) * 0.65) return traceHome();
  if (k.pts.length > 99) return toast('99 points au plus.');
  k.pts.push(p); k.legs.push(null); return traceRun();
}
function traceHome() { const k = S.tracing; if (k.closed || !k.legs.length) return; k.msg = ''; k.pts.push(k.pts[0]); k.legs.push(null); k.closed = true; return traceRun(); }
function traceUndo() {
  const k = S.tracing; k.msg = ''; k.run = (k.run || 0) + 1; k.busy = false;
  k.pts.pop(); k.legs.pop(); k.closed = false; if (k.legs.includes(null)) return traceRun(); traceSave(k); render();
}
function traceMove(n, p) {
  const k = S.tracing; k.msg = ''; k.pts[n] = p; if (n === 0 && k.closed) k.pts[k.pts.length - 1] = p;
  for (const l of [n - 1, n, n === 0 && k.closed ? k.legs.length - 1 : -1]) if (l >= 0 && l < k.legs.length) k.legs[l] = null;
  if (k.legs.length) return traceRun(); traceSave(k); render();
}
// Calcule les bouts manquants l'un après l'autre : on peut continuer à poser des points pendant ce temps.
async function traceRun() {
  const k = S.tracing; if (k.busy) return render();
  const run = k.run = (k.run || 0) + 1, gone = () => S.tracing !== k || k.run !== run; k.busy = true; render();
  for (let n; (n = k.legs.indexOf(null)) >= 0;) {
    const a = k.pts[n], b = k.pts[n + 1], home = k.closed && n === k.legs.length - 1; let leg = null, msg = '';
    try {
      leg = await pathBy(k.type, [a, b], home ? new Set(k.legs.slice(0, n).flatMap(l => l?.keys || [])) : undefined); if (gone()) return;
      const bad = [...measure(leg.pts, segsOf(k.type)).bad.keys()]; if (bad.length) { leg = null; msg = `Ce chemin passe par ${banNames(bad)}, que vous avez interdit. Touchez un autre endroit.`; }
    } catch (err) { if (gone()) return; msg = err.say || (err.status === 429 ? 'Le service de calcul est très sollicité. Réessayez dans une minute.' : err.status ? 'Aucun chemin trouvé par ce point. Essayez plus près d\'un sentier ou d\'une route.' : 'Le service de calcul est injoignable. Vérifiez votre connexion.'); }
    if (k.pts[n] !== a || k.pts[n + 1] !== b) continue;      // le point a bougé pendant le calcul
    if (!leg) { Object.assign(k, { pts: [...k.good.pts], legs: [...k.good.legs], closed: k.good.closed, msg }); break; }
    // Le point se pose sur le chemin trouvé ; le bout suivant part de là. Le départ et le retour restent le même point.
    const [from, to] = [leg.spots[0], leg.spots[leg.spots.length - 1]];
    if (!n) k.pts[0] = from; if (!home) k.pts[n + 1] = to; else k.pts[n + 1] = k.pts[0];
    k.legs[n] = { pts: leg.pts, keys: leg.keys }; if (!k.legs.includes(null)) traceSave(k); render();
  }
  k.busy = false; render();
}
const traceLine = k => k.legs.filter(Boolean).flatMap((l, n) => n ? l.pts.slice(1) : l.pts);
function traceStats(k) {
  const pts = traceLine(k); if (pts.length < 2) return null;
  const high = pts.every(p => p[2] != null);      // un bout sans relief fausserait le total
  return analyse(pts.map(p => ({ lat: p[0], lon: p[1], ele: high ? p[2] : null, t: null })));
}
function saveTrace() {
  const k = S.tracing, { pts, stats } = traceStats(k), loop = k.closed || stats.loop; S.tracing = null; S.step = '';
  return addPlan(newPlan(k.type, `${loop ? 'Boucle' : 'Itinéraire'} ${TYPES[k.type].label} ${fr(stats.km)} km`, pts, stats), 'Parcours mémorisé dans « Parcours ».');
}
const numsHtml = (km, dp, d, plus = '') => `<div class="bignums"><div><b>${plus}${fr(km, 1)}</b><span>km</span></div><div><b>${dp == null ? '—' : plus + fr(dp)}</b><span>m de montée</span></div><div><b>${plus}${d}</b><span>de sortie</span></div></div>`;
function viewTrace() {
  const k = S.tracing, n = k.legs.length, t = traceStats(k), sec = t ? estimate(k.type, t.stats.km, t.stats.dplus, factor(k.type)) : 0, want = S.idea.mode === 'dur' ? +S.idea.dur * 3600 : 0, left = want - sec, last = k.legs[n - 1];
  const bit = last && n > 1 && !k.closed ? `Ce bout : ${fr(pathKm(last.pts), 1)} km${last.pts[0][2] == null ? '' : ` et ${fr(climb(last.pts))} m de montée`}. ` : '';
  const say = k.busy ? '<b>Calcul du chemin…</b>' : !k.pts.length ? '<b>Touchez la carte à votre point de départ.</b>' : !n ? '<b>Touchez la carte là où vous voulez aller.</b>' : k.closed ? '<b>Boucle fermée.</b> Faites glisser un point pour changer le tracé.' : `<b>Point ${n} posé.</b> ${bit}Touchez la suite${n > 1 ? ', ou le départ pour fermer la boucle' : ''}.`;
  return `<button class="back" data-act="tracecancel">‹ Annuler</button>
  <h1>Je place mes points</h1>
  <p class="seg-step" role="status">${say}</p>
  ${k.msg ? `<p class="small edit-msg">${esc(k.msg)}</p>` : ''}
  ${k.pts.length ? numsHtml(t?.stats.km || 0, t ? t.stats.dplus : 0, fmtDur(sec)) : `<div class="grid2"><div class="field"><label for="tr-type">Pratique</label>${sel('data-i="type"', k.type, typeOpts(k.type), 'tr-type')}</div>
    ${S.idea.mode === 'dur' ? `<div class="field"><label for="tr-dur">Nombre d'heures</label><input type="number" id="tr-dur" data-i="dur" min="0.5" max="12" step="0.25" value="${S.idea.dur}"></div>` : ''}</div>`}
  ${n && t && want ? `<p class="small muted">${left >= 60 ? (k.closed ? `${fmtDur(left)} de moins que vos ${fmtDur(want)}.` : `Il vous reste ${fmtDur(left)} sur ${fmtDur(want)}.`) : left <= -60 ? `${fmtDur(-left)} de plus que vos ${fmtDur(want)}.` : 'Pile dans votre temps.'}${t.stats.dplus == null ? ' Le relief n\'a pas pu être lu : durée approximative.' : ''}</p>` : ''}
  ${k.pts.length ? `<div class="row two"><button class="btn" data-act="traceundo">Enlever le dernier</button>${n && !k.closed ? '<button class="btn" data-act="tracehome">Revenir au départ</button>' : '<button class="btn" data-act="traceclear">Recommencer</button>'}</div>
  <button class="btn primary block" data-act="tracesave"${n && !k.busy ? '' : ' disabled'}>Enregistrer le parcours</button>` : ''}`;
}
// Point numéroté que l'on peut faire glisser.
function pointMark(p, label, moved, dark) {
  const m = L.marker([p[0], p[1]], { draggable: !!moved, interactive: !!moved, keyboard: false, zIndexOffset: 500, icon: L.divIcon({ className: 'viapt' + (dark ? ' end' : ''), iconSize: dark ? null : [30, 30], html: label }) });
  if (moved) m.on('dragend', () => moved([m.getLatLng().lat, m.getLatLng().lng]));
  trackLayer.addLayer(m);
}
function drawTracing(fit) {
  const k = S.tracing, pts = traceLine(k), line = (l, o) => trackLayer.addLayer(L.polyline(l.map(p => [p[0], p[1]]), { interactive: false, ...o }));
  const b = $('#bare'); b.hidden = false; b.textContent = k.show ? 'Masquer mes traces' : 'Afficher mes traces';
  if (k.show) for (const t of S.tracks) if (t.type === k.type) line(t.pts, { color: TYPES[t.type].color, weight: 3, opacity: 0.6 });
  // Les segments interdits et favoris restent visibles : ils aident à choisir.
  const segs = segsOf(k.type).filter(s => mainMark(s)); for (const s of segs) drawSeg(s.pts, mainMark(s));
  if (pts.length > 1) { line(pts, { color: C.white, weight: 11 }); line(pts, { color: C.plan, weight: 6 }); arrowPts = pts; arrowDots = k.pts; drawArrows(); }
  drawSigns(segs);
  k.pts.forEach((p, n) => { if (!(k.closed && n === k.pts.length - 1)) pointMark(p, n ? String(n) : 'Départ', q => traceMove(n, q), !n); });
  if (fit && !k.pts.length) homeView();
}
// Une carte déjà cadrée sur un secteur reste où elle est ; sur téléphone elle était cachée, son cadrage ne veut rien dire.
function homeView() {
  if (map.getZoom() >= 11 && !isPhone()) return;
  const last = S.tracks.reduce((a, t) => !a || (t.date || '') > (a.date || '') ? t : a, null), c = S.pos || last?.pts[0];
  if (c) map.fitBounds(L.latLng(c[0], c[1]).toBounds(PICK_KM * 2000));
}

/* ---------- Modification d'un parcours ---------- */

/* S.edit = { from, name, type, pts, stats, a, b, via, cand, tried, undo, busy, msg, run }
   from : { id } d'un tracé enregistré ou { loop } d'une boucle proposée ; a et b : portion à changer (km) ; via : points par où passer ;
   cand : nouveau chemin proposé, pas encore gardé ; tried : chemins déjà proposés, pour en chercher un autre ; undo : états précédents ;
   run : numéro du calcul en cours, pour ignorer la réponse d'un calcul abandonné ;
   rate : on donne un avis sur le passage choisi ; alts : autres passages du tracé au même endroit (km) ;
   start : premier bout touché ; turned : « Fin » touché avant « Début » dans le sens du tracé ; seq : ce qui a été touché, 'a', 'b' ou 'v', pour enlever le dernier ;
   draft : chemin par les points déjà posés, avant « Fin » ;
   said : avis donné, { id du segment, was : le segment avant cet avis ou null } ; ban : segment que le tracé doit quitter. */
function openEdit(from, t, name) {
  S.edit = { from, name, type: t.type, pts: t.pts, stats: t.stats, undo: [], run: 0, ...noPart() };
  renderAt(t.pts);
}
// La personne a zoomé sur une partie du tracé : on garde sa vue. La carte n'est recadrée que si le tracé y est entier, ou n'y est pas du tout.
const inView = pts => pts.every(p => map.getBounds().contains([p[0], p[1]]));
const canFit = pts => { const b = map.getBounds(); return inView(pts) || !pts.some((p, i) => i && b.intersects(L.latLngBounds([pts[i - 1][0], pts[i - 1][1]], [p[0], p[1]]))); };
function renderAt(pts) { render(canFit(pts)); $('#panel').scrollTop = 0; }
function renderPart() { const e = S.edit; render(canFit(e.pts) || !inView(slice(e.pts, cumKm(e.pts), e.a, e.b))); $('#panel').scrollTop = 0; }
const noPart = () => ({ a: null, b: null, via: [], cand: null, tried: [], busy: false, msg: '', rate: false, alts: [], said: null, ban: null, start: null, turned: false, seq: [], draft: null });
const resetPart = e => { dropBlank(e); e.run++; Object.assign(e, noPart()); };
const editOwn = e => !!e.from.id && !e.from.copy && plans().some(t => t.id === e.from.id);      // un parcours mémorisé se modifie sur place, le reste donne un nouveau parcours

function closeEdit(force) {
  const e = S.edit;
  if (!force && e.undo.length && !confirm('Quitter sans enregistrer vos modifications ?')) return false;
  dropBlank(e); e.run++; S.edit = null; return true;
}

const farTap = p => 40075016 * Math.cos(p[0] * Math.PI / 180) / 2 ** (map.getZoom() + 8) * 40;      // 40 pixels à l'écran, en mètres
function editTap(p) {
  const e = S.edit, c = cumKm(e.pts);
  if (e.busy) return toast('Calcul en cours, un instant…');
  if (e.rate) return rateTap(p);
  const add = () => { if (e.via.length >= VIA_MAX) return toast(`${VIA_MAX} points au plus.`); e.turned ? e.via.unshift(p) : e.via.push(p); e.seq.push('v'); e.tried = []; e.msg = ''; return e.b != null ? findWay(true) : draftWay(true); };
  if (e.b != null) return add();
  const k = kmNear(e.pts, c, p, e.a ?? 0);
  if (e.a == null) { if (k.d > farTap(p)) return toast('Touchez plus près du tracé.'); e.a = e.start = k.km; e.seq = ['a']; e.msg = ''; return render(); }
  // Retoucher le tracé termine le changement ; toucher ailleurs ajoute un point.
  if (k.d > farTap(p) * 0.5) return add();
  if (Math.abs(k.km - e.a) < 0.05) return toast('Choisissez un point plus éloigné du début.');
  const turned = k.km < e.a, all = c[c.length - 1];
  if (turned && e.stats.loop && e.a - k.km > all / 2) return toast('La partie à changer contient le départ du tracé. Touchez « Fin » avant le départ, puis changez l\'autre côté ensuite.');
  e.run++; e.seq.push('b'); e.turned = turned; e.draft = null; if (turned) e.via.reverse();
  [e.a, e.b] = [Math.min(e.a, k.km), Math.max(e.a, k.km)];
  renderPart(); return findWay();
}
const dropVia = e => e.turned ? e.via.shift() : e.via.pop();      // le dernier point posé
// Avant « Fin » : chemin du début jusqu'au dernier point posé, pour en donner déjà les chiffres.
async function draftWay(added) {
  const e = S.edit, run = ++e.run, from = pointAt(e.pts, cumKm(e.pts), e.a).slice(0, 2);
  e.busy = true; render();
  const say = msg => { e.msg = msg; if (added) { dropVia(e); e.seq.pop(); } };
  try {
    const r = await pathBy(e.type, [from, ...e.via]), bad = [...measure(r.pts, segsOf(e.type)).bad.keys()]; if (e.run !== run) return;
    if (bad.length) say(`Par ce point, le chemin passe par ${banNames(bad)}, que vous avez interdit. Touchez un autre endroit.`);
    else { e.draft = r.pts; r.spots.slice(1).forEach((p, n) => { e.via[n] = p; }); }
  } catch (err) { if (e.run !== run) return; say(err.say || (err.status ? 'Aucun chemin trouvé par ce point. Essayez plus près d\'un sentier ou d\'une route.' : 'Le service de calcul est injoignable. Vérifiez votre connexion.')); }
  e.busy = false; render();
}
function editBack() {
  const e = S.edit, last = e.seq.pop(); e.run++; Object.assign(e, { busy: false, cand: null, tried: [], msg: '' });
  const again = () => e.b != null ? findWay() : e.via.length ? draftWay() : (e.draft = null, render());
  if (last === 'v') { dropVia(e); return again(); }
  if (last === 'b') { if (e.turned) e.via.reverse(); Object.assign(e, { a: e.start, b: null, turned: false, ban: null }); return again(); }
  resetPart(e); render();
}

// Calcule un chemin entre les deux bouts de la portion. Sans point de passage, l'ancien chemin est contourné, comme les propositions déjà vues.
// Après un avis (e.ban), seul le sentier refusé est contourné ; si le détour est mauvais, la portion refaite s'élargit (WIDER, en km).
const WIDER = [0.06, 0.6, 1.5, 4];       // le dernier, seulement si rien d'autre ne convient
async function findWay(newVia) {
  const e = S.edit, run = ++e.run, c = cumKm(e.pts), end = c[c.length - 1], ban = e.ban && S.segs.find(s => s.id === e.ban && isForbidden(s));
  let ends, way, a, b;
  const span = (x, y) => { a = x; b = y; ends = [a, b].map(k => pointAt(e.pts, c, k).slice(0, 2)); way = [ends[0], ...e.via, ends[1]]; };
  span(e.a, e.b);
  const asSeg = pts => { const pc = cumKm(pts), km = pc[pc.length - 1], cut = Math.min(0.1, km / 4), mid = slice(pts, pc, cut, km - cut); return { pts: mid, km: km - 2 * cut }; };
  const marked = [...new Set([...bansNear(e.type, way), ...(ban ? [ban] : [])])];
  const block = [...(e.via.length || ban ? [] : [slice(e.pts, c, e.a, e.b)]), ...e.tried].map(asSeg);
  const px = 40075016 * Math.cos(ends[0][0] * Math.PI / 180) / 2 ** (map.getZoom() + 8);      // mètres par pixel à l'écran
  e.busy = true; e.msg = ''; render();
  const failed = err => !err.status ? 'Le service de calcul est injoignable. Vérifiez votre connexion.'
    : err.status === 429 ? 'Le service de calcul est très sollicité. Réessayez dans une minute.'
    : e.via.length ? 'Aucun chemin trouvé par ce point. Essayez plus près d\'un sentier ou d\'une route.' : 'Aucun autre chemin trouvé. Touchez la carte à l\'endroit où vous voulez passer.';
  try {
    const ask = async (avoid, hard = []) => {
      let route, exact = null;
      // Les deux bouts se touchent : il suffit de ne pas faire le détour.
      if (!e.via.length && hav(...ends) < 40) route = [pointAt(e.pts, c, a), pointAt(e.pts, c, b)];
      // Calcul sur l'appareil d'abord ; le calculateur de sentiers sert de secours, et pour quitter un sentier qu'on vient d'interdire.
      else if (!ban && !hard.length && !e.via.length && (exact = await pathBy(e.type, way, null, [slice(e.pts, c, a, b), ...e.tried]).catch(() => null)) && ![...e.tried, slice(e.pts, c, a, b)].some(old => samePath({ old, part: exact.pts }))) { route = exact.pts; }
      else if (e.via.length && !e.tried.length && !hard.length && (exact = await pathBy(e.type, way).catch(err => { if (err.status) return null; throw err; }))) { route = exact.pts; }
      else try { exact = null; route = await brRoute(e.type, way, avoid, [], block, null, hard); }
      catch (err) { if (err.status) throw err; route = await withHeights(await routeThrough(e.type, way, [...block, ...avoid, ...hard])); }
      // Un toucher un peu à côté du chemin crée une courte antenne : retirée, sauf si elle dépasse l'imprécision du doigt.
      if (route.length > 2 && !exact) route = trimSpurs(route, part => cumKm(part).pop() * 1000 > 60 * px);
      const cand = splice(e, a, b, route);
      return { route, cand, bans: newBans(e, cand), spots: exact?.spots.slice(1, -1) };
    };
    // Un chemin interdit n'est jamais proposé : on recalcule en barrant les segments interdits qu'il prend ; sinon, rien n'est proposé.
    const far = r => Math.max(...e.via.map(p => Math.min(...r.map(q => hav(p, q)))), 0);
    const search = async () => {
      const hits = new Set(); let got = await ask(marked);
      for (let n = 0; n < 2 && got.bans.length && e.run === run; n++) {
        const before = hits.size; for (const s of got.bans) hits.add(s);
        if (hits.size === before) break;
        try { got = await ask(marked.filter(s => !hits.has(s)), [...hits]); }
        catch (err) { if (!err.status || err.status === 429) throw err; break; }      // aucun passage sans lui : on garde le constat
      }
      // Point posé sur un sentier interdit : une fois celui-ci barré, le chemin ne peut plus y passer.
      if (!got.bans.length && hits.size && far(got.route) > 60) got.bans = [...hits];
      return got;
    };
    let got;
    if (ban && !e.via.length && !e.tried.length) {
      let lastErr = null;
      for (const w of WIDER) {
        if (w === WIDER[3] && got && !got.bans.length) break;
        span(Math.max(0, e.a - w), Math.min(end, e.b + w));
        try {
          const g = await search(); if (e.run !== run) return;
          // Kilomètres ajoutés, et surtout kilomètres repris sur le reste du tracé.
          const again = retraced(e, g.cand), more = g.cand.stats.km - e.stats.km;
          Object.assign(g, { a, b, cost: (g.bans.length ? 1000 : 0) + Math.max(0, more) + again * 3 });
          if (!got || g.cost < got.cost - 0.3) got = g;
          if (!g.bans.length && again < 0.3 && more < 2) break;
        } catch (err) { if (!err.status || err.status === 429) { if (got && !got.bans.length) break; throw err; } lastErr = err; }
      }
      if (!got) throw lastErr;
      if (e.run === run && !got.bans.length) { e.a = got.a; e.b = got.b; }
    } else got = await search();
    if (e.run !== run) return;
    if (got.bans.length) {
      e.busy = false; if (newVia) { dropVia(e); e.seq.pop(); } else e.cand = null;
      e.msg = ban && !newVia && got.bans.includes(ban) ? 'Aucun autre passage trouvé pour éviter ce sentier : le tracé n\'a pas changé. Touchez la carte là où vous voulez passer.'
        : newVia ? `Par ce point, le chemin passe par ${banNames(got.bans)}, que vous avez interdit. Touchez un autre endroit.`
        : `Le seul autre chemin trouvé passe par ${banNames(got.bans)}, que vous avez interdit : il n'est pas proposé. Touchez la carte là où vous voulez passer.`;
      return render();
    }
    if (got.spots) e.via = got.spots;      // chaque point se pose sur son chemin
    const { route, cand } = got, gap = far(route);
    if (e.tried.some(old => samePath({ old, part: cand.part }))) { e.busy = false; e.msg = 'Pas d\'autre proposition ici. Touchez la carte pour choisir par où passer.'; return render(); }
    e.cand = cand;
    if (gap > 200) e.msg = 'Un de vos points n\'est pas sur un chemin qui passe : le tracé s\'en approche seulement. Zoomez pour viser plus juste.';
    else if (!e.via.length && !ban && samePath(cand)) { e.cand = null; e.msg = 'Aucun autre chemin trouvé ici. Touchez la carte à l\'endroit où vous voulez passer.'; }
  } catch (err) {
    if (e.run !== run) return;
    const last = newVia && (e.seq.pop(), dropVia(e)), on = last && err.status && err.status !== 429 ? marked.filter(s => kmNear(s.pts, cumKm(s.pts), last).d < 40) : [];
    e.msg = on.length ? `Ce point est sur ${banNames(on)}, que vous avez interdit. Touchez un autre endroit.` : failed(err);
  }
  e.busy = false; render();
}
// Kilomètres du nouveau chemin qui suivent une partie gardée du tracé.
function retraced(e, cand) {
  const c = cumKm(e.pts), rest = [[0, cand.a], [cand.b, c[c.length - 1]]].filter(([a, b]) => b - a > 0.02).map(([a, b]) => slice(e.pts, c, a, b)).map(p => [p, cumKm(p)]);
  return resample(cand.part, 40).reduce((n, r) => n + (rest.some(([p, pc]) => kmNear(p, pc, r).d < 12) ? r[4] / 1000 : 0), 0);
}

/* ---------- Avis sur un passage pendant la création ---------- */

// Un toucher choisit toute la montée ou toute la descente autour du point ; les suivants déplacent le bout le plus proche.
function rateTap(p) {
  const e = S.edit, c = cumKm(e.pts), at = passes(e.pts, c, p);
  if (e.said) return;
  if (Math.min(...at.map(x => x.d)) > farTap(p)) return toast('Touchez plus près du tracé.');
  if (e.b == null) { e.alts = at.map(x => x.km); ratePick(0); return renderPart(); }
  const [, k, km] = at.flatMap(x => ['a', 'b'].map(k => [Math.abs(x.km - e[k]), k, x.km])).sort((x, y) => x[0] - y[0])[0], next = { a: e.a, b: e.b, [k]: km };
  if (next.b - next.a < 0.06) return toast('Ce passage serait trop court.');
  Object.assign(e, next); render();
}
function ratePick(n) {
  const e = S.edit, c = cumKm(e.pts), km = e.alts[n], flat = e.stats.dplus == null;
  e.alt = n; Object.assign(e, flat ? { a: Math.max(0, km - 0.25), b: Math.min(c[c.length - 1], km + 0.25) } : spanAt(e.pts, km));
}
const ratePts = e => slice(e.pts, cumKm(e.pts), e.a, e.b);
// Ce que fait le tracé sur ce passage : 'up', 'down', ou '' s'il est presque plat.
const rateDir = pts => ({ 'En montant': 'up', 'En descendant': 'down' })[waysOf(pts).find(w => !w.back).label] || '';
const RATE_BAN = { up: 'Impraticable en montée', down: 'Impraticable en descente', '': 'Impraticable dans ce sens' };

/** Segment déjà marqué au même endroit (à un cinquième près) : on le complète au lieu d'en créer un second. */
function sameSeg(type, pts) {
  const km = pathKm(pts), covers = (a, b) => { const bc = cumKm(b), l = resample(a, 30); return l.filter(r => kmNear(b, bc, r).d < 20).length / l.length > 0.8; };
  return segsOf(type).find(s => Math.abs(s.km - km) < 0.25 * Math.max(s.km, km) && covers(pts, s.pts) && covers(s.pts, pts));
}
// what : 'ban' (dans le sens du tracé), 'both', 'like' ou 'more' (autres avis, à préciser ensuite).
async function rate(what) {
  const e = S.edit, pts = ratePts(e), now = Date.now(), old = sameSeg(e.type, pts), c = cumKm(e.pts);
  if (e.busy) return;
  const turned = old && hav(old.pts[0], pts[0]) > hav(old.pts[old.pts.length - 1], pts[0]), here = turned ? 'back' : 'fwd', there = turned ? 'fwd' : 'back';
  const dir = old ? { fwd: markOf(old, false), back: markOf(old, true) } : { fwd: '', back: '' };
  if (what === 'ban' || what === 'both') dir[here] = 'avoid';
  if (what === 'both') dir[there] = 'avoid';
  if (what === 'like') dir[here] = 'like';
  const why = what === 'ban' ? 'impraticable' : old ? whyOf(old) : '';
  e.said = { id: old?.id || uid(), was: old ? { ...old } : null };
  if (old) Object.assign(old, dir, { mark: mainMark(dir), updatedAt: now }, isForbidden(dir) ? { why } : {});
  else S.segs.push({ id: e.said.id, name: `${e.name || `${loopWord(e)} du ${new Date(now).toLocaleDateString('fr-FR')}`}, km ${fr(e.a, 1)} à ${fr(e.b, 1)}`, ...dir, mark: mainMark(dir), ...(isForbidden(dir) ? { why } : {}),
    level: null, tags: [], way: '', type: e.type, trackId: editOwn(e) ? e.from.id : null, pts, km: +pathKm(pts).toFixed(2), dplus: climb(pts), createdAt: now, updatedAt: now });
  if (what === 'more') { e.said.open = true; return render(); }
  await saveSegs();
  const seg = S.segs.find(s => s.id === e.said.id);
  if (dir[here] === 'avoid') { e.ban = seg.id; e.rate = false; e.tried = []; await findWay(); if (S.edit === e && e.cand) render(true); }
  else render(true);
  if (!seg.d && !old) guessWay(seg);
}
async function unrate() {
  const e = S.edit, { id, was } = e.said, k = S.segs.findIndex(s => s.id === id);
  S.segs[k] = was ? { ...was, updatedAt: Date.now() } : { id, d: 1, updatedAt: Date.now() };
  e.said = null; resetPart(e); await saveSegs(); toast('Avis annulé.'); render();
}
// « Autre avis » refermé sans rien choisir : le segment n'a pas lieu d'être.
function dropBlank(e) {
  const k = e.said && !e.said.was ? S.segs.findIndex(s => s.id === e.said.id) : -1, s = S.segs[k]; e.said = null;
  if (!s || s.d || mainMark(s) || s.level != null || s.tags?.length || (s.way && !s.wayAuto)) return;
  S.segs[k] = { id: s.id, d: 1, updatedAt: Date.now() }; saveSegs();
}

function rateHtml(e) {
  const s = e.said && S.segs.find(x => x.id === e.said.id && !x.d), off = e.busy ? ' disabled' : '';
  if (s) {
    const attr = `data-id="${s.id}"`, says = waysOf(s.pts).filter(w => markOf(s, w.back)).map(w => `${w.label.toLowerCase().replace('de la sortie', 'du tracé')} : ${MARKS[markOf(s, w.back)].label.toLowerCase()}`).join(', ');
    return `<div class="box"><p><b>${says ? 'Avis enregistré' : 'Votre avis'}</b>${says ? `, ${says}. Il vaut aussi pour vos prochains tracés.` : ' sur ce passage'}</p>
      <details class="rate-more"${e.said.open ? ' open' : ''}><summary>Préciser cet avis</summary>${waysHtml(s.pts, attr, w => markOf(s, w.back), whyOf(s)).replaceAll('Dans le sens de la sortie', 'Dans le sens du tracé')}${qualHtml(s, attr)}</details>
      <div class="row"><button class="btn" data-act="rateundo"${off}>Annuler cet avis</button></div></div>`;
  }
  if (!e.rate || e.b == null) return '';
  const pts = ratePts(e), dir = rateDir(pts), up = climb(pts), down = climb([...pts].reverse());
  return `<p class="small">Ici, le tracé ${dir === 'up' ? `<b>monte de ${fr(up)} m</b>` : dir === 'down' ? `<b>descend de ${fr(down)} m</b>` : 'est <b>presque plat</b>'} sur ${fr(pathKm(pts), 1)} km. Touchez le tracé pour déplacer le bout le plus proche.</p>
    <div class="rate"><button class="btn primary" data-act="rate" data-v="ban"${off}>${RATE_BAN[dir]}</button><button class="btn" data-act="rate" data-v="both"${off}>Interdire dans les deux sens</button><button class="btn" data-act="rate" data-v="like"${off}>★ Favori</button><button class="btn" data-act="rate" data-v="more"${off}>Autre avis</button></div>
    ${e.alts.length > 1 ? '<p><button class="link" data-act="ratealt">Le tracé passe plusieurs fois ici : voir l\'autre passage</button></p>' : ''}`;
}

// Segments interdits que le nouveau chemin emprunte, sans compter ceux déjà pris par le reste du tracé.
function newBans(e, cand) {
  const segs = segsOf(e.type), c = cumKm(e.pts), rest = [[0, cand.a], [cand.b, c[c.length - 1]]].filter(([a, b]) => b - a > 0.02).map(([a, b]) => measure(slice(e.pts, c, a, b), segs).bad);
  return [...measure(cand.pts, segs).bad].filter(([s, km]) => km - rest.reduce((n, m) => n + (m.get(s) || 0), 0) > 0.05).map(([s]) => s);
}
// Passages interdits du tracé lui-même ; un aller-retour sur le même segment compte pour un seul.
function ownBans(e) {
  const out = [];
  for (const r of measure(e.pts, segsOf(e.type)).bans.sort((a, b) => a.a - b.a)) {
    const last = out[out.length - 1];
    if (last && r.a - last.b < 0.3) { last.b = Math.max(last.b, r.b); last.segs.add(r.s); } else out.push({ a: r.a, b: r.b, segs: new Set([r.s]) });
  }
  return out;
}
// Le chemin proposé suit-il presque partout l'ancien ?
function samePath(cand) {
  const oc = cumKm(cand.old), c = cumKm(cand.part), n = 20; let far = 0;
  if (c[c.length - 1] < oc[oc.length - 1] * 0.7) return false;      // un détour en moins
  for (let k = 0; k <= n; k++) if (kmNear(cand.old, oc, pointAt(cand.part, c, c[c.length - 1] * k / n)).d > 25) far++;
  return far <= 1;
}

async function saveEdit(asNew) {
  const e = S.edit, own = !asNew && editOwn(e) && S.tracks.find(t => t.id === e.from.id), src = e.from.id && S.tracks.find(t => t.id === e.from.id);
  if (own) {
    closeEdit(true); Object.assign(own, { pts: e.pts, stats: e.stats }); marksCache.delete(own); refs = null;
    await saveTrack(own); toast('Parcours modifié.'); return openTrack(own.id);
  }
  closeEdit(true);
  if (e.from.loop) { S.loops = null; return addPlan(newPlan(e.type, loopName(e), e.pts, e.stats), 'Boucle modifiée et mémorisée dans « Parcours ».'); }
  // Le départ ne change pas : le secteur déjà connu est repris.
  addPlan(newPlan(e.type, `${e.name} (modifié)`, e.pts, e.stats, src ? { sector: src.sector, startLabel: src.startLabel } : {}), 'Nouveau parcours mémorisé dans « Parcours ».');
}

function drawEdit(fit) {
  const e = S.edit, c = cumKm(e.pts), ll = pts => pts.map(p => [p[0], p[1]]), add = l => trackLayer.addLayer(l), color = TYPES[e.type].color;
  const line = (pts, o) => add(L.polyline(ll(pts), { interactive: false, ...o }));
  const dot = (p, label, fill, r = 8) => add(L.circleMarker([p[0], p[1]], { radius: r, color: C.white, weight: 3, fillColor: fill, fillOpacity: 1, interactive: false }).bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -8], className: 'endtip' }));
  drawDfci(e.cand || e);
  line(e.pts, { color, weight: 5, opacity: 0.9 });
  const part = e.b != null && slice(e.pts, c, e.a, e.b);
  if (part && !e.cand) { line(part, { color: C.white, weight: 12 }); line(part, { color: C.star, weight: 7 }); }
  if (e.cand) {
    line(e.cand.old, { color: C.white, weight: 7 }); line(e.cand.old, { color: C.old, weight: 4, dashArray: '4 8' });
    line(e.cand.part, { color: C.white, weight: 11 }); line(e.cand.part, { color: C.plan, weight: 6 });
  }
  // Le sens du tracé tel qu'il serait gardé : il suit le nouveau chemin, et la partie choisie a toujours sa flèche, même courte.
  arrowPts = (e.cand || e).pts; arrowDots = [...(e.a == null ? [e.pts[0]] : [pointAt(e.pts, c, e.a)]), ...(e.b != null ? [pointAt(e.pts, c, e.b)] : []), ...e.via];
  if (part) { const all = pathKm(arrowPts), from = e.cand ? e.cand.a : e.a, len = pathKm(e.cand ? e.cand.part : part); arrowFocus = (from + len / 2) / all; }
  drawArrows();
  drawSigns(segsOf(e.type));
  if (e.a == null) dot(e.pts[0], 'Départ', color, 7);
  else pointMark(pointAt(e.pts, c, e.a), e.turned ? 'Fin' : 'Début', null, true);
  if (e.b != null) pointMark(pointAt(e.pts, c, e.b), e.turned ? 'Début' : 'Fin', null, true);
  e.via.forEach((p, i) => pointMark(p, String(e.turned ? e.via.length - i : i + 1), q => { if (e.busy) return render(); e.via[i] = q; e.tried = []; return e.b != null ? findWay() : draftWay(); }));
  if (e.draft && e.b == null) { line(e.draft, { color: C.white, weight: 11 }); line(e.draft, { color: C.plan, weight: 6 }); }
  if (fit) map.fitBounds(L.latLngBounds(ll(part ? [...part, ...(e.cand?.part || [])] : e.pts)), { padding: part ? [60, 60] : [30, 30], maxZoom: 16 });
}

const bansBox = e => e.a != null ? '' : ownBans(e).map((r, n) => `<div class="box"><p>Ce tracé passe par ${banNames([...r.segs].map(s => ({ name: esc(s.name) })))}, que vous avez interdit (km ${fr(r.a, 1)} à ${fr(r.b, 1)}).</p>
    <button class="btn" data-act="editban" data-n="${n}">Chercher à le contourner</button></div>`).join('');

function viewEdit() {
  const e = S.edit, c = cumKm(e.pts), max = c[c.length - 1].toFixed(2), k = e.cand, now = k ? k.stats : e.stats, len = pts => { const pc = cumKm(pts); return pc[pc.length - 1]; };
  const bit = pts => `${fr(len(pts), 1)} km${e.stats.dplus == null ? '' : `, ${fr(climb(pts))} m D+`}`;
  const step = e.busy ? 'Calcul du chemin…'
    : e.rate && e.said ? 'Votre avis est pris en compte.'
    : e.rate ? (e.b != null ? '<b>Quel est votre avis sur la partie en jaune&nbsp;?</b>' : 'Touchez sur le tracé <b>le sentier que vous connaissez</b>.')
    : k ? `<b>${e.via.length ? 'Le tracé passe par vos points.' : 'En violet, le nouveau chemin.'}</b> En pointillés, l'ancien. ${e.via.length ? 'Faites glisser un point, ou touchez la carte pour en ajouter.' : 'Touchez la carte pour passer ailleurs.'}`
    : e.b != null ? '<b>Touchez la carte là où vous voulez passer</b>, ou laissez l\'application chercher un autre chemin.'
    : e.via.length ? `<b>Point ${e.via.length} posé.</b> Touchez la suite, ou revenez sur le tracé pour finir.`
    : e.a != null ? '<b>Touchez là où vous voulez passer</b>, autant de points que vous voulez. Ou touchez le tracé plus loin : l\'application cherchera seule.'
    : `Touchez le tracé là où le changement <b>commence</b>.`;
  const draft = e.b == null && e.draft, own = editOwn(e), dKm = draft && pathKm(draft), dUp = draft && (draft.some(p => p[2] == null) ? null : climb(draft));
  const range = (id, label) => `<div class="seg-range"><label for="ed-${id}">${label}</label><input type="range" id="ed-${id}" data-ed="${id}" min="0" max="${max}" step="0.02" value="${e[id]}"></div>`;
  return `<button class="back" data-act="editcancel">‹ Annuler</button>
  <h1>Modifier le tracé</h1>
  <p class="seg-step" role="status">${step}</p>
  ${e.msg ? `<p class="small edit-msg">${esc(e.msg)}</p>` : ''}
  ${draft ? numsHtml(dKm, dUp, fmtDur(estimate(e.type, dKm, dUp, factor(e.type))), '+') + '<p class="small muted">Chiffres du nouveau chemin seul. Le total s\'affiche avec «&nbsp;Fin&nbsp;».</p>' : numsHtml(now.km, now.dplus, fmtDur(estimate(e.type, now.km, now.dplus, factor(e.type))))}
  ${e.rate ? '' : bansBox(e)}
  ${e.a == null && !e.rate ? '<div class="row"><button class="btn" data-act="editrate">Noter un passage</button></div>' : ''}
  ${k ? `<div class="row"><button class="btn primary block" data-act="editdone"${e.busy ? ' disabled' : ''}>${own ? 'Enregistrer' : 'Enregistrer dans mes parcours'}</button><button class="btn" data-act="editkeep"${e.busy ? ' disabled' : ''}>Changer aussi une autre partie</button>${e.via.length ? '' : `<button class="btn" data-act="editother"${e.busy ? ' disabled' : ''}>Autre proposition</button>`}</div>` : ''}
  <div id="ed-rate">${rateHtml(e)}</div>
  ${e.b != null && !k && !e.rate ? `<div class="row"><button class="btn${e.ban ? '' : ' primary'}" data-act="editother"${e.busy ? ' disabled' : ''}>Chercher un autre chemin</button>${e.said ? '' : `<button class="btn" data-act="editrate"${e.busy ? ' disabled' : ''}>Noter ce passage</button>`}</div>` : ''}
  ${e.b != null && !k && !e.said ? range('a', 'Début') + range('b', 'Fin') : ''}
  ${e.rate && e.said ? '<div class="row"><button class="btn primary" data-act="editreset">Continuer</button></div>' : e.rate && e.a == null ? '<div class="row"><button class="btn" data-act="editreset">Changer le tracé sans donner d\'avis</button></div>' : e.a != null ? `<div class="row two" style="margin-top:8px">${e.seq.length ? '<button class="btn" data-act="editunvia">Enlever le dernier</button>' : ''}<button class="btn" data-act="editreset">Recommencer</button></div>` : ''}
  ${e.a == null && e.undo.length ? `<p class="small muted">Vous pouvez changer une autre partie, ou enregistrer.</p>
    <div class="row"><button class="btn primary" data-act="editsave">${editOwn(e) ? 'Enregistrer' : 'Enregistrer dans mes parcours'}</button>${editOwn(e) ? '<button class="btn" data-act="editsavenew">Enregistrer comme nouveau</button>' : ''}<button class="btn" data-act="editundo">Défaire</button></div>` : ''}
  ${k ? `<p class="small muted">Partie changée : ${bit(k.old)} avant, ${bit(k.part)} maintenant.</p>` : ''}
  <p class="dfci" data-dfci="edit"></p>`;
}

function loopsHtml() {
  const i = S.idea, type = i.type || mainType();
  const how = i.how, free = how !== 'loop', key = how === 'zone' ? 'zone' : 'vias', drawn = free && i[key].length >= DRAWN[key].min;
  const starts = [...(how === 'zone' ? [['auto', 'L\'application choisit dans la zone']] : how === 'via' ? [['auto', 'Le premier point posé']] : []), ['pos', 'Ma position actuelle'], ...(free ? [] : [['around', 'Dans un rayon autour de moi']]), ['pick', S.pick ? 'Le point choisi sur la carte' : 'Un point à choisir sur la carte'], ['map', 'Le centre de la carte'], ...S.tracks.map(t => [t.id, 'Départ de « ' + t.name + ' »'])];
  const stage = (n, title) => `<h2 class="stage"><i>${n}</i>${title}</h2>`, wishes = [!free && i.net !== 'mix', free && i.net !== 'mix', !free && i.dir !== '', free && !i.back, how === 'via' && i.ordered, how === 'via' && !i.extend, type === 'vtt' && canPrefer(type) && i.up, type === 'vtt' && canPrefer(type) && i.down].filter(Boolean).length;
  return `<div class="box">${stage(1, 'Combien ?')}
    <div class="grid2"><div class="field"><label for="i-type">Pratique</label>${sel('data-i="type"', type, typeOpts(), 'i-type')}</div>${askMode()}</div>
    ${runHint()}</div>
  <div class="box">${stage(2, 'Où ?')}
    <div class="field"><label for="i-how">Façon de tracer</label>${sel('data-i="how"', how, [['loop', 'Une boucle depuis un départ'], ['zone', 'Dans une zone que je dessine'], ['via', 'Par des points que je choisis']], 'i-how')}</div>
    ${free ? `<p class="muted small">${how === 'zone' ? 'L\'itinéraire utilise les chemins de la zone sans reprendre un chemin déjà emprunté, sauf s\'il n\'y a pas d\'autre passage, et en évitant de le recouper. Il peut sortir un peu de la zone.' : 'L\'itinéraire passe par tous vos points, sans reprendre un chemin déjà emprunté, sauf s\'il n\'y a pas d\'autre passage, et en évitant de le recouper.'}</p>
      ${drawn ? `<p class="small"><b>${how === 'zone' ? `Zone de ${fr(areaKm2(outline(i.zone)), 1)} km²` : plural(i.vias.length, 'point') + ' de passage'}</b></p>` : ''}
      <p><button class="btn block${drawn ? '' : ' primary'}" data-act="draw">${how === 'zone' ? (drawn ? 'Modifier la zone' : 'Dessiner la zone sur la carte') : drawn ? 'Modifier les points' : 'Poser les points sur la carte'}</button></p>` : ''}
    <div class="field"><label for="i-start">Point de départ</label>${sel('data-i="start"', i.start, starts, 'i-start')}</div>
    ${isPhone() ? `${i.start === 'pick' && S.pick ? `<p class="small">Départ placé sur la carte${S.pos ? ', ' + pickDist(S.pick) : ''}.</p>` : ''}
      <p><button class="btn block" data-act="pick">${i.start === 'pick' && S.pick ? 'Déplacer le départ sur la carte' : 'Choisir le départ sur la carte'}</button></p>` : ''}
    ${i.start === 'around' ? `<div class="grid2"><div class="field"><label for="i-around">Départ à moins de</label>${sel('data-i="around"', i.around, [['10', '10 km'], ['15', '15 km'], ['25', '25 km'], ['40', '40 km'], ['x', 'Autre distance…']], 'i-around')}</div>
      ${i.around === 'x' ? `<div class="field"><label for="i-aroundkm">Rayon (km)</label><input type="number" id="i-aroundkm" data-i="aroundKm" min="1" max="200" value="${esc(i.aroundKm)}"></div>` : ''}</div>
      <p class="muted small">L'application choisit jusqu'à trois points de départ dans ce rayon (départs de vos sorties, parkings au bord des sentiers) et trace une boucle depuis chacun. Une fois la boucle enregistrée, sa fiche vous y conduit avec Plans, Google Maps ou Waze.</p>` : ''}
    ${isPhone() || (free && i.start !== 'pick') ? '' : `<p class="muted small"${i.start === 'around' ? ' hidden' : ''}>${i.start === 'pick' ? (S.pick ? 'Départ placé (point violet). Cliquez ailleurs sur la carte pour le déplacer.' : 'Cliquez sur la carte à l\'endroit du départ.') : 'Astuce : un clic sur la carte place le départ où vous voulez.'}</p>`}
  </div>
  <details class="box wishes"${S.wishOpen ? ' open' : ''}><summary>${stage(3, 'Des préférences ?')}<span class="muted small">${wishes ? `${wishes} choisie${wishes > 1 ? 's' : ''}` : `Aucune pour l'instant. Sentiers connus ou nouveaux${free ? '' : ', direction'}${type === 'vtt' ? ', DFCI en montée, singles en descente' : ''}…`}</span></summary>
    ${free ? `<div class="field"><label for="i-net">Sentiers</label>${sel('data-i="net"', i.net, [['mix', 'Tous les sentiers'], ['new', 'Éviter ceux de mes anciennes sorties'], ['known', 'Plutôt ceux que je connais']], 'i-net')}</div>` : `<div class="field"><label for="i-net">Itinéraire</label>${sel('data-i="net"', i.net, [['mix', 'Mélange (nouveaux et connus)'], ['known', 'Mes sentiers connus uniquement'], ['new', 'Nouveaux sentiers uniquement']], 'i-net')}</div>
    <p class="muted small">${i.net === 'mix' ? 'La boucle part sur de nouveaux sentiers et passe, quand elle en croise, par des tronçons de vos sorties ' + TYPES[type].label + '. Loin de vos traces, tout est nouveau.' : i.net === 'new' ? 'Calcul automatique avec un profil ' + TYPES[type].label + ' ' + (TYPES[type].town ? 'qui accepte la ville, préfère les pistes cyclables, les chemins et les rues calmes, et évite les grands axes.' : 'qui privilégie les sentiers et les pistes et évite le goudron autant que possible.') : 'Les boucles enchaînent des tronçons de vos sorties ' + TYPES[type].label + ' qui se croisent, de préférence dans le sens où vous les avez ' + (TYPES[type].bike ? 'roulés' : 'parcourus') + '.'}</p>`}
    ${free ? `<label class="check"><input type="checkbox" data-i="back"${i.back ? ' checked' : ''}> Revenir au point de départ</label>
      ${how === 'via' ? `<label class="check"><input type="checkbox" data-i="ordered"${i.ordered ? ' checked' : ''}> Suivre l'ordre de mes points</label>
      <label class="check"><input type="checkbox" data-i="extend"${i.extend ? ' checked' : ''}> Rallonger pour atteindre ${i.mode === 'dur' ? 'le temps disponible' : 'la distance voulue'}</label>` : ''}` : `<div class="field"><label for="i-dir">Direction</label>${sel('data-i="dir"', i.dir, [['', 'Peu importe'], ...DIRS.map(d => [d[0], d[1]])], 'i-dir')}</div>
    ${i.dir === '' ? '' : `<p class="muted small">Depuis ${i.start === 'around' ? 'chaque départ' : 'le départ'}, la boucle va vers ${dirName(+i.dir)} puis revient.</p>`}`}
    ${type !== 'vtt' ? '' : `<fieldset class="field prefs"><legend>Options de tracé, dans la mesure du possible</legend>
      <label class="check"><input type="checkbox" data-i="up"${i.up ? ' checked' : ''}${canPrefer(type) ? '' : ' disabled'}> Privilégier les DFCI en montée</label>
      ${i.up && canPrefer(type) ? `<label class="small prefs-min" for="i-upmin">Montées à partir de ${sel('data-i="upMin"', String(i.upMin), CLIMBS.map(v => [String(v), v + ' %']), 'i-upmin')} de pente</label>` : ''}
      <label class="check"><input type="checkbox" data-i="down"${i.down ? ' checked' : ''}${canPrefer(type) ? '' : ' disabled'}> Privilégier les singles en descente</label>
      ${canPrefer(type) ? '' : '<p class="muted small">Ces options demandent « Mélange » ou « Nouveaux sentiers » dans « Itinéraire ».</p>'}</fieldset>`}
  </details>
    <button class="btn primary block" data-act="loops"${S.loopBusy ? ' disabled' : ''}>${S.loopBusy ? 'Calcul en cours…' : free ? 'Proposer des itinéraires' : 'Proposer des boucles'}</button>
    ${S.loopBusy ? `<div class="prog" id="lp-wrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((S.loopProg || 0) * 100)}" aria-label="Avancement du calcul"><div id="lp-bar" style="width:${((S.loopProg || 0) * 100).toFixed(1)}%"></div></div><p class="small" id="lp-msg">${esc(S.loopMsg)}</p>`
      : S.loopMsg ? `<p class="small" style="margin-top:8px">${esc(S.loopMsg)}</p>` : ''}
  ${S.loops ? `<ul class="cards">${S.loops.map((l, n) => `<li><div class="card" style="--tc:${LOOP_COLORS[n]}">
      <span class="ttl">${loopWord(l)} ${n + 1}</span>${l.from ? `<span class="sub">${l.fromKm == null ? 'Départ : ' + esc(l.from).replace(/^départ de /, '') : `À ${fr(l.fromKm, 1)} km de vous · ${esc(l.from)}`}</span>` : ''}
      <span class="nums"><span><b>${fr(l.stats.km, 1)}</b> km</span><span><b>${fr(l.stats.dplus)}</b> m D+</span><span><b>${fmtDur(l.est)}</b></span></span>${TYPES[l.type].town ? (l.soft == null ? '' : `<span class="sub">${Math.round(l.soft / l.stats.km * 100)} % sur pistes cyclables, chemins, voies piétonnes ou trottoirs</span>`) : kindsHtml(l)}${l.fit ? `<span class="sub" data-pref="${n}">${prefHtml(l)}</span>` : ''}
      <span class="foot"><span class="pill" style="--lc:${LEVELS[calcLevel(l.type, l.stats)].color}">${LEVELS[calcLevel(l.type, l.stats)].label}</span>${l.hours ? `<span class="tag">${gapTag(l.est, l.hours)}</span>` : ''}${beyondTag(l.type, l.est, l.stats.dplus)}${l.dpWish ? `<span class="tag">${Math.abs(l.stats.dplus - l.dpWish) < l.dpWish * 0.05 ? 'dénivelé voulu' : `${l.stats.dplus > l.dpWish ? '+' : '−'} ${fr(Math.abs(l.stats.dplus - l.dpWish))} m D+`}</span>` : ''}${l.dir != null ? `<span class="tag">Vers ${dirName(l.dir)}</span>` : ''}${l.road != null && l.type !== 'route' ? `<span class="tag">${Math.round(roadShare(l) * 100)} % de goudron</span>` : ''}${l.overlap > 0.08 ? `<span class="tag">${Math.round(l.overlap * 100)} % repris en sens inverse</span>` : ''}${l.crossed ? `<span class="tag">${plural(l.crossed, 'croisement')}</span>` : ''}${l.ridden >= 0.01 ? `<span class="tag">${Math.round(l.ridden * 100)} % déjà ${TYPES[l.type].bike ? 'roulé' : 'parcouru'}</span>` : ''}${l.out >= 0.1 ? `<span class="tag">${fr(l.out, 1)} km hors de la zone</span>` : ''}${l.knownParts ? `<span class="tag">${l.knownParts} tronçon${l.knownParts > 1 ? 's' : ''} connu${l.knownParts > 1 ? 's' : ''}</span>` : ''}${l.town >= 1 && !TYPES[l.type].town ? `<span class="tag">${fr(l.town)} km en ville</span>` : ''}${marksTags(l)}
        <span class="dfci" data-dfci="loop" data-n="${n}"></span>${n === S.loopSel ? slopeLegend(l) : ''}
        <button class="btn" data-act="showloop" data-n="${n}">${n === S.loopSel ? (l.how ? 'Affiché' : 'Affichée') + ' sur la carte' : 'Voir sur la carte'}</button>
        <button class="btn" data-act="editloop" data-n="${n}">Modifier</button>
        <button class="btn" data-act="rateloop" data-n="${n}">Noter un passage</button>
        <button class="btn primary" data-act="saveloop" data-n="${n}">Enregistrer</button></span></div></li>`).join('')}</ul>
    <p class="muted small" style="margin-top:8px">Durées sans les pauses, estimées d'après la distance, le dénivelé et votre rythme habituel en ${TYPES[S.loops[0].type].label}.</p>
    <p class="muted small">${S.loops[0].known ? 'Boucles assemblées à partir de vos propres traces : vérifiez les enchaînements sur la carte avant de partir.' : (S.loopNote ? S.loopNote + ' ' : '') + (S.loopEngine === 'valhalla' ? 'Le serveur de sentiers était injoignable : calcul de secours, plus routier' + (S.loops[0].wish ? ' et sans vos options de tracé. ' : '. ') : '') + 'Tracés calculés automatiquement à partir d\'OpenStreetMap : vérifiez sur la carte avant de partir, certains chemins peuvent être privés ou impraticables.'}</p>` : ''}`;
}

const BIKE_FIELDS = [['brand', 'Marque'], ['model', 'Modèle'], ['year', 'Année'], ['frame', 'Taille du cadre'], ['wheels', 'Roues'], ['tyres', 'Pneus (modèle, section)'],
  ['pressure', 'Pression habituelle'], ['drivetrain', 'Transmission'], ['suspension', 'Suspensions'], ['brakes', 'Freins'], ['weight', 'Poids']];

// Seules les sorties comprises dans les dates d'utilisation comptent ; les autres (`out`) gardent le vélo sans être comptées.
function bikeTotals(b) {
  const all = S.tracks.filter(t => t.bikeId === b.id && !isPlan(t)), out = all.filter(t => t.date && !covers(b, t.date)), ts = all.filter(t => !out.includes(t));
  // Les séances de home trainer comptent pour le vélo choisi pour elles, dans ses dates d'utilisation.
  const ht = S.settings.defaults.ht === b.id ? S.ht.filter(s => covers(b, s.d.slice(0, 10))) : [], road = sumKm(ts), indoor = totals(ht);
  return { n: ts.length, km: road + indoor.km, road, ht, indoor, dp: ts.reduce((s, t) => s + (t.stats.dplus || 0), 0), ts, out };
}

function viewBikes() {
  if (S.editBike) return viewBikeForm();
  const bikeTypes = Object.entries(TYPES).filter(([, T]) => T.bike);
  return `<div class="ph"><h1>Mes vélos</h1><button class="btn primary" data-act="newbike">Ajouter un vélo</button></div>
  ${S.bikes.length ? `<ul class="cards">${S.bikes.map(b => { const k = bikeTotals(b), def = [...bikeTypes, ['ht', HT]].filter(([key]) => S.settings.defaults[key] === b.id).map(([, T]) => T.label);
    return `<li><button class="card" data-act="editbike" data-id="${b.id}" style="--tc:${bikeKind(b).color}">
      <span class="ttl">${esc(b.name)}</span><span class="sub">${bikeKind(b).label}${[b.brand, b.model, b.year].filter(Boolean).length ? ' · ' + esc([b.brand, b.model, b.year].filter(Boolean).join(' ')) : ''}</span>
      <span class="nums"><span><b>${fr(k.km)}</b> km</span>${k.n || !k.ht.length ? `<span><b>${fr(k.dp)}</b> m D+</span><span><b>${k.n}</b> sortie${k.n > 1 ? 's' : ''}</span>` : ''}${k.ht.length ? `<span><b>${k.ht.length}</b> séance${k.ht.length > 1 ? 's' : ''}</span>` : ''}</span>
      <span class="foot">${def.map(l => `<span class="tag">Par défaut en ${l}</span>`).join('')}</span></button></li>`; }).join('')}</ul>`
    : `<div class="empty"><p><b>Aucun vélo enregistré.</b></p>${S.settings.lastSync || S.settings.gh.token ? '' : '<p class="muted">Vous avez déjà des vélos sur un autre appareil ? Renseignez d\'abord la synchronisation dans « Réglages » : ils arriveront ici.</p>'}<p class="muted">Créez une fiche par vélo, puis choisissez celui utilisé par défaut pour chaque pratique.</p></div>`}
  <h2>Vélo par défaut</h2>
  <div class="box">${S.bikes.length ? bikeTypes.map(([k, T]) => { const cur = defBike(k), list = cur ? bikeless(k, S.bikes.find(b => b.id === cur)) : [], n = list.length;
    return `<div class="field"><label for="def-${k}">${T.label}</label>${sel(`data-def="${k}"`, cur || '', [['', 'Aucun'], ...bikeChoices(k).map(b => [b.id, b.type === k && !b.ht ? b.name : `${b.name} (${bikeKind(b).label})`])], 'def-' + k)}
      ${n ? `<button class="btn fill" data-act="fillbike" data-type="${k}">L'attribuer ${n > 1 ? `aux ${n} sorties` : 'à la sortie'} ${T.label} sans vélo (${fr(sumKm(list))} km)</button>` : ''}</div>`; }).join('')
    + htBikeField() + '<p class="muted small">Chaque nouvelle sortie reçoit le vélo par défaut de son type. Vous pouvez le changer sur la fiche de la sortie. Pour voir ou corriger les sorties d\'un vélo, ouvrez sa fiche.</p>'
    : `<p class="muted small">Ajoutez d'abord un vélo : le premier de chaque pratique devient son vélo par défaut.</p>
    <div class="row">${bikeTypes.map(([k, T]) => `<button class="btn" data-act="newbike" data-type="${k}">Ajouter un vélo ${T.label}</button>`).join('')}</div>`}</div>`;
}

const htBikeField = () => `<div class="field"><label for="def-ht">Home trainer</label>${sel('data-def="ht"', S.settings.defaults.ht || '', [['', 'Aucun'], ...S.bikes.map(b => [b.id, b.ht ? b.name : `${b.name} (${bikeKind(b).label})`])], 'def-ht')}</div>`;
const bikeStats = k => !k.ht.length ? `<div><b>${fr(k.km)} km</b><span>Parcourus</span></div><div><b>${fr(k.dp)} m</b><span>Dénivelé positif</span></div><div><b>${k.n}</b><span>Sorties</span></div>`
  : `<div><b>${fr(k.km)} km</b><span>Total cumulé</span></div>${k.n ? `<div><b>${fr(k.road)} km</b><span>Dehors, en ${plural(k.n, 'sortie')}</span></div><div><b>${fr(k.indoor.km)} km</b><span>Home trainer, en ${plural(k.ht.length, 'séance')}</span></div>`
    : `<div><b>${fmtDur(k.indoor.s)}</b><span>De home trainer</span></div><div><b>${fr(k.ht.length)}</b><span>Séances</span></div>`}`;
function periodInfo(b, k) {
  const add = b.ht ? [] : bikeless(b.type, b);
  const when = b.from && b.to ? `Du ${frDate(b.from)} au ${frDate(b.to)}` : b.from ? `Depuis le ${frDate(b.from)}` : b.to ? `Jusqu'au ${frDate(b.to)}` : 'Sans date de début, toutes ses sorties comptent';
  return `<p><b>${when} : ${fr(k.km)} km en ${[k.n || !k.ht.length ? plural(k.n, 'sortie') : '', k.ht.length ? plural(k.ht.length, 'séance') + ' de home trainer' : ''].filter(Boolean).join(' et ')}.</b></p>
  ${k.out.length ? `<p class="muted small">${k.out.length > 1 ? `${fr(k.out.length)} autres sorties (${fr(sumKm(k.out))} km) portent encore ce vélo mais ne sont pas comptées, car elles sont` : `Une autre sortie (${fr(sumKm(k.out))} km) porte encore ce vélo mais n'est pas comptée, car elle est`} en dehors de ces dates.</p>
    <button class="btn" data-act="trimbike">Enlever ce vélo de ${k.out.length > 1 ? `ces ${k.out.length} sorties` : 'cette sortie'}</button>` : ''}
  ${add.length ? `<button class="btn fill" data-act="fillbike" data-type="${b.type}" data-id="${b.id}">Ajouter ${add.length > 1 ? `les ${add.length} sorties` : 'la sortie'} ${TYPES[b.type].label} sans vélo${b.from || b.to ? ' de ces dates' : ''} (${fr(sumKm(add))} km)</button>` : ''}`;
}
function ridesHtml(k) {
  // Séances de home trainer mêlées aux sorties, pour que le compteur suive le total du vélo.
  const ts = k.ts.concat(k.ht.map(s => ({ ht: true, name: s.n, date: s.d.slice(0, 10), stats: { km: s.km || 0 } }))).sort((x, y) => (y.date || '').localeCompare(x.date || '')), shown = S.bikeAll ? ts : ts.slice(0, 10);
  let left = k.km;
  return `<h2>${k.ht.length ? `Sorties et séances comptées (${ts.length})` : `Sorties comptées (${k.n})`}</h2>
  <div class="box">${ts.length ? `<p class="muted small">« Compteur » : total du vélo à la fin de la sortie. Touchez une sortie pour l'ouvrir et changer son vélo.</p>
    ${shown.map(t => { const total = left; left -= t.stats.km; if (t.ht) return `<div class="maint ride"><button data-act="ht"><b>${esc(t.name)}</b><br><span class="muted small">${frDate(t.date)} · home trainer · ${fr(t.stats.km, 1)} km · compteur ${fr(total)} km</span></button></div>`; return `<div class="maint ride"><button data-act="open" data-id="${t.id}"><b>${esc(t.name)}</b><br><span class="muted small">${t.date ? frDate(t.date) : 'Sans date'} · ${fr(t.stats.km, 1)} km · compteur ${fr(total)} km</span></button><button class="btn" data-act="offbike" data-id="${t.id}" aria-label="Retirer ce vélo de ${esc(t.name)}">Retirer</button></div>`; }).join('')}
    ${ts.length > shown.length ? `<button class="btn block" data-act="bikeall">Tout voir (${ts.length})</button>` : ''}` : '<p class="muted small">Aucune sortie comptée pour ce vélo.</p>'}</div>`;
}
function bikeRides(b, k) {
  return `<h2>Dates d'utilisation</h2>
  <div class="box"><p class="muted small">Le total du vélo ne compte que les sorties faites entre ces dates.</p>
    <div class="grid2"><div class="field"><label for="bp-from">Utilisé depuis</label><input type="date" id="bp-from" data-bp="from" value="${b.from || ''}"></div>
    ${b.to ? `<div class="field"><label for="bp-to">Jusqu'au</label><input type="date" id="bp-to" data-bp="to" value="${b.to}"></div>` : ''}</div>
    <label class="check"><input type="checkbox" data-bend${b.to ? ' checked' : ''}> Je n'utilise plus ce vélo</label>
    <div id="bp-info" style="margin-top:10px">${periodInfo(b, k)}</div></div>
  <div id="bike-rides">${ridesHtml(k)}</div>`;
}

function viewBikeForm() {
  const isNew = S.editBike === 'new', b = isNew ? { type: S.newBikeType === 'ht' ? 'route' : S.newBikeType, ht: S.newBikeType === 'ht', maint: [] } : S.bikes.find(x => x.id === S.editBike), k = isNew ? null : bikeTotals(b);
  const bikeTypes = Object.entries(TYPES).filter(([, T]) => T.bike).map(([key, T]) => [key, T.label]).concat([['ht', 'Home trainer uniquement']]);
  return `<button class="back" data-act="closebike">‹ Tous les vélos</button>
  <div class="ph"><h1>${isNew ? 'Nouveau vélo' : esc(b.name)}</h1></div>
  ${k ? `<div class="stats" id="bike-stats">${bikeStats(k)}</div>` : ''}
  <div class="grid2">
    <div class="field"><label for="b-name">Nom du vélo</label><input type="text" id="b-name" data-b="name" value="${esc(b.name || '')}" placeholder="Ex. : mon tout-suspendu"></div>
    <div class="field"><label for="b-type">Pratique</label>${sel('data-b="type"', b.ht ? 'ht' : b.type, bikeTypes, 'b-type')}</div>
    ${BIKE_FIELDS.map(([key, label]) => `<div class="field"><label for="b-${key}">${label}</label><input type="text" id="b-${key}" data-b="${key}" value="${esc(b[key] || '')}"></div>`).join('')}
    ${isNew ? '<div class="field"><label for="b-from">Utilisé depuis</label><input type="date" id="b-from" data-b="from"></div>' : ''}
  </div>
  <div class="field"><label for="b-notes">Notes</label><textarea id="b-notes" data-b="notes">${esc(b.notes || '')}</textarea></div>
  <div class="row"><button class="btn primary" data-act="savebike">Enregistrer</button>${isNew ? '' : '<button class="btn danger" data-act="delbike">Supprimer ce vélo</button>'}</div>
  ${isNew ? '' : bikeRides(b, k)}
  ${isNew ? '' : `<h2>Carnet d'entretien</h2><div class="box">
    ${(b.maint || []).length ? b.maint.slice().sort((x, y) => y.date.localeCompare(x.date)).map(m => {
      const since = k.ts.filter(t => (t.date || '') >= m.date).reduce((s, t) => s + t.stats.km, 0), indoor = totals(k.ht.filter(s => s.d.slice(0, 10) >= m.date)).km;
      return `<div class="maint"><span><b>${esc(m.label)}</b><br><span class="muted small">${frDate(m.date)} · ${fr(since + indoor)} km depuis${indoor && since ? `, dont ${fr(indoor)} de home trainer` : ''}</span></span><button class="btn" data-act="delmaint" data-id="${m.id}" aria-label="Supprimer">Retirer</button></div>`; }).join('')
      : '<p class="muted small">Notez ici un changement de chaîne, de plaquettes ou de pneus : l\'application affichera les kilomètres parcourus depuis.</p>'}
    <div class="grid2" style="margin-top:10px"><div class="field"><label for="m-label">Intervention</label><input type="text" id="m-label" placeholder="Ex. : chaîne neuve"></div><div class="field"><label for="m-date">Date</label><input type="date" id="m-date" value="${new Date().toISOString().slice(0, 10)}"></div></div>
    <button class="btn" data-act="addmaint">Ajouter au carnet</button></div>`}`;
}

/* ---------- Home trainer ---------- */

function sessionHtml(s) {
  const more = [[s.wn, 'Puissance normalisée', 'W'], [s.w20, 'Meilleure puissance sur 20 min', 'W'], [s.wx, 'Puissance maximale', 'W'], [s.c, 'Cadence moyenne', 'tr/min'], [s.fx, 'Fréquence cardiaque maximale', 'bpm'], [s.dp, 'Dénivelé virtuel', 'm'], [s.kcal, 'Calories', 'kcal']].filter(x => x[0]);
  return `<li><details class="card hts" style="--tc:${HT.color}"><summary><span class="ttl">${esc(s.n)}</span>
    <span class="sub">${frDate(s.d.slice(0, 10))}${s.z ? ' · Zwift' : ''}</span>
    <span class="nums"><span><b>${fmtDur(s.s)}</b></span>${s.km ? `<span><b>${fr(s.km, 1)}</b> km</span>` : ''}${s.w ? `<span><b>${fr(s.w)}</b> W</span>` : ''}${s.fc ? `<span><b>${fr(s.fc)}</b> bpm</span>` : ''}</span></summary>
    ${more.length ? `<dl>${more.map(([v, l, u]) => `<div><dt>${l}</dt><dd>${fr(v)} ${u}</dd></div>`).join('')}</dl>` : '<p class="muted small">Pas d\'autre mesure pour cette séance.</p>'}</details></li>`;
}
function viewTrainer() {
  // Une année choisie s'applique à toute la page : totaux, graphiques, chiffres et liste.
  const years = yearsOf(S.ht); if (!years.includes(S.htYear)) S.htYear = '';
  const all = S.htYear ? S.ht.filter(s => s.d.startsWith(S.htYear)) : S.ht;
  const ps = periods(S.ht, S.htYear || S.htView), list = ps.flatMap(p => p.list), k = totals(list), bike = S.bikes.find(b => b.id === S.settings.defaults.ht), shown = all.slice(0, S.htMax);
  const tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  return `<button class="back" data-act="htback">‹ Toutes les sorties</button>
  <div class="ph"><h1>Home trainer</h1><span class="count">${plural(all.length, 'séance')}</span></div>
  ${bike ? '' : `<div class="box ask"><p><b>Quel vélo utilisez-vous sur le home trainer ?</b></p><p class="muted small">Les kilomètres de vos séances seront comptés sur sa fiche.</p>${S.bikes.length ? htBikeField() : ''}<button class="btn" data-act="htbike">Ajouter un vélo de home trainer</button></div>`}
  <div class="field"><label for="ht-year">Année</label>${sel('data-hty', S.htYear, [['', 'Toutes les années'], ...years.map(y => [y, y])], 'ht-year')}</div>
  <div class="chips">${Object.entries(VIEWS).map(([v, l]) => `<button class="chip favchip" data-act="htview" data-v="${v}" aria-pressed="${!S.htYear && S.htView === v}">${l}</button>`).join('')}</div>
  <div class="stats">${tile(fr(k.n), k.n > 1 ? 'Séances' : 'Séance')}${tile(fmtDur(k.s), 'Durée')}${tile(fr(k.km), 'Kilomètres virtuels')}${tile(k.w ? fr(k.w) + ' W' : '—', 'Puissance moyenne')}${tile(k.fc ? fr(k.fc) + ' bpm' : '—', 'Cœur moyen')}${tile(fr(k.c), 'Cadence moyenne (tr/min)')}</div>
  ${!S.htYear && S.htView === 'hiver' ? '<p class="muted small">Un hiver va du 1er octobre au 31 mars. Les séances d\'été ne sont pas comptées ici.</p>' : ''}
  <div class="box">${chart(ps, t => t.s / 3600, { kind: 'bar', title: 'Heures', fmt: v => fmtDur(v * 3600) })}
  ${chart(ps, t => t.w, { kind: 'line', title: 'Puissance moyenne (W)', fmt: v => fr(v) + ' W' })}
  ${chart(ps, t => t.fc, { kind: 'line', title: 'Cœur moyen (bpm)', fmt: v => fr(v) + ' bpm' })}
  ${chart(ps, t => t.wb, { kind: 'line', title: 'Watts par battement', fmt: v => fr(v, 2) })}
  <p class="muted small">Watts par battement : la puissance divisée par la fréquence cardiaque. Quand elle monte sur plusieurs mois, c'est en général bon signe. Une séance d'intensité ne se compare pas à une séance tranquille.</p>
  <details class="htt"><summary>Voir les chiffres</summary><table><thead><tr><th>Période</th><th>Séances</th><th>Durée</th><th>km</th><th>W</th><th>bpm</th></tr></thead><tbody>${ps.slice().reverse().map(p => `<tr><td>${p.label}</td><td>${p.tot.n}</td><td>${p.tot.n ? fmtDur(p.tot.s) : '—'}</td><td>${fr(p.tot.km)}</td><td>${fr(p.tot.w)}</td><td>${fr(p.tot.fc)}</td></tr>`).join('')}</tbody></table></details></div>
  <h2>${S.htYear ? `Séances de ${S.htYear}` : 'Toutes les séances'}</h2>
  <ul class="cards">${shown.map(sessionHtml).join('')}</ul>
  ${all.length > shown.length ? '<p style="margin-top:8px"><button class="btn block" data-act="htmore">Voir plus de séances</button></p>' : ''}`;
}

/* ---------- Course : fiche, statistiques, choix des sports ---------- */

const sportsHtml = () => `<div class="sports" role="group" aria-label="Sports pratiqués">${Object.entries(TYPES).map(([k, T]) => `<button class="chip" data-act="sport" data-v="${k}" aria-pressed="${mySports().includes(k)}" style="--tc:${T.color}">${T.label}</button>`).join('')}</div>
  <p class="muted small">Touchez les sports que vous pratiquez : les autres n'apparaissent pas dans l'application. Un sport dont vous avez déjà des sorties reste visible. Les sorties sont reprises de Garmin quand le sport est choisi.</p>`;
// Première ouverture, sur un appareil sans sortie ni synchronisation.
const welcomeHtml = () => S.tracks.length || S.settings.gh.token || S.settings.profil?.seen ? '' : `<div class="box ask"><p class="about"><b>Traces &amp; Trail</b>VTT, trail, course et randonnée</p><p><b>Bienvenue. Quels sports pratiquez-vous ?</b></p>${sportsHtml()}<button class="btn primary" data-act="sportsok">C'est bon</button></div>`;

/** Mesures de course d'une sortie : allure, montée, cœur, type de séance. */
function runHtml(t) {
  if (!isRun(t) || isPlan(t)) return '';
  const st = t.stats, r = t.run || {}, vam = vamOf(r), max = maxFor(t), tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`, k = kindOf(t);
  const zs = r.hz && max ? zonesOf(r.hz, max) : null, all = zs && zs.reduce((a, b) => a + b, 0);
  return `<div class="stats">${tile(pace(st.mov, st.km), 'Allure (min/km)')}${tile(st.mov ? fr(st.km / st.mov * 3600, 1) + ' km/h' : '—', 'Vitesse moyenne')}${tile(vam ? fr(vam) + ' m/h' : '—', 'Vitesse ascensionnelle')}
    ${tile(r.fc ? r.fc + ' bpm' : '—', 'Cœur moyen')}${tile(r.fx ? r.fx + ' bpm' : '—', 'Cœur maximal')}${tile(fr(st.km + (st.dplus || 0) / 100, 1), 'Km-effort (100 m D+ = 1 km)')}</div>
  <h2>Type de séance</h2>
  <div class="box"><div class="kinds" role="group" aria-label="Type de séance">${Object.entries(KINDS).map(([v, K]) => `<button class="chip" data-act="kind" data-id="${t.id}" data-v="${v}" aria-pressed="${k === v}" style="--tc:${K.color}">${K.label}</button>`).join('')}</div>
    <p class="muted small">${t.kind ? 'Choisi par vous. Touchez-le de nouveau pour revenir à la proposition de l\'application.' : k ? 'Proposé par l\'application. Touchez un autre type pour le corriger.' : 'L\'application n\'a pas pu le reconnaître : touchez le bon type.'}${r.reps ? ` Séance programmée : ${r.reps[0]} fractions d'environ ${r.reps[1] < 90 ? r.reps[1] + ' s' : fmtDur(r.reps[1])}.` : ''}</p></div>
  ${zs ? `<h2>Zones cardiaques</h2><div class="box zones">${ZONES.map(([, label], n) => `<div><span>${label}</span><i><u style="width:${(zs[n] / all * 100).toFixed(1)}%"></u></i><b>${Math.round(zs[n] / all * 100)} %</b><span>${fmtDur(zs[n])}</span></div>`).reverse().join('')}<p class="muted small">En part de votre fréquence maximale, ${max} bpm${max === S.settings.profil?.fcMax ? '' : ' d\'après vos sorties de cette époque'} (modifiable dans Réglages pour les trois dernières années).</p></div>` : ''}
  ${vam ? '<p class="muted small">Vitesse ascensionnelle : mètres gagnés par heure dans les montées de 8 % et plus, arrêts de moins d\'une minute compris.</p>' : ''}`;
}

// Statistiques de course : les mêmes périodes et graphiques que le home trainer, sur les sorties elles-mêmes.
const RUN_VIEWS = Object.entries(VIEWS).filter(([k]) => k !== 'hiver');
function viewRuns() {
  const both = ['course', 'trail'].filter(k => rides().some(t => t.type === k)), sport = both.includes(S.runSport) ? S.runSport : both.length === 1 ? both[0] : '';
  const every = rides().filter(t => isRun(t) && t.date && (!sport || t.type === sport)), list = every.filter(t => !S.runKind || kindOf(t) === S.runKind).map(t => ({ ...t, d: t.date }));
  const ps = periods(list, S.runView); for (const p of ps) p.tot = runTotals(p.list);
  const shown = ps.flatMap(p => p.list), k = runTotals(shown), tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const mins = v => pace(v * 60, 1), mix = Object.entries(KINDS).map(([key, K]) => [K, shown.filter(t => kindOf(t) === key)]), rest = shown.filter(t => !kindOf(t));
  const secs = ts => ts.reduce((n, t) => n + (t.stats.mov || 0), 0), all = secs(shown);
  return `<button class="back" data-act="runback">‹ Toutes les sorties</button>
  <div class="ph"><h1>Statistiques${sport ? ' ' + TYPES[sport].label : ''}</h1><span class="count">${plural(shown.length, 'sortie')}</span></div>
  ${both.length > 1 ? `<div class="chips">${[['', 'Course et trail'], ...both.map(k => [k, TYPES[k].label])].map(([v, l]) => `<button class="chip favchip" data-act="runsport" data-v="${v}" aria-pressed="${sport === v}">${l}</button>`).join('')}</div>` : ''}
  <div class="field"><label for="run-kind">Type de séance</label>${sel('data-runkind', S.runKind, [['', 'Toutes les séances'], ...Object.entries(KINDS).map(([v, K]) => [v, K.label])], 'run-kind')}</div>
  <div class="chips">${RUN_VIEWS.map(([v, l]) => `<button class="chip favchip" data-act="runview" data-v="${v}" aria-pressed="${S.runView === v}">${l}</button>`).join('')}</div>
  <div class="stats">${tile(fr(k.km) + ' km', 'Distance')}${tile(fr(k.dp) + ' m', 'Dénivelé positif')}${tile(fmtDur(k.s), 'Durée')}${tile(k.pace ? mins(k.pace) : '—', 'Allure (min/km)')}${tile(k.kmh ? fr(k.kmh, 1) + ' km/h' : '—', 'Vitesse moyenne')}${tile(k.vam ? fr(k.vam) + ' m/h' : '—', 'Vitesse ascensionnelle')}</div>
  ${S.runKind || !all ? '' : `<h2>Répartition de l'entraînement</h2><div class="box zones">${[...mix, [{ label: 'À préciser' }, rest]].filter(([, ts]) => ts.length).map(([K, ts]) => `<div><span>${K.label}</span><i><u style="width:${(secs(ts) / all * 100).toFixed(1)}%"></u></i><b>${Math.round(secs(ts) / all * 100)} %</b><span>${plural(ts.length, 'sortie')}</span></div>`).join('')}<p class="muted small">En part du temps couru.</p></div>`}
  <div class="box">${chart(ps, t => t.km, { kind: 'bar', title: 'Kilomètres', fmt: v => fr(v, 1) + ' km' })}
  ${chart(ps, t => t.dp, { kind: 'bar', title: 'Dénivelé positif (m)', fmt: v => fr(v) + ' m' })}
  ${chart(ps, t => t.vam, { kind: 'line', title: 'Vitesse ascensionnelle (m/h)', fmt: v => fr(v) + ' m/h' })}
  ${chart(ps, t => t.kmh, { kind: 'line', title: 'Vitesse moyenne (km/h)', fmt: v => `${fr(v, 1)} km/h, soit ${mins(60 / v)} /km` })}
  ${chart(ps, t => t.fc, { kind: 'line', title: 'Cœur moyen (bpm)', fmt: v => fr(v) + ' bpm' })}
  <p class="muted small">Pour juger vos progrès, comparez des séances semblables : choisissez par exemple « Endurance fondamentale ». Aller plus vite avec le même cœur est en général bon signe. Un terrain plus raide ralentit l'allure, pas forcément la vitesse ascensionnelle.</p></div>`;
}

const GARMIN_LINKS = [
  ['Garmin Connect', 'https://connect.garmin.com/modern/'],
  ['Mes activités', 'https://connect.garmin.com/modern/activities'],
  ['Mes parcours', 'https://connect.garmin.com/modern/courses'],
];
function viewSettings() {
  const g = S.settings.gh;
  return `<div class="ph"><h1>Réglages</h1></div>
  <div class="box ask"><p><b>Mode d'emploi</b></p><p class="muted small">Mise en route, usage et exemples pour chaque fonctionnalité.</p><button class="btn" data-act="help" data-v="">Ouvrir l'aide</button> <button class="btn" data-act="help" data-v="news">Nouveautés</button></div>
  <h2>Mes demandes</h2>
  <div class="box"><p class="muted small">Une idée, un défaut ? Touchez l'ampoule en haut de n'importe quelle page. ${liveAsks(S.asks).length ? `${plural(liveAsks(S.asks).length, 'demande')} enregistrée${liveAsks(S.asks).length > 1 ? 's' : ''}.` : ''}</p>
    <div class="row"><button class="btn" data-act="ask">Proposer une amélioration</button><button class="btn" data-act="asks">Voir mes demandes</button></div></div>
  <h2>Mes sports</h2>
  <div class="box">${sportsHtml()}
    ${mySports().some(k => TYPES[k].run) ? `<div class="field" style="margin-top:12px"><label for="p-fc">Fréquence cardiaque maximale (bpm)</label><input type="number" id="p-fc" data-fcmax min="120" max="230" value="${S.settings.profil?.fcMax || ''}" placeholder="${seenMax(S.tracks) ? `${seenMax(S.tracks)}, d'après vos sorties` : 'Inconnue'}"></div>
    <p class="muted small">Elle sert à calculer vos zones et à proposer le type de séance. Laissez vide pour utiliser la plus haute mesurée dans vos sorties.</p>` : ''}</div>
  <h2>Garmin</h2>
  <div class="box">
    <p class="muted small">Vos sorties ${hasBikes() ? 'et vos séances de home trainer ' : ''}arrivent de Garmin toutes seules, plusieurs fois par jour. Pour ne pas attendre, récupérez-les maintenant.</p>
    <button class="btn primary block" id="garmin-btn" data-act="garmin"${S.garmin.busy ? ' disabled' : ''}>Récupérer mes sorties Garmin</button>
    <p class="small" id="garmin-msg" role="status" style="margin:8px 0">${esc(S.garmin.msg)}</p>
    <div class="row">${GARMIN_LINKS.map(([label, url]) => `<a class="btn" href="${url}" target="_blank" rel="noopener">${label} ↗</a>`).join('')}</div>
    ${g.owner && g.repo ? `<p class="muted small" style="margin-top:12px">Le transfert des activités Garmin se fait sur votre compte GitHub. Vous pouvez y suivre chaque passage ou en lancer un avec « Run workflow ».</p>
    <a class="btn" href="https://github.com/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/actions/workflows/garmin.yml" target="_blank" rel="noopener">Transfert Garmin sur GitHub ↗</a>` : ''}
  </div>
  <h2>Synchronisation entre iPhone et Mac</h2>
  <div class="box">
    <p class="muted small">Vos sorties${hasBikes() ? ' et vos vélos' : ''} sont enregistré${hasBikes() ? '' : 'e'}s sur cet appareil. Pour les retrouver sur vos autres appareils, indiquez un dépôt GitHub <b>privé</b> et une clé d'accès personnelle limitée à ce dépôt.</p>
    <div class="grid2"><div class="field"><label for="g-owner">Compte GitHub</label><input type="text" id="g-owner" data-g="owner" value="${esc(g.owner)}" autocapitalize="off" autocomplete="off"></div>
    <div class="field"><label for="g-repo">Dépôt privé</label><input type="text" id="g-repo" data-g="repo" value="${esc(g.repo)}" placeholder="vtt-gps-donnees" autocapitalize="off" autocomplete="off"></div></div>
    <div class="field"><label for="g-token">Clé d'accès (elle reste sur cet appareil)</label><input type="password" id="g-token" data-g="token" value="${esc(g.token)}" autocomplete="off"></div>
    <button class="btn primary" data-act="sync">Synchroniser maintenant</button>
    <p class="small" style="margin-top:8px">${esc(S.syncMsg || (S.settings.lastSync ? 'Dernière synchronisation : ' + new Date(S.settings.lastSync).toLocaleString('fr-FR') : 'Pas encore synchronisé.'))}</p>
  </div>
  <h2>Sauvegarde</h2>
  <div class="box"><p class="muted small">Un seul fichier contient toutes vos sorties${hasBikes() ? ' et vos vélos' : ''}. Rangez-le dans OneDrive ou iCloud Drive, par exemple.</p>
    <div class="row"><button class="btn" data-act="backup">Tout sauvegarder</button><button class="btn" data-act="restore">Restaurer une sauvegarde</button></div></div>
  <h2>Installer sur l'iPhone</h2>
  <div class="box"><p class="muted small">Dans Safari, touchez le bouton Partager puis « Sur l'écran d'accueil ». L'application s'ouvre ensuite comme une application classique.</p></div>
  <p class="about"><b>Traces &amp; Trail</b>VTT, trail, course et randonnée</p>
  <p class="muted small">Version ${VERSION} · ${plural(rides().length, 'sortie')} et ${fr(plans().length)} parcours sur cet appareil. Le point de départ de chaque tracé importé est envoyé au service de géocodage d'OpenStreetMap pour trouver sa commune. Les pistes DFCI viennent de la BD TOPO de l'IGN (Licence Ouverte) : la zone des tracés ouverts lui est demandée. Une zone dessinée ou des points de passage sont envoyés au service Overpass d'OpenStreetMap pour en lire les chemins.</p>`;
}

/* ---------- Demandes d'amélioration ---------- */

async function saveAsks() { await db.setKV('asks', S.asks); scheduleSync(); }
const PAGE = { direct: 'Guidage en direct', rdv: 'Rentrer, ou aller à un point', bloque: 'Chemin bloqué', zone: 'Zone du tracé', points: 'Points de passage', passage: 'Noter un passage', segments: 'Segments', fiche: 'Fiche d\'une sortie', seance: 'Fiche d\'une sortie à pied', ht: 'Home trainer', stats: 'Statistiques', sorties: 'Sorties', velos: 'Vélos' };
function pageName() {
  if (S.help != null) return 'Aide'; if (S.note) return 'Noter ici'; if (S.picking) return 'Point de départ'; if (S.edit && !S.edit.rate && !S.edit.said) return 'Modifier le tracé';
  const t = S.tracks.find(x => x.id === S.sel); if (S.live || S.drawing || S.edit || S.segEdit) return PAGE[helpFor(t)];
  if (t) return isPlan(t) ? 'Fiche d\'un parcours' : PAGE[helpFor(t)];
  return S.tab === 'sorties' ? PAGE[helpFor(t)] : { carte: 'Carte', parcours: 'Parcours', idees: 'Idées', velos: S.editBike ? 'Fiche d\'un vélo' : 'Vélos', reglages: 'Réglages' }[S.tab];
}
const deviceName = () => { const ua = navigator.userAgent; return (/iPhone/.test(ua) ? 'iPhone' : IOS ? 'iPad' : /Mac/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : 'ordinateur') + (navigator.standalone || matchMedia('(display-mode: standalone)').matches ? ', application installée' : ', navigateur'); };
// Fenêtre posée par-dessus la page : rien de ce qui est en cours (guidage, note, tracé) n'est perdu. Un texte abandonné est gardé pour la fois suivante.
function openAsk(got) {
  const a = S.ask, d = $('#ask'); if (a.got !== got) { a.text = ''; a.shot = null; } a.got = got; a.page = pageName();
  d.innerHTML = askDialog({ ...a, device: deviceName() }); if (!d.open) d.showModal(); $('#ask-text').focus();
}
function askRead() {
  const text = $('#ask-text').value.trim(), say = m => { $('#ask-msg').textContent = m; $('#ask-text').focus(); };
  if (text.length < 5) return say('Écrivez votre demande en quelques mots.');
  if (hasSecret(text, S.settings.gh.token)) return say('Ce texte contient ce qui ressemble à une clé d\'accès. Retirez-la avant d\'enregistrer.');
  return text;
}
// Copie d'écran jointe : réduite, gardée sur l'appareil sous « shot:<demande> », puis envoyée dans captures/ du dépôt de données.
const SHOT_MAX = 900000;      // GitHub ne rend pas directement un fichier de plus de 1 Mo
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    for (let side = 2000, q = 0.85; side > 500; side *= 0.8, q -= 0.05) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      const g = cv.getContext('2d'); g.fillStyle = C.white; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
      const data = cv.toDataURL('image/jpeg', q); if (data.length < SHOT_MAX) return data;
    }
    throw new Error('image trop lourde');
  } finally { URL.revokeObjectURL(url); }
}
function shotField(msg = '') { $('#ask-shot').innerHTML = askShot(S.ask.shot, deviceName()); $('#ask-msg').textContent = msg; }
async function shotAdd(file) {
  if (!file) return;
  try { S.ask.shot = await shrink(file); if ($('#ask').open) shotField(); }
  catch (e) { if ($('#ask').open) shotField('Cette image n\'est pas lisible. Choisissez une photo ou une copie d\'écran.'); }
}
const saveShotq = () => db.setKV('shotq', S.shotq);
function shotDone(x) { S.shotq = S.shotq.filter(y => y !== x); return saveShotq(); }
const fileOf = (data, name) => { const b = atob(data.split(',')[1]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], name, { type: 'image/jpeg' }); };

async function askPut(a) {
  const at = Date.now(), id = uid();
  if (S.ask.shot) { await db.setKV('shot:' + id, S.ask.shot); S.shotq.push({ id }); await saveShotq(); a.shot = 1; S.ask.shot = null; }
  S.asks.push({ id, ref: nextRef(S.asks, at), title: titleOf(a.text), status: 'soumise', reply: '', ...a, createdAt: at, updatedAt: at });
  S.ask.text = ''; await saveAsks(); $('#ask').close(); return S.asks[S.asks.length - 1].ref;
}
async function askShare(id, text, sent) {
  const a = S.asks.find(x => x.id === id), shot = sent && a.shot && await db.getKV('shot:' + id).catch(() => null);
  const files = shot ? [fileOf(shot, a.ref + '.jpg')] : [], withImage = files.length && navigator.canShare?.({ files });
  if (sent && a.shot && !withImage) toast('L\'image ne part pas avec le message : joignez-la vous-même.');
  if (navigator.share) { try { await navigator.share({ text: text(a), ...(withImage && { files }) }); } catch (e) { if (e.name !== 'AbortError') toast('Le partage n\'a pas marché. Réessayez.'); return; } }
  else { try { await navigator.clipboard.writeText(text(a)); toast('Message copié : collez-le dans un message ou un mail.'); } catch (e) { return toast('La copie n\'a pas marché. Essayez depuis l\'iPhone.'); } }
  if (sent) { a.sentAt = a.updatedAt = Date.now(); await saveAsks(); render(); }
}

// Fiche d'aide de la page affichée ; null là où un toucher de trop ferait perdre une saisie en cours.
const helpWho = () => ({ foot: shownTypes().some(onFoot), run: shownTypes().some(k => TYPES[k].run), bike: hasBikes(), vtt: shownTypes().includes('vtt') });
function helpFor(t) {
  if (S.note) return null;
  if (S.live) return S.live.stage === 'go' ? 'direct' : S.live.free ? 'rdv' : 'bloque';
  if (S.picking) return 'boucle'; if (S.drawing) return S.drawing.key === 'zone' ? 'zone' : 'points';
  if (S.tracing) return 'tracer';
  if (S.edit) return S.edit.rate || S.edit.said ? 'passage' : 'parcours'; if (S.segEdit) return 'segments';
  if (t) return isPlan(t) ? 'parcours' : isRun(t) ? 'seance' : 'fiche';
  if (S.tab === 'sorties') return S.htOpen ? 'ht' : S.runOpen ? 'stats' : S.segList ? 'segments' : 'sorties';
  return { idees: S.step === 'loop' ? { loop: onFoot(ideaType()) ? 'mesure' : 'boucle', zone: 'zone', via: 'points' }[S.idea.how] : { create: 'tracer', from: 'parcours', pick: 'idees' }[S.step] || 'avant', parcours: 'parcours', velos: 'velos', reglages: '' }[S.tab] ?? null;
}

const BULB_BTN = `<button class="bulb" data-act="ask" aria-label="Proposer une amélioration" title="Proposer une amélioration">${$('#mapask').innerHTML}</button>`;      // la même ampoule que sur la carte
function render(fit) {
  const t = S.sel && S.tracks.find(x => x.id === S.sel);
  if (S.sel && !t) S.sel = null;
  const help = S.help != null && !S.note;
  // Une phrase est peut-être en cours de dictée : ne pas remplacer la zone de saisie.
  if (S.note && $('#note-text')) return;
  document.body.classList.toggle('noting', !!S.note);
  if (!t) S.segEdit = null;
  document.body.dataset.tab = S.tab; document.body.classList.toggle('detail', !!t); document.body.classList.toggle('picking', !help && !!(S.live || S.picking || S.drawing)); document.body.classList.toggle('live', !help && !!S.live); document.body.classList.toggle('helping', help); document.body.classList.toggle('editing', !help && !!(S.edit || S.tracing));
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-current', String(!t && b.dataset.tab === S.tab));
  $('#tabs [data-tab=velos]').hidden = !hasBikes();
  showUpdate();
  const panel = $('#panel');
  panel.innerHTML = S.note ? viewNote() : S.help === 'news' && help ? newsPage(helpWho()) : S.help === 'asks' && help ? asksPage(S.asks, { home: !S.settings.gh.owner || isHome(S.settings.gh.owner), synced: !!S.settings.gh.token }) : help ? helpHtml(S.help, helpWho()) : S.live ? viewLive() : S.picking ? viewPick() : S.drawing ? viewDraw() : S.tracing ? viewTrace() : S.edit ? viewEdit() : t ? (S.segEdit ? viewSegEdit(t) : viewDetail(t)) : S.tab === 'idees' ? viewIdeas() : S.tab === 'parcours' ? viewPlans() : S.tab === 'velos' ? viewBikes() : S.tab === 'reglages' ? viewSettings() : S.htOpen ? viewTrainer() : S.runOpen ? viewRuns() : S.segList ? viewSegments() : viewList();
  const h1 = panel.querySelector('h1'), v = helpFor(t);
  // L'aide et l'ampoule des demandes, en haut de chaque page ; pendant un guidage, de simples liens sous les gros boutons.
  const links = panel.querySelector('.live-links'), back = panel.querySelector('.back'), top = back || panel.querySelector('.ph h1') || h1;
  if (help) { if (S.help !== 'asks') panel.insertAdjacentHTML('beforeend', '<button class="btn block helpask" data-act="ask">Proposer une amélioration</button>'); }
  else if (links) links.insertAdjacentHTML('beforeend', `<button class="link" data-act="help" data-v="${v}">Aide</button><button class="link" data-act="ask">Proposer une amélioration</button>`);
  else top?.insertAdjacentHTML('afterend', `<span class="helps">${BULB_BTN}${v == null ? '' : `<button class="helpbtn" data-act="help" data-v="${v}">Aide</button>`}</span>`);
  if (fit) panel.scrollTop = 0;
  setTimeout(() => { map.invalidateSize(); drawTracks(fit); fillDfci(); fillReady(); if (help) return; if (t && !S.edit && !S.live) bindProfile(t); if (S.segEdit) segBand(t); }, 0);
}

// Nouveautés : une fois par appareil, à l'ouverture. Jamais pendant un guidage (elles attendront) ni à une toute première installation.
async function newsSeen() { if (S.settings.newsSeen === VERSION) return; S.settings.newsSeen = VERSION; await saveSettings().catch(() => {}); }
function showNews(first) {
  if (S.live || S.note || $('#ask').open) return;
  const items = first ? [] : unseen(S.settings.newsSeen, helpWho());
  if (!items.length) return newsSeen();
  const d = $('#news'); d.innerHTML = newsDialog(items, helpWho());
  d.addEventListener('close', newsSeen, { once: true }); d.showModal(); d.scrollTop = 0;      // le bouton, en bas, prend le focus
}

// Nouvelle version : un bandeau la propose, sauf pendant un guidage, une saisie ou un calcul, qu'un rechargement interromprait.
const update = { ready: false, at: 0, busy: false };
function showUpdate() {
  const busy = S.live || S.picking || S.drawing || S.tracing || S.note || S.segEdit || S.loopBusy || S.edit?.busy || S.edit?.rate || S.edit?.said, el = $('#update'), hide = !update.ready || !!busy;
  if (el.hidden !== hide) { el.hidden = hide; setTimeout(() => map.invalidateSize(), 0); }
}
async function checkUpdate() {
  if (document.hidden || update.ready || Date.now() - update.at < CHECK_MS) return;
  update.at = Date.now(); update.ready = await updateWaiting(BUILD, VERSION); showUpdate();
}
async function applyUpdate() {
  if (update.busy) return;
  update.busy = true; $('#update button').disabled = true; $('#update span').textContent = 'Mise à jour en cours…';
  await prepareUpdate().catch(() => {});
  try { await db.setKV('resume', snapshot(S, map)); }
  catch (e) { if (S.edit?.undo.length && !confirm('Votre tracé en cours ne peut pas être gardé. Mettre à jour quand même ?')) { update.busy = false; $('#update button').disabled = false; $('#update span').textContent = 'Nouvelle version disponible'; return; } }
  location.reload();
}
// Après la mise à jour, la personne retrouve la page et le tracé qu'elle avait sous les yeux.
function resume(r) {
  Object.assign(S, r.S); if (r.edit) S.edit = { ...noPart(), run: 0, ...r.edit };
  render(); setTimeout(() => map.setView(...r.view, { animate: false }), 50);
}

function openTrack(id) { S.queue = S.f.diff === 'none' ? visible().map(t => t.id) : []; S.sel = id; S.segEdit = S.segOn = null; render(true); }

/* ---------- Événements ---------- */

document.addEventListener('input', ev => { if (ev.target.id === 'ask-text') S.ask.text = ev.target.value; });
document.addEventListener('input', ev => { if (ev.target.id === 'help-q') helpFilter($('#panel'), ev.target.value); });

const ACTIONS = {
  update: () => applyUpdate(),
  import: () => $('#file').click(),
  open: el => openTrack(el.dataset.id),
  close: () => { const t = S.tracks.find(x => x.id === S.sel); S.sel = null; if (S.tab === 'carte') S.tab = isPlan(t) ? 'parcours' : 'sorties'; render(true); },
  ready: () => { S.ready = { id: S.sel }; render(); },
  ptype: el => { S.pType = el.dataset.v; render(true); },
  toideas: () => { S.tab = 'idees'; S.step = 'create'; render(true); },
  step: el => { S.step = el.dataset.v; render(true); },
  pickonly: el => { S.pickOnly = el.dataset.v; render(true); },
  ideapos: () => locate(true),
  openfrom: el => openFrom(el.dataset.id),
  trace: () => openTrace(),
  tracecancel: () => { if (closeTrace()) render(true); },
  traceundo: () => traceUndo(),
  tracehome: () => traceHome(),
  traceclear: () => { if (S.tracing.legs.length && !confirm('Effacer tous les points ?')) return; const { type, show } = S.tracing; S.tracing = { type, show, pts: [], legs: [], closed: false, busy: false, msg: '', good: null }; render(); },
  tracesave: () => saveTrace(),
  edit: () => { const t = S.tracks.find(x => x.id === S.sel); openEdit({ id: t.id }, t, t.name); },
  editloop: el => { const l = S.loops[+el.dataset.n]; S.loopSel = +el.dataset.n; openEdit({ loop: true }, l, ''); },
  rateloop: el => { const l = S.loops[+el.dataset.n]; S.loopSel = +el.dataset.n; openEdit({ loop: true }, l, ''); S.edit.rate = true; renderAt(l.pts); },
  editrate: () => { const e = S.edit; if (e.b == null) resetPart(e); e.via = []; e.seq = []; e.turned = false; e.cand = null; e.msg = ''; e.rate = true; render(); },
  rate: el => rate(el.dataset.v),
  ratealt: () => { ratePick((S.edit.alt + 1) % S.edit.alts.length); render(true); },
  rateundo: () => unrate(),
  editcancel: () => { const { pts } = S.edit; if (closeEdit()) renderAt(pts); },
  editother: () => { const e = S.edit; if (e.cand) e.tried.push(e.cand.part); return findWay(); },
  editkeep: () => { const e = S.edit, { pts, stats } = e.cand; e.undo.push({ pts: e.pts, stats: e.stats }); Object.assign(e, { pts, stats }); resetPart(e); render(); },
  editban: el => { const e = S.edit, r = ownBans(e)[+el.dataset.n], c = cumKm(e.pts); e.a = Math.max(0, r.a - 0.06); e.b = Math.min(c[c.length - 1], r.b + 0.06); e.tried = []; render(true); return findWay(); },
  editunvia: () => editBack(),
  editdone: () => { ACTIONS.editkeep(); return saveEdit(false); },
  editreset: () => { resetPart(S.edit); render(); },
  editundo: () => { Object.assign(S.edit, S.edit.undo.pop()); render(); },
  editsave: () => saveEdit(false),
  editsavenew: () => saveEdit(true),
  ftype: el => { S.f.type = el.dataset.v; render(true); },
  ffav: () => { S.f.fav = !S.f.fav; render(true); },
  frate: () => { S.f.diff = S.f.diff === 'none' ? '' : 'none'; render(true); },
  // La file reste celle de l'ouverture : la sortie qu'on vient de noter n'est déjà plus dans la liste filtrée.
  ratenext: () => { S.sel = queued(S.tracks.find(x => x.id === S.sel))[0]?.id ?? null; render(true); },
  fav: async el => { const t = S.tracks.find(x => x.id === el.dataset.id); t.fav = !t.fav; await saveTrack(t); toast(t.fav ? 'Ajoutée à vos favoris.' : 'Retirée de vos favoris.'); render(); },
  feel: async el => {
    const t = S.tracks.find(x => x.id === el.dataset.id), v = +el.dataset.v;
    t.diff = t.diff === v ? null : v; await saveTrack(t);
    toast(t.diff == null ? 'Ressenti effacé.' : `Ressenti noté : ${LEVELS[v].label.toLowerCase()}.`); render();
  },
  noask: async el => { const t = S.tracks.find(x => x.id === el.dataset.id); t.noAsk = true; await saveTrack(t); render(); },
  resetf: () => { S.f = { ...NO_FILTER, sort: S.f.sort }; render(true); },
  live: () => { const t = S.tracks.find(x => x.id === S.sel); liveStart(t); },
  blocked: () => liveStart(null),
  elsewhere: () => liveStart(null, null, true),
  liveblock: () => liveBlock(),
  livestop: () => { if (S.live.stage === 'go' && !S.live.done && !confirm('Arrêter le guidage ?')) return; liveStop(); },
  liveback: () => { const l = S.live; if (l.block.cold) return liveStop(); l.stage = 'go'; l.block = null; l.free = false; l.goal = null; render(true); },
  liveretry: () => liveRoutes(),
livegoal: el => { const b = S.live.block, v = el.dataset.v; if (v === b.goal) return; b.goal = v; b.touched = false; liveRoutes(); },
  livemove: () => livePick(),
  livepickok: () => { const l = S.live; l.was = null; if (!l.block) { l.goal = 'point'; l.stage = 'block'; return liveBlock(null, true); } l.stage = 'block'; l.block.goal = 'point'; l.block.touched = false; liveRoutes(); },
  livepickback: () => {
    const l = S.live, b = l.block; l.dest = l.was || null; l.was = null;
    if (!b) return l.alone ? liveStop() : (l.stage = 'go', render(true));
    if (b.goal === 'point' && !l.dest) b.goal = b.canJoin ? 'join' : 'home'; l.stage = 'block'; liveRoutes();
  },
  livesend: () => liveSend(),
  liveelse: () => { const l = S.live; if (!l.pos) return toast('Position pas encore trouvée, un instant…'); l.free = true; l.goal = null; liveBlock(); },
  liveon: () => { S.settings.liveOn = !S.settings.liveOn; saveSettings(); liveAwake(); render(); },
  livemore: () => { const l = S.live; l.rest = false; l.join = null; liveWake(); render(true); },
  liveother: () => liveOn((S.live.nth + 1) % S.live.near.length),
  livewide: () => { const b = S.live.block; b.wide = true; b.touched = false; liveRoutes(); },
  liveturn: () => { const b = S.live.block; b.n = (b.n + 1) % b.turns.length; liveRoutes(); },
  livepick: el => { const b = S.live.block; b.pick = el.dataset.k; b.touched = true; render(); },
  livewhy: el => { const b = S.live.block; b.why = b.why === el.dataset.v ? '' : el.dataset.v; render(); },
  livetake: () => liveTake(),
  livesound: () => { const l = S.live; l.sound = !l.sound; if (l.sound) say('Voix activée.'); else globalThis.speechSynthesis?.cancel(); render(); },
  liveshare: () => sendGarmin(S.live),
  garminsend: () => sendGarmin(S.tracks.find(t => t.id === S.sel)),
  garminfile: () => garminFile(),
  garminclose: () => $('#garmin-send').close(),
  locate: () => S.live ? liveCenter() : S.picking ? pickLocate() : S.drawing ? drawLocate() : S.tracing ? traceLocate() : locate(),
  draw: () => openDraw(),
  drawok: () => closeDraw(true),
  drawcancel: () => closeDraw(false),
  drawundo: () => { S.drawing.pts.pop(); render(); },
  drawclear: () => { S.drawing.pts = []; render(); },
  pick: () => openPick(),
  pickok: () => closePick(true),
  pickcancel: () => closePick(false),
  share: () => shareTrack(S.tracks.find(t => t.id === S.sel)),
  dl: () => { const f = gpxFile(S.tracks.find(t => t.id === S.sel)); download(f, f.name); },
  del: async () => {
    const t = S.tracks.find(x => x.id === S.sel);
    if (!confirm(`Supprimer « ${t.name} » ? Cette suppression est définitive.`)) return;
    S.tracks = S.tracks.filter(x => x !== t); S.settings.tombs[t.id] = Date.now();
    await db.delTrack(t.id); await saveSettings(); scheduleSync(); S.sel = null; render(true);
  },
  sport: async el => {
    const v = el.dataset.v, had = mySports(), sports = had.includes(v) ? had.filter(k => k !== v) : [...had, v];
    if (!sports.length) return toast('Gardez au moins un sport.');
    if (!shownTypes().includes(S.idea.type)) S.idea.type = '';
    await saveProfil({ sports }); render();
  },
  ask: () => openAsk(false),
  askgot: () => openAsk(true),
  askclose: () => $('#ask').close(),
  asksave: async () => { const text = askRead(); if (!text) return; const ref = await askPut({ text, page: S.ask.page, version: VERSION, device: deviceName() }); toast(`Demande ${ref} enregistrée.`); if (S.help === 'asks' || (S.help == null && S.tab === 'reglages')) render(); },
  askadd: async () => {
    const text = askRead(); if (!text) return;
    const m = readShared(text), from = $('#ask-from').value.trim();
    if (!m) { $('#ask-msg').textContent = 'Ce message n\'est pas lisible. Copiez-le en entier.'; return; }
    if (m.kind === 'reply') {
      const a = S.asks.find(x => x.ref === m.ref && !x.d && !x.from); if (!a) { $('#ask-msg').textContent = `La demande ${m.ref} n'est pas sur cet appareil.`; return; }
      Object.assign(a, { status: m.status, reply: m.reply, updatedAt: Date.now() }); S.ask.text = ''; await saveAsks(); $('#ask').close(); toast(`Réponse ajoutée à la demande ${m.ref}.`);
    } else {
      if (m.extRef && S.asks.some(x => !x.d && x.extRef === m.extRef && x.text === m.text)) { $('#ask-msg').textContent = 'Cette demande est déjà dans la liste.'; return; }
      const { kind, ...more } = m; toast(`Demande reçue, gardée sous la référence ${await askPut({ ...more, from: from || 'un proche' })}.`);
    }
    render();
  },
  asks: () => { if ($('#ask').open) $('#ask').close(); ACTIONS.help({ dataset: { v: 'asks' } }); },
  asksend: el => askShare(el.dataset.id, askText, true),
  askreply: el => askShare(el.dataset.id, replyText),
  askdel: async el => { const k = S.asks.findIndex(a => a.id === el.dataset.id), a = S.asks[k]; if (!confirm(`Retirer la demande ${a.ref} ?`)) return; S.asks[k] = { id: a.id, ref: a.ref, d: 1, createdAt: a.createdAt, updatedAt: Date.now() }; if (a.shot) { S.shotq = [...S.shotq.filter(x => x.id !== a.id), { id: a.id, d: 1 }]; await saveShotq(); await db.setKV('shot:' + a.id, null); } await saveAsks(); render(); },
  askpick: () => $('#ask-file').click(),
  askunshot: () => { S.ask.shot = null; shotField(); },
  askshot: async el => {
    const a = S.asks.find(x => x.id === el.dataset.id), g = S.settings.gh; el.disabled = true; el.textContent = 'Ouverture…';
    let data = await db.getKV('shot:' + a.id).catch(() => null);
    if (!data && g.token) { data = await getShot(g, a.id).catch(() => null); if (data) db.setKV('shot:' + a.id, data).catch(() => {}); }
    if (!data) { el.disabled = false; el.textContent = 'Voir l\'image'; return toast('Image introuvable. Elle est peut-être encore sur l\'appareil où la demande a été écrite.'); }
    const img = new Image(); img.src = data; img.alt = `Image jointe à la demande ${a.ref}`; img.className = 'ask-shot'; el.replaceWith(img);
  },
  newsclose: () => $('#news').close(),
  help: el => { if ($('#news').open) $('#news').close(); if (S.help == null) S.helpTop = $('#panel').scrollTop; S.help = el.dataset.v; render(); $('#panel').scrollTop = 0; },
  helpclose: () => { S.help = null; render(); $('#panel').scrollTop = S.helpTop || 0; },
  helpgo: el => {
    S.help = null;
    // Un guidage ou une modification en cours n'est pas abandonné pour autant : on y revient simplement.
    if (S.live || S.edit || S.picking || S.drawing || S.tracing || S.segEdit) return render();
    Object.assign(S, { sel: null, tab: el.dataset.v, runOpen: false, htOpen: false, segList: false, editBike: null }); render(true);
  },
  askfit: el => { S.idea.fit = el.dataset.v; render(); },
  sportsok: async () => { await saveProfil({ seen: true }); render(true); },
  kind: async el => { const t = S.tracks.find(x => x.id === el.dataset.id), v = el.dataset.v; t.kind = t.kind === v ? null : v; await saveTrack(t); render(); },
  runs: () => { S.runOpen = true; render(true); },
  runback: () => { S.runOpen = false; render(true); },
  runsport: el => { S.runSport = el.dataset.v; render(); },
  runview: el => { S.runView = el.dataset.v; render(); },
  ht: () => { S.tab = 'sorties'; S.sel = S.editBike = null; S.segList = false; S.htOpen = true; S.htMax = 20; render(true); },
  htback: () => { S.htOpen = false; render(true); },
  htview: el => { S.htView = el.dataset.v; S.htYear = ''; S.htMax = 20; render(); },
  htmore: () => { S.htMax += 40; render(); },
  htbike: () => { S.htOpen = false; S.tab = 'velos'; S.editBike = 'new'; S.newBikeType = 'ht'; render(true); },
  segs: async () => { S.segList = true; S.segOn = null; render(true); for (const s of segsOf()) await guessWay(s); },
  segback: () => { S.segList = false; render(true); },
  segnew: () => { S.segEdit = { a: 0, b: 0, hasA: false, hasB: false, next: 'a', name: '', v: ['', ''], q: { level: null, tags: [], way: '' } }; renderAt(S.tracks.find(t => t.id === S.sel).pts); },
  segcancel: () => { S.segEdit = null; renderAt(S.tracks.find(t => t.id === S.sel).pts); },
  // Avis d'un sens : sur un segment enregistré, ou sur celui en cours de choix (sans id).
  segway: async el => {
    const n = +el.dataset.n, v = el.dataset.v;
    if (!el.dataset.id) { S.segEdit.touched = true; S.segEdit.v[n] = v; $('#seg-ways').innerHTML = segEditWays(); return; }
    const s = S.segs.find(x => x.id === el.dataset.id), next = { fwd: markOf(s, false), back: markOf(s, true) };
    next[waysOf(s.pts)[n].back ? 'back' : 'fwd'] = v;
    Object.assign(s, next, { updatedAt: Date.now() }); s.mark = mainMark(s); await saveSegs(); render();
  },
  segadd: el => { const e = S.segEdit, k = el.dataset.k; e.add = e.add === k ? null : k; e.msg = e.joined = ''; render(); },
  segcut: el => { const e = S.segEdit; const k = el.dataset.k; delete e.ext[k]; if (e.was?.[k] != null) e[k] = k === 'a' ? Math.min(e.was.a, e.b) : Math.max(e.was.b, e.a); if (e.b - e.a < 0.01) { e.hasB = false; e.next = e.ext.b ? 'a' : 'b'; } e.msg = e.joined = ''; render(); },
  segban: async el => {
    if (!el.dataset.id) { S.segEdit.touched = true; S.segEdit.v = ['avoid', 'avoid']; $('#seg-ways').innerHTML = segEditWays(); return; }
    const s = S.segs.find(x => x.id === el.dataset.id);
    Object.assign(s, { fwd: 'avoid', back: 'avoid', mark: 'avoid', updatedAt: Date.now() }); await saveSegs(); render();
  },
  segwhy: async el => {
    const { id, v } = el.dataset;
    if (!id) { S.segEdit.why = S.segEdit.why === v ? '' : v; $('#seg-ways').innerHTML = segEditWays(); return; }
    const s = S.segs.find(x => x.id === id); s.why = whyOf(s) === v ? '' : v; s.updatedAt = Date.now(); await saveSegs(); render();
  },
  segqual: async el => {
    const { id, k } = el.dataset, v = k === 'level' ? +el.dataset.v : el.dataset.v;
    if (!id) { toggleQuality(S.segEdit.q, k, v); $('#seg-quals').innerHTML = qualHtml(S.segEdit.q, ''); return; }
    const s = S.segs.find(x => x.id === id); toggleQuality(s, k, v); s.updatedAt = Date.now(); await saveSegs(); render();
  },
  segopen: el => { S.segOpen = S.segOpen === el.dataset.id ? null : el.dataset.id; render(); },
  segsave: async () => {
    const e = S.segEdit, t = S.tracks.find(x => x.id === S.sel), pts = segRange(), now = Date.now();
    if (e.busy) return toast('Calcul en cours, un instant…');
    if (!e.hasA) return toast('Touchez d\'abord sur la carte le début du segment.');
    if (!e.hasB && !e.ext?.a) return toast('Touchez sur la carte la fin du segment.');
    if (pathKm(pts) < 0.05) return toast('Ce segment est trop court : écartez le début et la fin.');
    if (!e.v[0] && !e.v[1] && e.q.level == null && !e.q.tags.length && !e.q.way) return toast('Donnez un avis ou un qualificatif.');
    const dir = {}; waysOf(pts).forEach((w, n) => { dir[w.back ? 'back' : 'fwd'] = e.v[n]; });
    const s = { id: uid(), name: e.name.trim() || (e.b - e.a < 0.05 ? `${t.name}, autre chemin au km ${fr(e.a, 1)}` : `${t.name}, km ${fr(e.a, 1)} à ${fr(e.b, 1)}`), ...dir, mark: mainMark(dir), ...(isForbidden(dir) ? { why: e.why || '' } : {}), ...e.q, type: t.type, trackId: t.id, pts, km: +pathKm(pts).toFixed(2), dplus: climb(pts), createdAt: now, updatedAt: now };
    S.segs.push(s); S.segEdit = null; if (e.note) { endNote(e.note); await saveNotes(); } await saveSegs(); guessWay(s); toast('Segment enregistré.'); render(true);
  },
  segshow: el => {
    const s = S.segs.find(x => x.id === el.dataset.id); S.segFit = s.id;
    if (S.sel) { S.segOn = { id: s.id, on: S.sel }; render(); $('#panel').scrollTop = 0; return; }
    if (S.tracks.some(t => t.id === s.trackId)) { openTrack(s.trackId); S.segOn = { id: s.id, on: S.sel }; } else { S.segList = false; S.tab = 'carte'; render(); }
  },
  segdel: async el => {
    const k = S.segs.findIndex(x => x.id === el.dataset.id);
    if (!confirm(`Retirer le segment « ${S.segs[k].name} » ? La sortie n'est pas modifiée.`)) return;
    S.segs[k] = { id: S.segs[k].id, d: 1, updatedAt: Date.now() }; await saveSegs(); render();
  },
  note: () => {
    if (S.note) return;
    S.note = { at: Date.now(), pos: null, acc: null, text: '', set: {}, gps: 'Recherche de votre position…', bad: false, wait: false };
    render(true); $('#note-text').focus(); noteGps();          // le clavier ne s'ouvre que si la zone est choisie dès le toucher
  },
  noteretry: () => noteGps(),
  notecancel: () => { if ((S.note.text.trim() || Object.keys(S.note.set).length) && !confirm('Abandonner cette note ?')) return; noteStop(); S.note = null; $('#panel').innerHTML = ''; render(true); },
  notesave: () => saveNote(),
  noteset: el => {
    const { k } = el.dataset, q = noteQ(), v = k === 'level' ? +el.dataset.v : el.dataset.v;
    if (k === 'tags') S.note.set.tags = q.tags?.includes(v) ? q.tags.filter(x => x !== v) : [...(q.tags || []), v];
    else S.note.set[k] = q[k] === v && k !== 'up' && k !== 'down' ? null : v;
    $('#note-btns').innerHTML = noteButtons();
  },
  noteplace: el => {
    const n = S.notes.find(x => x.id === el.dataset.id), t = S.tracks.find(x => x.id === el.dataset.t), { a, b } = spanAt(t.pts, kmNear(t.pts, cumKm(t.pts), n.pos).km);
    S.sel = t.id; S.segEdit = { a, b, hasA: true, hasB: true, next: 'a', name: '', v: ['', ''], q: { level: n.q.level ?? null, tags: [...(n.q.tags || [])], way: n.q.way || '' }, why: reasonIn(n.text), note: n.id };
    render(true); setTimeout(() => map.fitBounds(L.latLngBounds(segRange().map(p => [p[0], p[1]])), { padding: [40, 40], maxZoom: 17 }), 50);
  },
  noteseg: async el => {
    const n = S.notes.find(x => x.id === el.dataset.id), s = S.segs.find(x => x.id === el.dataset.s), v = votes(n.q, s.pts), dir = { fwd: markOf(s, false), back: markOf(s, true) };
    waysOf(s.pts).forEach((w, i) => { if (v[i]) dir[w.back ? 'back' : 'fwd'] = v[i]; });
    Object.assign(s, dir, { updatedAt: Date.now() }); s.mark = mainMark(s);
    if (isForbidden(s) && reasonIn(n.text)) s.why = reasonIn(n.text);
    if (n.q.level != null) s.level = n.q.level;
    if (n.q.tags?.length) s.tags = [...new Set([...(s.tags || []), ...n.q.tags])];
    if (n.q.way) { s.way = n.q.way; s.wayAuto = false; }
    endNote(n.id); await saveSegs(); await saveNotes(); toast(`Segment « ${s.name} » complété.`); render();
  },
  bare: () => { if (S.tracing) { S.tracing.show = !S.tracing.show; return drawTracks(); } S.settings.bare = !bare(); S.bareOnce = false; saveSettings(); drawTracks(); },
  noteshow: el => { const n = S.notes.find(x => x.id === el.dataset.id); S.bareOnce = true; S.tab = 'carte'; S.mapOf = 'sorties'; S.loopMap = false; render(); setTimeout(() => { map.setView(n.pos, 16); L.popup().setLatLng(n.pos).setContent(esc(noteWords(n.q) || n.text)).openOn(map); }, 50); },
  notedel: async el => { if (!confirm('Effacer cette note ?')) return; endNote(el.dataset.id); await saveNotes(); render(); },
  loops: () => { S.loopFavs = favsForLoops(); return genLoops(); },
  showloop: el => { S.loopSel = +el.dataset.n; if (innerWidth < 900) { S.tab = 'carte'; S.loopMap = true; } render(true); },
  saveloop: el => saveLoop(+el.dataset.n),
  newbike: el => { S.newBikeType = el.dataset.type || 'vtt'; S.editBike = 'new'; S.tab = 'velos'; S.sel = null; render(true); },
  fillbike: async el => {
    const type = el.dataset.type, b = S.bikes.find(x => x.id === (el.dataset.id || defBike(type))), list = b ? bikeless(type, b) : [];
    if (!list.length || !confirm(`Attribuer « ${b.name} » à ${list.length} sortie${list.length > 1 ? 's' : ''} ${TYPES[type].label} sans vélo (${fr(sumKm(list))} km) ? Les sorties qui ont déjà un vélo ne changent pas.`)) return;
    for (const t of list) { t.bikeId = b.id; await saveTrack(t); }
    toast(`« ${b.name} » attribué à ${list.length} sortie${list.length > 1 ? 's' : ''}.`); render();
  },
  trimbike: async () => {
    const b = S.bikes.find(x => x.id === S.editBike), { out } = bikeTotals(b);
    if (!out.length || !confirm(`Enlever « ${b.name} » de ${plural(out.length, 'sortie')} hors dates ? Les sorties restent dans la bibliothèque, sans vélo.`)) return;
    for (const t of out) { t.bikeId = null; await saveTrack(t); }
    toast(`« ${b.name} » retiré de ${plural(out.length, 'sortie')}.`); render();
  },
  offbike: async el => { const t = S.tracks.find(x => x.id === el.dataset.id); t.bikeId = null; await saveTrack(t); toast('Vélo retiré de cette sortie.'); render(); },
  bikeall: () => { S.bikeAll = true; render(); },
  editbike: el => { S.editBike = el.dataset.id; S.bikeAll = false; render(); },
  closebike: () => { S.editBike = null; render(); },
  savebike: async () => {
    const data = {}; for (const el of document.querySelectorAll('[data-b]')) data[el.dataset.b] = el.value.trim();
    if (!data.name) return toast('Donnez un nom à ce vélo.');
    let msg = 'Vélo enregistré.';
    data.ht = data.type === 'ht'; if (data.ht) data.type = 'route';
    if (S.editBike === 'new') {
      const b = { id: uid(), maint: [], ...data }; S.bikes.push(b);
      // Premier vélo de cette pratique : il devient le vélo par défaut.
      if (b.ht) { if (!S.settings.defaults.ht) { S.settings.defaults.ht = b.id; msg = 'Vélo enregistré, vos séances de home trainer lui sont comptées.'; } }
      else if (!defBike(b.type)) { S.settings.defaults[b.type] = b.id; msg = `Vélo enregistré, par défaut en ${TYPES[b.type].label}.`; }
    } else {
      const b = S.bikes.find(x => x.id === S.editBike);
      if ((b.type !== data.type || data.ht) && S.settings.defaults[b.type] === b.id) delete S.settings.defaults[b.type];
      Object.assign(b, data);
      if (b.ht && !S.settings.defaults.ht) S.settings.defaults.ht = b.id;
    }
    await saveBikes(); S.editBike = null; toast(msg); render();
  },
  delbike: async () => {
    const b = S.bikes.find(x => x.id === S.editBike);
    if (!confirm(`Supprimer la fiche « ${b.name} » ? Les sorties restent, sans vélo associé.`)) return;
    S.bikes = S.bikes.filter(x => x !== b);
    for (const k in S.settings.defaults) if (S.settings.defaults[k] === b.id) delete S.settings.defaults[k];
    for (const t of S.tracks) if (t.bikeId === b.id) { t.bikeId = null; await saveTrack(t); }
    await saveBikes(); S.editBike = null; render();
  },
  addmaint: async () => {
    const b = S.bikes.find(x => x.id === S.editBike), label = $('#m-label').value.trim(), date = $('#m-date').value;
    if (!label || !date) return toast('Indiquez l\'intervention et sa date.');
    (b.maint ||= []).push({ id: uid(), label, date }); await saveBikes(); render();
  },
  delmaint: async el => { const b = S.bikes.find(x => x.id === S.editBike); b.maint = b.maint.filter(m => m.id !== el.dataset.id); await saveBikes(); render(); },
  garmin: () => fetchGarmin(),
  sync: () => doSync(false),
  backup,
  restore: () => $('#restore').click(),
};

document.addEventListener('click', e => {
  if (e.target.id === 'news') return e.target.close();      // toucher à côté de la fenêtre
  const tab = e.target.closest('#tabs button');
  if (tab) {
    // Carte ouverte depuis Idées : on y retrouve les boucles proposées. Depuis une autre rubrique : toutes les sorties.
    if (S.live) { if (!confirm('Arrêter le guidage ?')) return; liveStop(); }
    if (S.edit && !closeEdit()) return;
    if (S.tracing && !closeTrace()) return;
    S.drawing = null; if (tab.dataset.tab === 'idees' && S.tab === 'idees' && !S.sel) S.step = '';      // retoucher « Idées » ramène aux trois choix
    if (S.tab !== 'carte') { S.loopMap = S.tab === 'idees'; S.mapOf = S.tab; }
    S.tab = tab.dataset.tab; S.help = null; S.sel = null; S.editBike = null; S.segList = S.htOpen = S.runOpen = S.bareOnce = false; map.closePopup(); return render(true);
  }
  if (e.target.id === 'live-car') { const l = S.live; l.car = e.target.checked; return l.dest ? liveDest(l.dest.at || l.dest.p) : render(); }
  if (e.target.id === 'live-keep') { S.live.block.keep = e.target.checked; return render(); }
  const el = e.target.closest('[data-act]'), card = e.target.closest('[data-seg]');
  if (card && !['segshow', 'segdel'].includes(el?.dataset.act)) pickSeg(card.dataset.seg);
  if (el && ACTIONS[el.dataset.act]) ACTIONS[el.dataset.act](el);
});

// Image collée dans la fenêtre des demandes.
document.addEventListener('paste', ev => {
  const f = $('#ask').open && [...(ev.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { ev.preventDefault(); shotAdd(f); }
});

// Curseurs et nom du segment en cours de choix : la carte et le profil suivent sans tout redessiner.
document.addEventListener('input', ev => {
  const k = ev.target.dataset.se, e = S.segEdit; if (!k || !e) return;
  if (k === 'name') { e.name = ev.target.value; return; }
  e[k] = +ev.target.value; e.hasA = true; e.from = null; if (k === 'b') e.hasB = true; let cut = e.ext?.[k] ? [k] : [];
  if (e.b < e.a) { const o = k === 'a' ? 'b' : 'a'; e[o] = e[k]; $('#se-' + o).value = e[k]; cut = ['a', 'b']; }
  if (cut.some(x => e.ext?.[x])) { for (const x of cut) delete e.ext[x]; e.joined = ''; $('#seg-paths').innerHTML = segPaths(); toast('Le chemin ajouté est retiré, car la portion a changé.'); }
  $('#seg-info').innerHTML = segInfo(); $('#seg-ways').innerHTML = segEditWays(); segBand(S.tracks.find(t => t.id === S.sel)); drawSegEdit();
});

document.addEventListener('input', ev => { if (ev.target.id === 'note-text' && S.note) { S.note.text = ev.target.value; $('#note-btns').innerHTML = noteButtons(); } });

// Curseurs de la portion à changer dans un parcours.
document.addEventListener('input', ev => {
  const k = ev.target.dataset.ed, e = S.edit; if (!k || !e || e.b == null) return;
  const v = +ev.target.value, end = +ev.target.max;
  e[k] = k === 'a' ? Math.min(v, e.b - 0.06) : Math.max(v, e.a + 0.06);
  e[k] = Math.max(0, Math.min(end, e[k])); trackLayer.clearLayers(); drawEdit();
  if (e.rate) $('#ed-rate').innerHTML = rateHtml(e);
});

// « Préciser cet avis » reste ouvert quand la page est redessinée après un choix.
document.addEventListener('toggle', ev => { if (ev.target.matches?.('.wishes')) S.wishOpen = ev.target.open; if (ev.target.matches?.('.rate-more') && S.edit?.said) S.edit.said.open = ev.target.open; }, true);

// Graphiques du home trainer : la période survolée, touchée ou choisie au clavier affiche sa valeur.
for (const ev of ['pointerover', 'click', 'focusin']) document.addEventListener(ev, e => {
  const h = e.target.closest?.('.hit'); if (h) h.closest('figure').querySelector('.tipline').textContent = h.dataset.tip;
});

document.addEventListener('change', async e => {
  const el = e.target, d = el.dataset;
  if (S.tracing && d.i) { if (d.i === 'type') { S.tracing.type = S.idea.type = el.value; if (!onFoot(el.value)) S.idea.fit ||= 'usual'; } else { S.idea[d.i] = +el.value || 2; S.idea.fit = ''; } return render(); }
  if (el.id === 'file') { const files = [...el.files]; el.value = ''; return importFiles(files); }
  if (el.id === 'ask-file') return shotAdd(el.files[0]);
  if (el.id === 'restore') { const f = el.files[0]; el.value = ''; return f && restore(f); }
  if (d.hty != null) { S.htYear = el.value; S.htMax = 20; return render(); }
  if (d.runkind != null) { S.runKind = el.value; return render(); }
  if (d.fcmax != null) { const v = +el.value; if (el.value && !(v >= 120 && v <= 230)) return toast('Indiquez une valeur entre 120 et 230.'); await saveProfil({ fcMax: v || null }); return render(); }
  if (d.f) { setFilter(d.f, el.value); render(true); if (d.f === 'near' && el.value) locate(true); return; }
  if (d.i === 'start' && el.value === 'pick' && isPhone()) return openPick();
  if (d.i === 'how') { S.idea.how = el.value; S.idea.start = el.value === 'loop' ? 'pos' : 'auto'; S.loops = null; S.loopMsg = ''; render(); return; }
  // Valeur écrite par la personne : le dénivelé rempli d'avance ne s'impose plus.
  if (/^(dur|km|dp)$/.test(d.i) && onFoot(ideaType())) { if (S.idea.fit && d.i !== 'dp') S.idea.dp = ''; S.idea.fit = ''; }
  if (d.i) { S.idea[d.i] = el.type === 'checkbox' ? el.checked : el.value; if (d.i === 'mode' || d.i === 'type' || d.i === 'start' || d.i === 'net' || d.i === 'around' || d.i === 'dir' || d.i === 'up' || d.i === 'extend' || (onFoot(ideaType()) && /^(dur|km|dp)$/.test(d.i))) render(); return; }
  if (d.rd) { S.ready[d.rd] = d.rd === 'hour' ? +el.value : el.value; return fillReady(); }
  if (d.flat != null) { S.settings.flat = +el.value; await saveSettings(); return render(); }
  if (d.s) { S.settings[d.s] = el.value.trim(); return saveSettings(); }
  if (d.g) { S.settings.gh[d.g] = el.value.trim(); return saveSettings(); }
  if (d.bend != null) { const b = S.bikes.find(x => x.id === S.editBike); b.to = el.checked ? new Date().toISOString().slice(0, 10) : ''; await saveBikes(); return render(); }
  if (d.bp) {
    // Sans tout redessiner : la date peut être encore en cours de saisie.
    const b = S.bikes.find(x => x.id === S.editBike);
    if (el.value && el.value < '1980') return;
    b[d.bp] = el.value;
    const k = bikeTotals(b); $('#bike-stats').innerHTML = bikeStats(k); $('#bp-info').innerHTML = periodInfo(b, k); $('#bike-rides').innerHTML = ridesHtml(k);
    return saveBikes();
  }
  if (d.def) { if (el.value) S.settings.defaults[d.def] = el.value; else delete S.settings.defaults[d.def]; await saveBikes(); return render(); }
  if (d.d) {
    const t = S.tracks.find(x => x.id === S.sel); if (!t) return;
    let v = el.value;
    if (d.d === 'bikeId') v = v || null;
    if (d.d === 'name' || d.d === 'sector') { v = v.trim(); if (!v) { el.value = t[d.d]; return; } }
    // Changement de type : le vélo par défaut suit, un vélo choisi à la main reste.
    if (d.d === 'type') { t.typeSure = true; if (!TYPES[v].bike || !t.bikeId || t.bikeId === defBike(t.type)) t.bikeId = defBike(v, t.date); }
    t[d.d] = v;
    await saveTrack(t);
    if (d.d === 'type') { const own = segsOf().filter(s => s.trackId === t.id); for (const s of own) { s.type = v; s.updatedAt = Date.now(); } if (own.length) await saveSegs(); }
    if (d.d !== 'notes' && d.d !== 'name') render(); else drawTracks();
  }
});

// Glisser-déposer de fichiers GPX sur la page (ordinateur).
let dragDepth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging'); if (e.dataTransfer?.files?.length) importFiles([...e.dataTransfer.files]); });

/* ---------- Démarrage ---------- */

(async function start() {
  let first = false;
  try {
    S.tracks = await db.allTracks();
    S.bikes = (await db.getKV('bikes')) || [];
    S.segs = (await db.getKV('segs')) || [];
    S.notes = (await db.getKV('notes')) || [];
    S.massifs = (await db.getKV('massifs')) || null;
    S.asks = (await db.getKV('asks')) || []; S.shotq = (await db.getKV('shotq')) || [];
    const ht = await db.getKV('ht'); if (ht) { S.ht = ht.list; S.htSha = ht.sha; }
    const s = await db.getKV('settings'); if (s) S.settings = { ...S.settings, ...s, gh: { ...S.settings.gh, ...(s.gh || {}) } };
    first = !s && !S.tracks.length;
  } catch (e) { toast('Le stockage local est indisponible (navigation privée ?). Vos sorties ne seront pas conservées.'); }
  initMap(); render(true);
  loadRegions().then(() => { if (S.tab === 'sorties' && !S.sel) render(); }).catch(e => console.warn('Contours des régions indisponibles', e));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  const back = await db.getKV('resume').catch(() => null); if (back) { db.setKV('resume', null).catch(() => {}); if (fresh(back)) resume(back); }
  const live = await db.getKV('live').catch(() => null);
  if (live?.pts?.length > 1 && TYPES[live.type] && Date.now() - live.at < KEEP_MS) { liveStart(live, live); toast('Guidage repris.'); }
  showNews(first);
  if (S.settings.gh.token && navigator.onLine) doSync(true);
  setTimeout(checkUpdate, 3000); setInterval(checkUpdate, 60000); document.addEventListener('visibilitychange', checkUpdate); addEventListener('focus', checkUpdate);
  addEventListener('online', scheduleSync);                  // retour du réseau : les notes prises en forêt partent
})();

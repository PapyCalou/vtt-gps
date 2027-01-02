// Feu vert avant de partir : météo pendant la sortie, coucher du soleil et accès aux massifs. Calculs seuls : l'écran est dans app.js.
// Les heures sont celles du lieu de départ, sans fuseau : « 2027-07-01T09:00 » est lu comme s'il était en temps universel, des deux côtés.

import { resample } from './segments.js';

const API = 'https://api.open-meteo.com/v1/forecast', H = 3600e3;
const HOURLY = 'temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m';
export const FRESH = 3600e3;                 // une météo de moins d'une heure n'est pas redemandée
export const DAYS = 3;                       // aujourd'hui, demain, après-demain : au-delà, la prévision fine n'existe plus
export const OFFICIAL = 'https://www.risque-prevention-incendie.fr/13';

const at = s => Date.parse(s.slice(0, 16) + ':00Z'), pad = n => String(n).padStart(2, '0');
/** Heure de l'appareil, écrite comme celles de la météo. */
export const localIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const addDays = (day, n) => new Date(at(day + 'T12:00') + n * 24 * H).toISOString().slice(0, 10);
export const clock = s => { const [h, m] = s.slice(11, 16).split(':'); return `${+h} h${m === '00' ? '' : ' ' + m}`; };

/** Lieu envoyé à la météo : le départ arrondi à environ 1 km, jamais le tracé. */
export const placeKey = p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
export async function fetchWeather(key) {
  const [lat, lon] = key.split(','), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(`${API}?latitude=${lat}&longitude=${lon}&hourly=${HOURLY}&daily=sunrise,sunset&timezone=auto&past_days=3&forecast_days=${DAYS}`, { signal: ctl.signal });
    if (!r.ok) throw new Error('météo ' + r.status);
    const w = await r.json(); if (!w.hourly?.time?.length || !w.daily?.sunset) throw new Error('météo incomplète');
    return { at: Date.now(), hourly: w.hourly, daily: w.daily };
  } finally { clearTimeout(timer); }
}

/** Départ proposé : la prochaine heure pleine si la sortie finit une heure avant la nuit, sinon demain à 9 h. */
export function defaultStart(now, sec, w) {
  const day = now.slice(0, 10), h = +now.slice(11, 13) + 1, i = w ? w.daily.time.indexOf(day) : -1, dark = i >= 0 ? at(w.daily.sunset[i]) : at(day + 'T18:00');
  return h >= 7 && h < 21 && at(`${day}T${pad(h)}:00`) + sec * 1000 <= dark - H ? { day, hour: h } : { day: addDays(day, 1), hour: 9 };
}

const nums = a => a.filter(Number.isFinite), max = a => (a.length ? Math.max(...a) : null), min = a => (a.length ? Math.min(...a) : null);
/** Météo entre le départ et l'arrivée, ou null si la prévision ne couvre pas toute la sortie. Pluie et rafales portent sur l'heure écoulée : la première heure ne compte pas pour elles. */
export function during(w, start, sec) {
  const t = w.hourly.time.map(at), a = at(start), b = a + sec * 1000; let i = t.findLastIndex(x => x <= a), j = t.findIndex(x => x >= b);
  if (i < 0 || j < 0) return null;
  if (j === i) j = Math.min(t.length - 1, i + 1);
  const all = k => nums((w.hourly[k] || []).slice(i, j + 1)), past = k => nums((w.hourly[k] || []).slice(i + 1, j + 1)), rain = past('precipitation');
  const temps = all('temperature_2m'), gusts = past('wind_gusts_10m'), winds = all('wind_speed_10m');
  if (!temps.length || !winds.length || !rain.length || !gusts.length) return null;
  const before = nums((w.hourly.precipitation || []).slice(Math.max(0, i - 47), i + 1));
  const d = w.daily.time.indexOf(start.slice(0, 10));
  return { tmin: min(temps), tmax: max(temps), fmin: min(all('apparent_temperature')), fmax: max(all('apparent_temperature')), rain: rain.reduce((s, x) => s + x, 0), prob: max(past('precipitation_probability')),
    gust: max(gusts), wind: max(winds), storm: all('weather_code').some(c => c >= 95), before: before.reduce((s, x) => s + x, 0), sunrise: d < 0 ? null : w.daily.sunrise[d], sunset: d < 0 ? null : w.daily.sunset[d], i, j, end: new Date(b).toISOString().slice(0, 16) };
}

/** Vent de face, de -1 (dans le dos) à 1 (de face), sur la première et la seconde moitié du parcours, avec le vent prévu à chaque heure. */
export function headwind(pts, w, k) {
  const rs = resample(pts, 200), total = rs.reduce((s, r) => s + r[4], 0), sum = [0, 0], len = [0, 0]; let done = 0;
  for (const [, , dx, dy, m] of rs) {
    const f = done / total, n = f < 0.5 ? 0 : 1, a = w.hourly.wind_direction_10m?.[Math.round(k.i + f * (k.j - k.i))]; done += m;
    if (!Number.isFinite(a)) return null;
    sum[n] += (dx * Math.sin(a * Math.PI / 180) + dy * Math.cos(a * Math.PI / 180)) * m; len[n] += m;
  }
  return len[0] && len[1] ? [sum[0] / len[0], sum[1] / len[1]] : null;
}

/* ---------- Massifs ---------- */

/** Accès réglementé du 1er juin au 30 septembre. */
export const inSeason = day => /^\d{4}-0[6-9]/.test(day);
const inRing = (r, y, x) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > y) !== (r[j][0] > y) && x < (r[j][1] - r[i][1]) * (y - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
/** Massifs traversés par un tracé, plus `away` : il passe dans un département voisin réglementé, que l'application ne sait pas lire. */
export function massifsOn(pts, list) {
  const rs = resample(pts, 100).map(r => [r[0], r[1]]).concat([pts[0]]), hit = [];
  for (const m of list) for (const poly of m.p) {
    const ys = poly[0].map(p => p[0]), xs = poly[0].map(p => p[1]), s = Math.min(...ys), n = Math.max(...ys), w = Math.min(...xs), e = Math.max(...xs);
    if (rs.some(([y, x]) => y >= s && y <= n && x >= w && x <= e && inRing(poly[0], y, x) && !poly.slice(1).some(r => inRing(r, y, x)))) { hit.push({ id: m.id, nom: m.nom }); break; }
  }
  const away = rs.some(([y, x]) => y > 42.9 && y < 44.5 && x > 3.2 && x < 7 && !(y > 43.15 && y < 43.93 && x > 4.6 && x < 5.8));
  return { hit, away };
}
/** Accès ce jour-là. days : { jour: { id: niveau } } ; niveaux 1 et 2 autorisés, 3 et 4 interdits. Un niveau absent n'est jamais pris pour une autorisation. */
export function access({ hit, away }, days, day) {
  const d = days?.[day], lv = m => d?.[m.id];
  const closed = hit.filter(m => lv(m) >= 3), unknown = hit.filter(m => !(lv(m) >= 1)), open = hit.filter(m => lv(m) === 1 || lv(m) === 2);
  return { closed, unknown, open, away };
}

/* ---------- Avis ---------- */

const n0 = x => String(Math.round(x)), names = a => a.map(m => m.nom).join(', ');
/** Avis : { level: 0 bon, 1 prudence, 2 à éviter, why: [[niveau, texte]] }. k : during(), acc : access() ou null hors saison, now : heure actuelle. */
export function verdict(k, acc, start, now) {
  const why = [], add = (lv, text) => why.push([lv, text]), day = start.slice(0, 10);
  if (start < now) add(1, 'Cette heure de départ est déjà passée.');
  if (!k) add(1, 'La météo n\'est pas connue pour toute la sortie.');
  else {
    if (k.storm) add(2, 'Orage prévu pendant la sortie.');
    if (k.gust >= 70) add(2, `Rafales jusqu'à ${n0(k.gust)} km/h.`); else if (k.gust >= 50) add(1, `Rafales jusqu'à ${n0(k.gust)} km/h : attention sur les crêtes et sous les arbres.`);
    if (k.rain >= 5) add(2, `Pluie marquée : environ ${n0(k.rain)} mm.`); else if (k.rain >= 1) add(1, `Un peu de pluie : environ ${n0(k.rain)} mm.`); else if (k.prob >= 50) add(1, `Risque de pluie de ${n0(k.prob)} %.`);
    if (k.fmax >= 38) add(2, `Très forte chaleur : ${n0(k.fmax)} °C ressentis.`); else if (k.fmax >= 32) add(1, `Chaleur : ${n0(k.fmax)} °C ressentis. Partez plus tôt et prenez plus d'eau.`);
    if (k.tmin <= 0) add(1, `Gel possible : ${n0(k.tmin)} °C.`);
    if (k.before >= 15) add(1, `Terrain sans doute gras : ${n0(k.before)} mm de pluie dans les deux jours précédents.`);
    if (k.sunset && k.end > k.sunset.slice(0, 16)) add(2, `Arrivée après le coucher du soleil (${clock(k.sunset)}).`);
    else if (k.sunset && at(k.sunset) - at(k.end) < H) add(1, `Arrivée moins d'une heure avant le coucher du soleil (${clock(k.sunset)}).`);
    if (k.sunrise && start < k.sunrise.slice(0, 16)) add(1, `Départ avant le lever du soleil (${clock(k.sunrise)}).`);
  }
  if (acc) {
    if (acc.closed.length) add(2, `Accès interdit : ${names(acc.closed)}.`);
    if (acc.unknown.length) add(1, `Accès pas encore connu : ${names(acc.unknown)}.${day > now.slice(0, 10) ? ' La préfecture le publie la veille vers 18 h.' : ''}`);
    if (acc.away) add(1, 'Ce parcours passe hors des Bouches-du-Rhône : accès aux massifs à vérifier vous-même.');
  }
  return { level: Math.max(0, ...why.map(x => x[0])), why: why.sort((a, b) => b[0] - a[0]) };
}

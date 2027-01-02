// Vérifie les avis du « Feu vert avant de partir » sur des cas connus : node outils/verifier-feu-vert.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { during, verdict, defaultStart, headwind, massifsOn, access, inSeason, addDays } from '../js/ready.js';

const days = [-3, -2, -1, 0, 1, 2].map(n => addDays('2026-07-10', n));
const meteo = (set = {}) => {
  const time = days.flatMap(d => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`)), base = { temperature_2m: 20, apparent_temperature: 20, precipitation: 0, precipitation_probability: 0, weather_code: 1, wind_speed_10m: 20, wind_gusts_10m: 30, wind_direction_10m: 0 };
  const hourly = { time }; for (const k in base) hourly[k] = time.map(t => set[k]?.[t] ?? base[k]);
  return { hourly, daily: { time: days, sunrise: days.map(d => d + 'T06:05'), sunset: days.map(d => d + 'T21:20') } };
};
const S = '2026-07-10T09:00', NOW = '2026-07-10T07:30', two = 7200, avis = (w, start = S, sec = two, acc = null) => verdict(during(w, start, sec), acc, start, NOW);
assert.equal(avis(meteo()).level, 0);
assert.equal(avis(meteo({ wind_gusts_10m: { '2026-07-10T10:00': 55 } })).level, 1);
assert.equal(avis(meteo({ wind_gusts_10m: { '2026-07-10T11:00': 75 } })).level, 2);
assert.equal(avis(meteo({ wind_gusts_10m: { '2026-07-10T09:00': 75, '2026-07-10T12:00': 75 } })).level, 0);      // avant et après la sortie
assert.equal(avis(meteo({ precipitation: { '2026-07-10T10:00': 3, '2026-07-10T11:00': 3 } })).level, 2);
assert.equal(avis(meteo({ weather_code: { '2026-07-10T10:00': 95 } })).level, 2);
assert.equal(avis(meteo({ precipitation: { '2026-07-09T10:00': 20 } })).level, 1);                                  // terrain gras
assert.equal(avis(meteo(), '2026-07-10T20:00').level, 2);                                                         // nuit
assert.equal(avis(meteo(), '2026-07-10T18:30').level, 1);
assert.equal(avis(meteo(), '2026-07-10T07:00').level, 1);                                                         // heure passée
assert.equal(during(meteo(), '2026-07-12T22:00', two), null); assert.equal(avis(meteo(), '2026-07-12T22:00').level, 1);      // prévision trop courte : jamais de feu vert
assert.deepEqual(defaultStart('2026-07-10T07:30', two, meteo()), { day: '2026-07-10', hour: 8 });
assert.deepEqual(defaultStart('2026-07-10T19:30', two, meteo()), { day: '2026-07-11', hour: 9 });
const aller = [[43.3, 5.5, 0], [43.4, 5.5, 0], [43.3, 5.5, 0]], f = headwind(aller, meteo(), during(meteo(), S, two)); assert.ok(f[0] > 0.95 && f[1] < -0.95);      // vent du nord, départ vers le nord
const list = JSON.parse(readFileSync(new URL('../data/massifs-13.json', import.meta.url))).massifs, g = massifsOn([[43.34, 5.55, 0], [43.345, 5.555, 0]], list);
assert.equal(list.length, 26); assert.deepEqual(g.hit.map(m => m.nom), ['Garlaban']); assert.equal(g.away, false);
assert.equal(massifsOn([[43.3, 5.38, 0], [43.301, 5.381, 0]], list).hit.length, 0); assert.equal(massifsOn([[43.4, 6.2, 0], [43.41, 6.2, 0]], list).away, true);
assert.equal(avis(meteo(), S, two, access(g, { '2026-07-10': { 1312: 2 } }, '2026-07-10')).level, 0);
assert.equal(avis(meteo(), S, two, access(g, { '2026-07-10': { 1312: 4 } }, '2026-07-10')).level, 2);
for (const d of [null, {}, { '2026-07-10': {} }, { '2026-07-10': { 1312: 0 } }, { '2026-07-09': { 1312: 1 } }]) assert.equal(avis(meteo(), S, two, access(g, d, '2026-07-10')).level, 1);
assert.ok(inSeason('2026-06-01') && inSeason('2026-09-30') && !inSeason('2026-10-01') && !inSeason('2026-05-31'));
console.log('Feu vert : tous les cas sont corrects.');

// Vérifie que chaque bouton ou réglage cité dans l'aide existe, écrit pareil, dans l'application : node outils/verifier-aide.mjs
import { readFileSync } from 'node:fs';
import { TOPICS } from '../js/help.js';
const ui = ['js/app.js', 'js/geo.js', 'js/run.js', 'js/fit.js', 'js/segments.js', 'js/trainer.js', 'js/news.js', 'js/asks.js', 'index.html'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n').replace(/\\'/g, '\'').replace(/&#39;/g, '\'').replace(/\u00a0/g, ' ');
const ids = new Set(TOPICS.map(t => t.id)), COMPOSED = ['Modifier une copie du tracé'];      // assemblés par le code
const GITHUB = ['Contents', 'Read and write', 'Impossible de partager la position'];      // écrits sur GitHub ou par Garmin Connect, pas dans l'application
let bad = 0, n = 0;
for (const t of TOPICS) for (const s of [t.why, ...(t.prep || []), ...(t.steps || []), ...(t.ex || []).flat(), ...(t.tips || []), ...(t.all || []).flat()]) for (const [, label] of s.matchAll(/« ([^»]+) »/g)) { n++; if (![...GITHUB, ...COMPOSED].includes(label) && !ui.includes(label)) { bad++; console.log(`${t.id} : « ${label} » introuvable`); } }
for (const t of TOPICS) for (const [, to] of t.links || []) if (!ids.has(to)) { bad++; console.log(`${t.id} : fiche ${to} absente`); }
console.log(`${n} libellés vérifiés, ${bad} introuvable${bad > 1 ? 's' : ''}.`); process.exit(bad ? 1 : 0);

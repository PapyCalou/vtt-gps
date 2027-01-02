// Vérifie la version et la liste des nouveautés avant une mise en ligne : node outils/verifier-nouveautes.mjs
import { readFileSync } from 'node:fs';
import { VERSION, NEWS, rank } from '../js/news.js';
import { TOPICS } from '../js/help.js';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), bad = [];
const ui = ['js/app.js', 'js/geo.js', 'js/help.js', 'js/asks.js', 'index.html'].map(read).join('\n').replace(/\\'/g, '\'').replace(/\u00a0/g, ' ');
if (!read('sw.js').includes(`'vtt-gps-v${VERSION.split('.')[1]}'`)) bad.push(`sw.js : le cache ne correspond pas à la version ${VERSION}`);
if (!read('js/app.js').includes(`const BUILD = '${VERSION}'`)) bad.push(`js/app.js : BUILD ne correspond pas à la version ${VERSION}`);
if (rank(NEWS[0].v) > rank(VERSION)) bad.push(`VERSION (${VERSION}) est plus ancienne que la première entrée (${NEWS[0].v})`);
NEWS.forEach((n, k) => {
  if (k && rank(n.v) >= rank(NEWS[k - 1].v)) bad.push(`${n.v} : entrées à ranger de la plus récente à la plus ancienne`);
  if (!/^\d{4}-\d\d-\d\d$/.test(n.date)) bad.push(`${n.v} : date absente`);
  for (const i of n.items) {
    if (i.help && !TOPICS.some(t => t.id === i.help)) bad.push(`${n.v} : fiche d'aide ${i.help} absente`);
    if (i.only && !['foot', 'run', 'bike', 'vtt'].includes(i.only)) bad.push(`${n.v} : sport ${i.only} inconnu`);
    if (i.text.length > 180) bad.push(`${n.v} : « ${i.title} » est trop long (${i.text.length} caractères, 180 au plus)`);
    for (const [, label] of i.text.matchAll(/« ([^»]+) »/g)) if (!ui.includes(label)) bad.push(`${n.v} : « ${label} » introuvable dans l'application`);
  }
});
if (rank(NEWS[0].v) < rank(VERSION)) console.log(`Rien n'est annoncé pour la ${VERSION} : normal seulement pour une petite correction.`);
console.log(bad.join('\n') || `Version ${VERSION} : nouveautés correctes.`); process.exit(bad.length ? 1 : 0);

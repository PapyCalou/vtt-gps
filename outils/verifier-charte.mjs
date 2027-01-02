// Vérifie que l'application suit la charte graphique (CHARTE.md) : node outils/verifier-charte.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { C } from '../js/charte.js';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), bad = [];
const css = read('app.css'), HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;

// 1. Une couleur n'est écrite qu'à un endroit : js/charte.js pour la carte, :root pour l'écran.
const [day, night] = [...css.matchAll(/:root \{([^}]*)\}/g)].map(m => Object.fromEntries([...m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(x => [x[1], x[2]])));
css.replace(/\/\*[\s\S]*?\*\//g, x => x.replace(/[^\n]/g, ' ')).replace(/:root \{[^}]*\}/g, x => x.replace(/[^\n]/g, ' ')).split('\n').forEach((l, i) => {
  for (const [c] of l.replace(/^[^{]*\{/, '').matchAll(HEX)) bad.push(`app.css:${i + 1} : couleur ${c} à remplacer par une variable de :root`);
  for (const [, px] of l.matchAll(/font(?:-size)?:[^;]*?\b([\d.]+)px/g)) if (px < 13 && !/ text \{/.test(l)) bad.push(`app.css:${i + 1} : texte de ${px} px, 13 au moins`);
  for (const [, px] of l.matchAll(/min-height: (\d+)px/g)) if (px > 0 && px < 44) bad.push(`app.css:${i + 1} : hauteur de ${px} px, 44 au moins pour un doigt ganté`);
  for (const [, v] of l.matchAll(/var\(--([\w-]+)/g)) if (!(v in day) && !['tc', 'lc', 'mc', 'sc'].includes(v)) bad.push(`app.css:${i + 1} : variable --${v} inconnue`);
});
for (const f of readdirSync(new URL('../js', import.meta.url))) if (f !== 'charte.js') read('js/' + f).split('\n').forEach((l, i) => {
  for (const [, c] of l.matchAll(/(?:['"`:\s])(#(?:[0-9a-f]{6}|[0-9a-f]{3}))(?=['"`;])/gi)) bad.push(`js/${f}:${i + 1} : couleur ${c} à prendre dans js/charte.js`);
});
for (const [v, k] of [['like', 'like'], ['ok', 'like'], ['ban', 'ban'], ['plan', 'plan'], ['star', 'star'], ['star-edge', 'starEdge'], ['dfci', 'dfci'], ['dfci-edge', 'dfciEdge'], ['ink', 'ink']]) if (day[v] !== C[k]) bad.push(`--${v} (${day[v]}) et ${k} de js/charte.js (${C[k]}) doivent être identiques`);

// 2. Lisible en plein soleil : contraste de 7 pour le texte, 3 pour le bord de ce qui se touche.
const lum = h => { const f = [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
const need = (name, a, b, min) => { const [x, y] = [lum(a), lum(b)], k = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); if (k < min) bad.push(`${name} : contraste ${k.toFixed(1)}, ${min} au moins`); };
for (const [mode, v] of [['jour', day], ['nuit', { ...day, ...night }]]) {
  for (const t of ['ink', 'muted', 'accent', 'danger', 'like', 'avoid']) { need(`${mode}, --${t} sur --surface`, v[t], v.surface, 7); need(`${mode}, --${t} sur --bg`, v[t], v.bg, 7); }
  need(`${mode}, bouton principal`, v['accent-ink'], v.accent, 7);
  for (const b of ['ok', 'ban', 'wait', 'plan', 'bar']) need(`${mode}, blanc sur --${b}`, v.white, v[b], 7);
  need(`${mode}, bord --edge`, v.edge, v.surface, 3);
}
for (const k of ['lv0', 'lv1', 'lv2', 'lv3', 'lv4', 'ef', 'long', 'frac', 'race']) need(`blanc sur ${k}`, C.white, C[k], 7);
console.log(bad.join('\n') || 'La charte est respectée.'); process.exit(bad.length ? 1 : 0);

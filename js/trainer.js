// Séances de home trainer : lues dans seances.json (résumés Garmin, sans trace GPS), regroupées par semaine, mois ou hiver.
// Champs : id, d (début), n (nom), s (secondes), km, dp, w / wn / wx / w20 (puissance moyenne, normalisée, max, sur 20 min), fc / fx (cœur moyen, max), c (cadence), kcal, z (Zwift).

export const VIEWS = { sem: '12 dernières semaines', mois: '12 derniers mois', hiver: 'Par hiver', an: 'Par année' };
export const yearsOf = list => [...new Set(list.map(s => s.d.slice(0, 4)))].sort().reverse();

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dm = d => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const day = s => s.d.slice(0, 10);

/** Moyenne d'une mesure pondérée par la durée ; les séances sans cette mesure sont laissées de côté. */
function mean(list, get) {
  let sum = 0, t = 0;
  for (const s of list) { const v = get(s); if (v) { sum += v * s.s; t += s.s; } }
  return t ? sum / t : null;
}

export function totals(list) {
  return {
    n: list.length, s: list.reduce((a, s) => a + s.s, 0), km: list.reduce((a, s) => a + (s.km || 0), 0),
    w: mean(list, s => s.w), fc: mean(list, s => s.fc), c: mean(list, s => s.c),
    // Watts par battement de cœur, sur les seules séances qui ont les deux mesures.
    wb: mean(list, s => s.w && s.fc ? s.w / s.fc : 0),
  };
}

/** Périodes de la vue (une clé de VIEWS, ou une année « 2025 » découpée en mois), de la plus ancienne à la plus récente : { from, to (exclu), short, label, list, tot }. */
export function periods(list, view, now = new Date()) {
  const out = [], y = now.getFullYear(), m = now.getMonth(), add = (a, b, short, label) => out.push({ from: iso(a), to: iso(b), short, label });
  if (view === 'sem') {
    const monday = new Date(y, m, now.getDate() - (now.getDay() + 6) % 7);
    for (let i = 11; i >= 0; i--) {
      const a = new Date(monday); a.setDate(a.getDate() - 7 * i); const b = new Date(a); b.setDate(b.getDate() + 7);
      add(a, b, `${a.getDate()}/${a.getMonth() + 1}`, `Semaine du ${dm(a)}`);
    }
  } else if (view === 'an') {
    for (let a = +(yearsOf(list).pop() || y); a <= y; a++) add(new Date(a, 0, 1), new Date(a + 1, 0, 1), String(a), `Année ${a}`);
  } else if (view !== 'hiver') {
    const [ly, lm] = view === 'mois' ? [y, m] : [+view, 11];
    for (let i = 11; i >= 0; i--) {
      const a = new Date(ly, lm - i, 1);
      add(a, new Date(ly, lm - i + 1, 1), a.toLocaleDateString('fr-FR', { month: 'narrow' }).toUpperCase(), a.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
    }
  } else {
    const winter = d => +d.slice(0, 4) - (+d.slice(5, 7) < 10 ? 1 : 0), last = m >= 9 ? y : y - 1;
    const first = list.length ? Math.min(last, ...list.map(s => winter(day(s)))) : last;
    for (let w = first; w <= last; w++) add(new Date(w, 9, 1), new Date(w + 1, 3, 1), `${String(w).slice(2)}-${String(w + 1).slice(2)}`, `Hiver ${w}-${w + 1}`);
  }
  for (const p of out) { p.list = list.filter(s => day(s) >= p.from && day(s) < p.to); p.tot = totals(p.list); }
  return out;
}

const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= v); };

/** Petit graphique (barres depuis zéro, ou courbe resserrée sur les valeurs) ; chaque période se touche pour lire sa valeur. */
export function chart(ps, get, { kind, fmt, title }) {
  const W = 400, H = 132, l = 34, r = 8, t = 18, b = 20, vals = ps.map(p => get(p.tot)), known = vals.filter(v => v);
  if (!known.length) return '<p class="muted small">Pas de mesure sur cette période.</p>';
  const hi = Math.max(...known), lo = Math.min(...known);
  let step = nice(hi / 3), y0 = 0, y1 = Math.ceil(hi / step) * step;
  if (kind === 'line') { step = nice(Math.max(hi - lo, hi * 0.08) / 2); y0 = Math.max(0, Math.floor(lo / step) * step); y1 = Math.ceil(hi / step) * step; if (y1 === y0) y1 += step; }
  const slot = (W - l - r) / ps.length, x = i => l + slot * (i + 0.5), y = v => t + (H - t - b) * (1 - (v - y0) / (y1 - y0));
  const dec = step < 0.1 ? 2 : step < 1 ? 1 : 0, ticks = [];
  for (let v = y0; v <= y1 + step / 100; v += step) ticks.push(v);
  const grid = ticks.map(v => `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${l - 5}" y="${y(v) + 4}" text-anchor="end">${v.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}</text>`).join('');
  const bw = Math.min(24, slot - 4), base = y(y0);
  let marks = '';
  if (kind === 'bar') marks = vals.map((v, i) => { if (!v) return ''; const a = x(i) - bw / 2, h = base - y(v), k = Math.min(4, h, bw / 2); return `<path class="mk" d="M${a} ${base}v${-(h - k)}q0 ${-k} ${k} ${-k}h${bw - 2 * k}q${k} 0 ${k} ${k}v${h - k}z"/>`; }).join('');
  else {
    let d = ''; vals.forEach((v, i) => { if (v) d += `${i && vals[i - 1] ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; });
    marks = `<path class="ln" d="${d}"/>` + vals.map((v, i) => v ? `<circle class="mk" cx="${x(i)}" cy="${y(v)}" r="4"/>` : '').join('');
  }
  const every = ps[0].short.length > 4 && ps.length > 8 ? 2 : 1;   // noms longs : un sur deux
  const names = ps.map((p, i) => (ps.length - 1 - i) % every ? '' : `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${p.short}</text>`).join('');
  // La dernière valeur est écrite d'office ; toucher une période la remplace.
  const end = vals.findLastIndex(v => v), tip = i => `${ps[i].label} : ${vals[i] ? fmt(vals[i]) : 'aucune mesure'}`;
  const hits = ps.map((p, i) => `<rect class="hit" x="${l + slot * i}" y="${t - 4}" width="${slot}" height="${H - t - b + 4}" tabindex="0" role="img" aria-label="${tip(i)}" data-tip="${tip(i)}"/>`).join('');
  return `<figure class="htc"><figcaption><b>${title}</b><span class="tipline" aria-live="off">${tip(end)}</span></figcaption><svg viewBox="0 0 ${W} ${H}">${grid}${marks}${names}${hits}</svg></figure>`;
}

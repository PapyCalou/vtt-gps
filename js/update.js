// Nouvelle version : l'application ouverte la détecte, puis se recharge d'un bloc, en gardant le travail en cours.

export const CHECK_MS = 10 * 60000;        // une vérification toutes les dix minutes au plus
const RESUME_MS = 10 * 60000;              // travail repris seulement juste après la mise à jour
const numOf = v => +String(v).split('.')[1];

/** Numéro publié (62 pour 3.62), ou null sans réseau. */
async function published() {
  try { const r = await fetch('sw.js?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? +/'vtt-gps-v(\d+)'/.exec(await r.text())?.[1] || null : null; } catch (e) { return null; }
}

/** build : version de js/app.js, news : version de js/news.js. Différentes, les fichiers viennent de deux versions et l'application est incomplète. */
export async function updateWaiting(build, news) {
  const n = await published(); return n != null && (n > numOf(build) || build !== news);
}

/** Attend que la nouvelle version soit entièrement enregistrée sur l'appareil, puis demande au service worker d'ouvrir celle-là. */
export async function prepareUpdate() {
  const n = await published(), reg = n && 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration(); if (!reg) return;
  const name = 'vtt-gps-v' + n; reg.update().catch(() => {});
  for (let k = 0; k < 80; k++) {             // 20 secondes au plus
    if (await caches.has(name) && !reg.installing && !reg.waiting && reg.active?.state === 'activated') break;
    await new Promise(ok => setTimeout(ok, 250));
  }
  if (!await caches.has(name)) return;
  await new Promise(ok => { const ch = new MessageChannel(); ch.port1.onmessage = ok; setTimeout(ok, 1000); reg.active?.postMessage('whole', [ch.port2]); });
}

/** Ce qui serait perdu au rechargement : la page, la carte, les boucles proposées et la modification en cours. */
export function snapshot(S, map) {
  const e = S.edit, c = map.getCenter(), { tab, sel, mapOf, loopMap, idea, loops, loopSel, loopNote, pick, step } = S;
  return JSON.parse(JSON.stringify({ at: Date.now(), view: [[c.lat, c.lng], map.getZoom()],
    S: { tab, sel, mapOf, loopMap, idea, loops, loopSel, loopNote, pick, step },
    edit: e && { from: e.from, name: e.name, type: e.type, pts: e.pts, stats: e.stats, undo: e.undo, ...(e.rate || e.said ? {} : { a: e.a, b: e.b, via: e.via, cand: e.cand, tried: e.tried, ban: e.ban, start: e.start, turned: e.turned, seq: e.seq, draft: e.draft }) } }));
}
export const fresh = r => !!r && Date.now() - r.at < RESUME_MS;

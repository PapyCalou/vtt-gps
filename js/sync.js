// Synchronisation de la bibliothèque avec un dépôt GitHub privé.
// Contenu du dépôt : index.json (sommaire, vélos), traces/<id>.json (une sortie par fichier), segments.json (segments appréciés ou mis à part) et seances.json (home trainer).

import { mergeSegments } from './segments.js';
import { inSeason, addDays, localIso } from './ready.js';
import { mergeAsks } from './asks.js';

const API = 'https://api.github.com';

function b64e(str) {
  const b = new TextEncoder().encode(str); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64d(b64) {
  const s = atob(b64.replace(/\s/g, '')), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new TextDecoder().decode(b);
}

const gh = (cfg, method, path, body) => api(cfg, method, '/contents/' + path, body);

async function api(cfg, method, path, body) {
  const r = await fetch(`${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${path}`, {
    method, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404 && method === 'GET') return null;
  if (!r.ok) {
    const e = new Error(r.status === 401 ? 'Clé GitHub refusée. Vérifiez-la dans les réglages.'
      : r.status === 404 ? 'Dépôt introuvable. Vérifiez le nom et les droits de la clé.'
      : r.status === 403 ? 'Accès refusé par GitHub. La clé doit autoriser « Contents : lecture et écriture ».'
      : `GitHub a répondu ${r.status}.`);
    e.status = r.status; throw e;
  }
  return r.json();
}

async function put(cfg, path, obj, sha, message) {
  const body = { message, content: b64e(JSON.stringify(obj)) };
  if (sha) body.sha = sha;
  try { return (await gh(cfg, 'PUT', path, body)).content.sha; }
  catch (e) {
    if (e.status !== 409 && e.status !== 422) throw e;
    const cur = await gh(cfg, 'GET', path);          // le fichier a changé ailleurs : reprendre sa version
    if (cur) body.sha = cur.sha; else delete body.sha;
    return (await gh(cfg, 'PUT', path, body)).content.sha;
  }
}

// Empreinte que Git donne à un fichier : elle permet de tenir le sommaire sans relire chaque fichier envoyé.
async function blobSha(str) {
  const body = new TextEncoder().encode(str), head = new TextEncoder().encode(`blob ${body.length}\0`), all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Envoi de nombreux fichiers en une seule fois : GitHub refuse plus de 80 envois séparés par minute.
async function putMany(cfg, files, message) {
  const branch = (await api(cfg, 'GET', '')).default_branch, ref = `/git/refs/heads/${branch}`;
  const tree = files.map(f => ({ path: f.path, mode: '100644', type: 'blob', content: f.content }));
  for (let tries = 0; ; tries++) {
    const parent = (await api(cfg, 'GET', `/git/ref/heads/${branch}`)).object.sha;
    const base = (await api(cfg, 'GET', `/git/commits/${parent}`)).tree.sha;
    const next = await api(cfg, 'POST', '/git/trees', { base_tree: base, tree });
    const commit = await api(cfg, 'POST', '/git/commits', { message, tree: next.sha, parents: [parent] });
    try { return await api(cfg, 'PATCH', ref, { sha: commit.sha, force: false }); }
    catch (e) { if ((e.status !== 409 && e.status !== 422) || tries >= 2) throw e; }   // le dépôt a avancé entre-temps : recommencer
  }
}

const shotPath = id => `captures/${id}.jpg`;
/** Image jointe à une demande écrite sur un autre appareil, ou null. */
export async function getShot(cfg, id) { const f = await gh(cfg, 'GET', shotPath(id)); return f?.content ? 'data:image/jpeg;base64,' + f.content.replace(/\s/g, '') : null; }

/**
 * L = { tracks, bikes, bikesAt, defaults, tombs, segs, notes, asks (demandes), shots (images jointes à envoyer ou à retirer : { list: [{ id, d }], read(id), done(x) }), profil (sports choisis, ou rien), htSha, first (jamais synchronisé), setHt(liste, sha), putTrack(t), delTrack(id), setBikes(bikes, at, defaults), setSegs(segs), setNotes(notes), setAsks(asks), setProfil(profil) }
 * Renvoie { down, up, del, segs } (segs : des segments ont été reçus).
 */
export async function syncNow(cfg, L) {
  const file = await gh(cfg, 'GET', 'index.json');
  const idx = file ? JSON.parse(b64d(file.content)) : { v: 1, tracks: {}, bikes: [], bikesAt: 0, defaults: {} };
  const out = { down: 0, up: 0, del: 0, segs: false }; let dirty = !file;
  const local = new Map(L.tracks.map(t => [t.id, t]));

  // 1. Ce qui est plus récent sur GitHub descend sur l'appareil.
  for (const [id, e] of Object.entries(idx.tracks)) {
    const lt = local.get(id), tomb = L.tombs[id];
    if (e.d) { if (lt && lt.updatedAt <= e.u) { await L.delTrack(id); local.delete(id); out.del++; } continue; }
    if (tomb && tomb >= e.u) continue;
    if (!lt || lt.updatedAt < e.u) {
      const f = await gh(cfg, 'GET', `traces/${id}.json`);
      if (f) { const t = JSON.parse(b64d(f.content)); await L.putTrack(t); local.set(id, t); out.down++; }
    }
  }
  // 2. Les suppressions faites sur l'appareil partent vers GitHub.
  for (const [id, ts] of Object.entries(L.tombs)) {
    const e = idx.tracks[id];
    if (e && !e.d && ts >= e.u) {
      if (e.sha) { try { await gh(cfg, 'DELETE', `traces/${id}.json`, { message: 'Suppression d\'une sortie', sha: e.sha }); } catch (_) { /* déjà supprimé */ } }
      idx.tracks[id] = { u: ts, d: 1 }; dirty = true; out.del++;
    }
  }
  // 3. Ce qui est plus récent sur l'appareil monte vers GitHub.
  const send = [...local.values()].filter(t => { const e = idx.tracks[t.id]; return !e || e.u < t.updatedAt; });
  let grouped = false;
  if (send.length > 20) {
    const files = await Promise.all(send.map(async t => { const content = JSON.stringify(t), u = t.updatedAt; return { path: `traces/${t.id}.json`, content, u, id: t.id, sha: await blobSha(content) }; }));
    try { await putMany(cfg, files, `${send.length} sorties mises à jour`); grouped = true; }
    catch (e) { console.warn('Envoi groupé impossible, envoi une par une', e); }
    if (grouped) { for (const f of files) idx.tracks[f.id] = { u: f.u, sha: f.sha }; dirty = true; out.up += files.length; }
  }
  if (!grouped) for (const t of send) {
    const e = idx.tracks[t.id], u = t.updatedAt;
    const sha = await put(cfg, `traces/${t.id}.json`, t, e && !e.d ? e.sha : null, `Sortie : ${t.name}`);
    idx.tracks[t.id] = { u, sha }; dirty = true; out.up++;
  }
  // 4. Vélos et vélos par défaut : la version la plus récente l'emporte.
  // Appareil jamais synchronisé : ses vélos s'ajoutent à ceux de GitHub, ils ne les remplacent pas.
  const bikes = idx.bikes || [], extra = L.first && bikes.length ? L.bikes.filter(b => !bikes.some(x => x.id === b.id)) : [];
  if (L.first && bikes.length) {
    if (extra.length) { idx.bikes = bikes.concat(extra); idx.defaults = { ...L.defaults, ...idx.defaults }; idx.bikesAt = Date.now(); dirty = true; }
    await L.setBikes(idx.bikes, idx.bikesAt || 0, idx.defaults || {});
  } else if ((idx.bikesAt || 0) > (L.bikesAt || 0)) await L.setBikes(idx.bikes || [], idx.bikesAt, idx.defaults || {});
  else if ((L.bikesAt || 0) > (idx.bikesAt || 0)) { idx.bikes = L.bikes; idx.bikesAt = L.bikesAt; idx.defaults = L.defaults; dirty = true; }

  if (dirty) await put(cfg, 'index.json', idx, file && file.sha, 'Mise à jour de la bibliothèque');

  // 5. Segments : fusionnés un par un, la version la plus récente de chacun l'emporte.
  const sf = await gh(cfg, 'GET', 'segments.json'), remote = sf ? JSON.parse(b64d(sf.content)).segs || [] : [];
  const merged = mergeSegments(remote, L.segs), stamp = list => list.map(s => s.id + s.updatedAt).sort().join();
  if (stamp(merged) !== stamp(L.segs)) { await L.setSegs(remote); out.segs = true; }
  if (stamp(merged) !== stamp(remote)) await put(cfg, 'segments.json', { v: 1, segs: merged }, sf && sf.sha, 'Segments appréciés et mis à part');

  // Notes prises sur place, encore à placer : même règle.
  const nf = await gh(cfg, 'GET', 'notes.json'), rn = nf ? JSON.parse(b64d(nf.content)).notes || [] : [], mn = mergeSegments(rn, L.notes);
  if (stamp(mn) !== stamp(L.notes)) { await L.setNotes(rn); out.notes = true; }
  if (stamp(mn) !== stamp(rn)) await put(cfg, 'notes.json', { v: 1, notes: mn }, nf && nf.sha, 'Notes prises sur place');

  // Copies d'écran jointes aux demandes, envoyées avant elles. Un échec ne bloque pas le reste : l'image attend la prochaine fois.
  for (const x of L.shots.list) {
    try {
      const path = shotPath(x.id), cur = await gh(cfg, 'GET', path), data = !x.d && !cur && await L.shots.read(x.id);
      if (x.d && cur) await gh(cfg, 'DELETE', path, { message: 'Image d\'une demande retirée', sha: cur.sha });
      if (data) await gh(cfg, 'PUT', path, { message: 'Image jointe à une demande', content: data.split(',')[1] });
      await L.shots.done(x);
    } catch (e) { out.shotErr = true; console.warn('Image jointe non envoyée', e); }
  }

  // Demandes d'amélioration. Claude y écrit ses réponses : si le fichier change pendant l'envoi, on relit avant d'écrire, pour ne jamais en effacer une.
  for (let tries = 0; ; tries++) {
    const af = await gh(cfg, 'GET', 'demandes.json'), ra = af ? JSON.parse(b64d(af.content)).demandes || [] : [], ma = mergeAsks(ra, L.asks);
    if (stamp(ma) !== stamp(L.asks)) { await L.setAsks(ma); L.asks = ma; out.asks = true; }
    if (stamp(ma) === stamp(ra)) break;
    try { await gh(cfg, 'PUT', 'demandes.json', { message: 'Demandes d\'amélioration', content: b64e(JSON.stringify({ v: 1, demandes: ma })), ...(af && { sha: af.sha }) }); break; }
    catch (e) { if ((e.status !== 409 && e.status !== 422) || tries >= 2) throw e; }
  }

  // Sports choisis : le choix le plus récent l'emporte, et un appareil neuf reprend celui de GitHub. La récupération Garmin lit aussi ce fichier.
  const pf = await gh(cfg, 'GET', 'profil.json'), rp = pf && JSON.parse(b64d(pf.content)), at = p => p?.updatedAt || 0;
  if (rp && (L.first ? at(rp) !== at(L.profil) : at(rp) > at(L.profil))) { await L.setProfil(rp); out.profil = true; }
  else if (at(L.profil) > at(rp)) await put(cfg, 'profil.json', L.profil, pf && pf.sha, 'Sports choisis');

  // 6. Séances de home trainer : écrites par la récupération Garmin, seulement lues ici.
  const hf = await gh(cfg, 'GET', 'seances.json');
  if (hf && hf.sha !== L.htSha) { await L.setHt(JSON.parse(b64d(hf.content)).seances || [], hf.sha); out.ht = true; }

  // Accès aux massifs, relevé par la récupération Garmin : lu seulement en saison, ou la veille.
  const day = localIso(new Date()).slice(0, 10);
  if (inSeason(day) || inSeason(addDays(day, 1))) {
    const mf = await gh(cfg, 'GET', 'massifs.json').catch(() => null);
    if (mf) await L.setMassifs(JSON.parse(b64d(mf.content))['13'] || {});
  }
  return out;
}

/* ---------- Récupération Garmin à la demande ---------- */

// L'application dépose garmin/demande.json : ce dépôt lance la récupération sur GitHub, qui répond dans garmin/reponse.json.
// La clé de synchronisation suffit, sans droit supplémentaire.
export async function askGarmin(cfg) {
  const cur = await gh(cfg, 'GET', 'garmin/demande.json'), id = Date.now();
  await put(cfg, 'garmin/demande.json', { id }, cur && cur.sha, 'Demande de récupération Garmin');
  return id;
}
/** Réponse à la demande : { id, ok, ajoutees, restantes, erreurs, message }, ou null tant que la récupération n'est pas finie. */
export async function garminAnswer(cfg, id) {
  const f = await gh(cfg, 'GET', 'garmin/reponse.json'), r = f && JSON.parse(b64d(f.content));
  return r && r.id >= id ? r : null;
}

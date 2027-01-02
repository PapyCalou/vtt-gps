// Demandes d'amélioration : écrites ou dictées dans l'application, rangées dans demandes.json du dépôt de données de chacun.
// { id, ref: 'D-AAAAMMJJ-nn', title, text, status (clé de STATUS), reply, page, version, device, createdAt, updatedAt } ; une demande retirée devient { id, ref, d: 1, updatedAt }.
//   shot: 1 : image jointe, dans captures/<id>.jpg du dépôt de données.
//   from / extRef : demande reçue d'une autre personne et sa référence chez elle ; sentAt : envoyée à Papy.
// Statut et réponse sont changés hors de l'application par Claude, avec outils/demande.mjs, qui avance aussi updatedAt : sans cela, l'appareil garderait l'ancienne version.
import { mergeSegments } from './segments.js';

export const STATUS = {
  soumise:  { label: 'Soumise',  color: 'wait' },
  chiffree: { label: 'Chiffrée', color: 'plan' },      // coût estimé, Papy décide
  retenue:  { label: 'Retenue',  color: 'bar' },
  faite:    { label: 'Faite',    color: 'ok' },
  refusee:  { label: 'Refusée',  color: 'wait' },
};
export const MAX = 2000;
const HOME = 'papycalou';      // compte dont Claude traite les demandes ; les autres personnes envoient les leurs à Papy
export const isHome = owner => (owner || '').trim().toLowerCase() === HOME;

const pad = n => String(n).padStart(2, '0');
/** Prochaine référence libre du jour ; les demandes retirées gardent la leur. */
export function nextRef(list, at = Date.now()) {
  const d = new Date(at), day = `D-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-`;
  return day + pad(1 + Math.max(0, ...list.filter(a => a.ref?.startsWith(day)).map(a => +a.ref.slice(day.length))));
}
/** Réunit deux listes. Deux appareils sans réseau ont pu prendre la même référence : la demande la plus récente en reçoit une autre. */
export function mergeAsks(a, b) {
  const all = mergeSegments(a, b).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0) || (x.id < y.id ? -1 : 1)), out = [], used = new Set();
  for (const x of all) {
    const twin = used.has(x.ref), y = twin ? { ...x, ref: nextRef(all.concat(out), x.createdAt), updatedAt: (x.updatedAt || 0) + 1 } : x;
    used.add(y.ref); out.push(y);
  }
  return out;
}
/** Le texte contient-il une clé d'accès ? Une demande est lue par d'autres : elle ne doit jamais en porter. */
export const hasSecret = (text, token) => !!(token && text.includes(token)) || /gh[pousr]_\w{10,}|github_pat_\w+|sk-[\w-]{16,}|\b(?=\w*\d)(?=\w*[a-z])\w{32,}\b/i.test(text);

/** Titre tiré du début du texte. */
export const titleOf = text => { const s = text.trim().split(/\n|(?<=[.!?])\s/)[0].trim(); return s.length <= 70 ? s.replace(/\.$/, '') : s.slice(0, 68).replace(/\s+\S*$/, '') + '…'; };

/** Messages échangés entre deux personnes : lisibles tels quels, et relus par readShared, qui accepte aussi l'ancien nom (avant la 3.61). */
const APP = 'Traces & Trail';
export const askText = a => `Demande ${APP} n° ${a.ref}\n\n${a.text}\n\n(Page : ${a.page} · version ${a.version} · ${a.device})`;
export const replyText = a => `Réponse ${APP} n° ${a.extRef}\nStatut : ${STATUS[a.status].label}${a.reply ? `\n\n${a.reply}` : ''}`;
/** Message collé : { kind: 'ask' | 'reply', … }. Un texte sans en-tête est pris comme une demande. */
export function readShared(raw) {
  const s = raw.replace(/\r/g, '').trim(), r = s.match(/Réponse (?:Traces & Trail|VTT-GPS) n° ?(D-\d{8}-\d+)\s+Statut ?: ?(\S+)\s*([\s\S]*)$/);
  if (r) { const st = Object.keys(STATUS).find(k => STATUS[k].label.toLowerCase() === r[2].toLowerCase()); return st ? { kind: 'reply', ref: r[1], status: st, reply: r[3].trim().slice(0, MAX) } : null; }
  const q = s.match(/Demande (?:Traces & Trail|VTT-GPS) n° ?(D-\d{8}-\d+)\s+([\s\S]*?)(?:\n\s*\(Page : (.*?) · version (.*?) · (.*?)\)\s*)?$/);
  const text = (q ? q[2] : s).trim().slice(0, MAX);
  return text ? { kind: 'ask', extRef: q?.[1] || '', text, page: q?.[3]?.slice(0, 60) || 'non précisée', version: q?.[4]?.slice(0, 10) || '?', device: q?.[5]?.slice(0, 40) || 'non précisé' } : null;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const live = list => list.filter(a => !a.d).sort((a, b) => b.createdAt - a.createdAt);

const howTo = device => /iPhone|iPad/.test(device) ? 'Faites d\'abord la copie d\'écran (bouton latéral et volume +), puis choisissez-la ici.' : /Mac/.test(device) ? 'Faites d\'abord la copie d\'écran (Cmd + Maj + 4), puis choisissez-la ici. Vous pouvez aussi coller une image.' : 'Choisissez une image, ou collez-la ici.';
/** Image jointe : le bouton, ou l'aperçu de l'image choisie. */
export const askShot = (shot, device) => shot ? `<img class="ask-shot" src="${shot}" alt="Image jointe à la demande"><button class="btn" data-act="askunshot">Retirer l'image</button>`
  : `<button class="btn" data-act="askpick">Joindre une copie d'écran</button><p class="muted small">${howTo(device)}</p>`;
const shotBox = (shot, device) => `<input type="file" id="ask-file" accept="image/*" hidden><div id="ask-shot" class="field">${askShot(shot, device)}</div>`;

/** Fenêtre de saisie. got : on colle un message reçu. */
export const askDialog = ({ text, page, got, shot, device }) => got ? `<h2 id="ask-t">Ajouter un message reçu</h2>
  <p>Collez ici la demande ou la réponse qu'on vous a envoyée.</p>
  <div class="field"><label for="ask-text">Message reçu</label><textarea id="ask-text" rows="6">${esc(text)}</textarea></div>
  <div class="field"><label for="ask-from">De la part de (facultatif)</label><input type="text" id="ask-from" maxlength="40" autocomplete="off"></div>
  ${shotBox(shot, device)}
  <p class="edit-msg" id="ask-msg" role="alert"></p>
  <div class="row"><button class="btn primary" data-act="askadd">Ajouter</button><button class="btn" data-act="askclose">Annuler</button></div>`
  : `<h2 id="ask-t">Proposer une amélioration</h2>
  <div class="field"><label for="ask-text">Que voulez-vous changer ou ajouter ?</label><textarea id="ask-text" rows="5" maxlength="${MAX}" placeholder="Touchez le micro du clavier et parlez, ou écrivez.">${esc(text)}</textarea></div>
  ${shotBox(shot, device)}
  <p class="muted small">Page «\u00a0${esc(page)}\u00a0», version et appareil seront ajoutés. N'écrivez ni clé ni mot de passe, et n'en montrez pas sur l'image.</p>
  <p class="edit-msg" id="ask-msg" role="alert"></p>
  <div class="row"><button class="btn primary" data-act="asksave">Enregistrer</button><button class="btn" data-act="askclose">Annuler</button></div>
  <button class="link" data-act="asks">Voir mes demandes</button>`;

const when = at => new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
/** Page « Mes demandes ». */
export function asksPage(list, { home, synced }) {
  const all = live(list);
  return `<button class="back" data-act="helpclose">‹ Retour</button><div class="ph"><h1>Mes demandes</h1><span class="count">${all.length}</span></div>
  <div class="row"><button class="btn primary" data-act="ask">Proposer une amélioration</button><button class="btn" data-act="askgot">Ajouter un message reçu</button></div>
  <p class="muted small" style="margin-top:12px">${home ? (synced ? 'Pour les faire étudier, dites à Claude, dans votre projet\u00a0: «\u00a0traite mes demandes\u00a0». Sa réponse s\'affiche ici.' : 'Remplissez la synchronisation dans «\u00a0Réglages\u00a0» : sans elle, Claude ne voit pas vos demandes.') : 'Touchez «\u00a0Envoyer à Papy\u00a0» pour lui transmettre une demande\u00a0: c\'est lui qui décide des changements. Quand il répond, copiez son message, puis touchez «\u00a0Ajouter un message reçu\u00a0».'}</p>
  ${all.length ? `<ul class="cards">${all.map(a => { const st = STATUS[a.status] || STATUS.soumise; return `<li><div class="card ask-card" style="--tc:var(--${st.color})">
    <span class="ttl">${esc(a.title)}</span><span class="sub">${esc(a.ref)} · ${when(a.createdAt)}${a.from ? ` · de ${esc(a.from)}` : ''} · ${esc(a.page)}</span>
    <span class="foot"><span class="pill" style="--lc:var(--${st.color})">${st.label}</span>${a.sentAt ? `<span class="tag">Envoyée à Papy le ${when(a.sentAt)}</span>` : ''}</span>
    ${a.text !== a.title ? `<p class="ask-body">${esc(a.text)}</p>` : ''}${a.reply ? `<p class="ask-reply"><b>Réponse</b><br>${esc(a.reply)}</p>` : ''}
    ${a.shot ? `<div class="row"><button class="btn" data-act="askshot" data-id="${esc(a.id)}">Voir l'image</button></div>` : ''}
    <div class="row">${a.extRef && (a.reply || a.status !== 'soumise') ? `<button class="btn primary" data-act="askreply" data-id="${esc(a.id)}">Envoyer la réponse</button>` : ''}${!home && !a.from ? `<button class="btn${a.sentAt ? '' : ' primary'}" data-act="asksend" data-id="${esc(a.id)}">${a.sentAt ? 'Renvoyer à Papy' : 'Envoyer à Papy'}</button>` : ''}<button class="btn danger" data-act="askdel" data-id="${esc(a.id)}">Retirer</button></div></div></li>`; }).join('')}</ul>`
    : '<div class="empty"><p><b>Aucune demande pour l\'instant.</b></p><p class="muted">Une idée en roulant ? Touchez l\'ampoule, en haut de chaque page.</p></div>'}`;
}

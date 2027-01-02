// Nouveautés : ce que chaque personne voit une fois après une mise à jour, et retrouve dans Réglages.
//
// À CHAQUE VERSION : changer VERSION ici, BUILD en tête de js/app.js et le nom du cache dans sw.js (3.59 -> vtt-gps-v59).
// Si la version change quelque chose que la personne peut voir ou faire, ajouter EN TÊTE de NEWS une entrée :
//   { v: '3.59', date: '2027-01-03', items: [{ title: 'Ce qui est nouveau', text: 'À quoi cela sert et où toucher, en une ou deux phrases.', help: 'boucle', only: 'vtt' }] }
//   help (facultatif) : fiche d'aide de js/help.js ouverte par « Comment faire » ; only (facultatif) : 'foot', 'run', 'bike' ou 'vtt', comme dans l'aide.
// Simple correction : pas d'entrée, donc aucun écran. Puis lancer : node outils/verifier-nouveautes.mjs
import { topicsFor } from './help.js';

export const VERSION = '3.65';

export const NEWS = [
  { v: '3.65', date: '2027-01-02', items: [
    { title: '« Idées » plus claire', text: 'Trois choix pour commencer : « Créer un parcours », « Partir d\'un tracé existant » ou « Choisir un parcours ». Chaque page ne demande que ce qui la concerne.', help: 'avant' },
    { title: 'Créer un parcours point par point', text: 'Touchez « Créer un parcours », puis « Je place mes points ». La carte est vide, le tracé suit les chemins, et les kilomètres, la montée et le temps s\'ajoutent à chaque point.', help: 'tracer' },
    { title: 'Modifier un tracé : Début, 1, 2, 3… Fin', text: 'Touchez le tracé pour « Début », la carte pour chaque point à suivre, puis de nouveau le tracé pour « Fin ». Cela marche aussi sur un parcours proposé.', help: 'parcours' }] },
  { v: '3.64', date: '2027-01-02', items: [
    { title: 'La carte garde votre zoom', text: 'Zoomez sur un endroit, puis touchez « Modifier le tracé », « Noter un passage » ou « Marquer un segment » : la carte ne bouge plus.', help: 'parcours' },
    { title: 'Le segment choisi ressort', text: 'Touchez un segment dans la liste : il est entouré de noir sur la carte. Touchez la carte pour l\'effacer. La bande jaune DFCI est plus fine.', help: 'segments' },
    { title: 'Une image avec vos demandes', text: 'Dans la fenêtre de l\'ampoule, touchez « Joindre une copie d\'écran » pour montrer ce que vous voyez.', help: 'demandes' }] },
  { v: '3.63', date: '2027-01-02', items: [
    { title: 'Mises à jour plus sûres', text: 'Quand une nouvelle version est prête, un bandeau le dit. Touchez « Mettre à jour » : la page et le tracé en cours sont gardés.', help: 'nouveau' }] },
  { v: '3.62', date: '2027-01-02', items: [
    { title: 'Le sens du tracé, même en le modifiant', text: 'Dans « Modifier le tracé » et « Noter un passage », des flèches montrent dans quel sens vous roulerez, y compris sur le nouveau chemin.', help: 'parcours' }] },
  { v: '3.61', date: '2027-01-02', items: [
    { title: 'Un nouveau nom : Traces & Trail', text: 'L\'application change de nom, rien d\'autre ne bouge : même adresse, mêmes sorties, mêmes réglages. L\'icône déjà installée continue de fonctionner.' }] },
  { v: '3.60', date: '2027-01-02', items: [
    { title: 'Feu vert avant de partir', text: 'Ouvrez un parcours et choisissez le jour et l\'heure : météo, vent, coucher du soleil et, en été, accès aux massifs des Bouches-du-Rhône.', help: 'feuvert' }] },
  { v: '3.59', date: '2027-01-02', items: [
    { title: 'Proposer une amélioration', text: 'Une idée, un défaut ? Touchez l\'ampoule en haut de la page et dites-le. Vos demandes et leurs réponses sont dans « Réglages ».', help: 'demandes' },
    { title: 'Plus lisible dehors', text: 'Textes plus foncés et boutons plus grands, pour le plein soleil et les gants.' }] },
  { v: '3.58', date: '2027-01-02', items: [
    { title: 'Les nouveautés s\'affichent ici', text: 'Après une mise à jour importante, cet écran vous dit une seule fois ce qui a changé. Vous le retrouvez dans « Réglages ».', help: 'nouveau' }] },
  { v: '3.57', date: '2027-01-02', items: [
    { title: 'Noter un passage', text: 'En créant un tracé, touchez un sentier connu et dites s\'il est impraticable, interdit ou favori. Le tracé change aussitôt, et votre avis sert aux prochains.', help: 'passage' }] },
  { v: '3.55', date: '2027-01-02', items: [
    { title: 'Randonnée et marche', text: 'Deux sports à choisir dans « Mes sports », avec leurs propres boucles. La marche accepte la ville, la randonnée l\'évite.', help: 'sports' }] },
  { v: '3.54', date: '2027-01-02', items: [
    { title: 'Envoi vers Garmin expliqué', text: 'Le bouton « Envoyer vers Garmin » montre maintenant les étapes, sur iPhone comme sur Mac.', help: 'envoi' }] },
  { v: '3.52', date: '2027-01-02', items: [
    { title: 'Mode d\'emploi complet', text: 'Le bouton « Aide », en haut des pages, ouvre la bonne fiche, avec des exemples.' },
    { title: 'Course à pied', text: 'Un sport de plus dans « Mes sports » : allure, cœur, type de séance et boucles qui acceptent la ville.', help: 'sports' },
    { title: 'Des sorties à votre mesure', text: 'À pied, touchez « Tranquille », « Habituelle » ou « Longue » : la demande suit vos trois derniers mois.', help: 'mesure', only: 'foot' }] },
  { v: '3.50', date: '2027-01-02', items: [
    { title: 'Choisissez vos sports', text: 'L\'application ne montre que les sports choisis dans « Mes sports ». Le trail est arrivé.', help: 'sports' }] },
  { v: '3.49', date: '2027-01-02', items: [
    { title: 'Rentrer, ou donner un rendez-vous', text: 'En cas de casse ou de fatigue, touchez « Rentrer, ou aller à un point ». Vous pouvez envoyer le lieu par message.', help: 'rdv' }] },
  { v: '3.48', date: '2027-01-02', items: [
    { title: 'Chemin bloqué', text: 'Devant une barrière, touchez « Chemin bloqué devant moi » : l\'application vous ramène sur le parcours, plus loin.', help: 'bloque' }] },
];

const SHOWN = 5;      // au-delà, après une longue absence, le reste se lit dans Réglages
/** '3.56' -> 3056, pour que 3.100 vienne bien après 3.99. */
export const rank = v => { const [a, b] = String(v).split('.'); return +a * 1000 + +b; };
/** Versions qui ont quelque chose à dire à cette personne. who : voir topicsFor. */
const newsFor = who => NEWS.map(n => ({ ...n, items: n.items.filter(i => !i.only || who[i.only]) })).filter(n => n.items.length);
/** Nouveautés arrivées depuis la version déjà vue, les plus récentes d'abord. Sans version vue : depuis la 3.55, dernière version sans cet écran. */
export const unseen = (seen, who) => newsFor(who).filter(n => rank(n.v) > rank(seen || '3.55')).flatMap(n => n.items);

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rich = s => esc(s).replace(/« ([^»]+) »/g, '<b>«\u00a0$1\u00a0»</b>').replace(/ ([?!:;])/g, '\u00a0$1');
const itemHtml = (i, who) => `<li><b>${rich(i.title)}</b><p>${rich(i.text)}</p>${i.help && topicsFor(who).some(t => t.id === i.help) ? `<button class="link" data-act="help" data-v="${i.help}">Comment faire</button>` : ''}</li>`;

/** Contenu de l'écran affiché une fois après la mise à jour. */
export const newsDialog = (items, who) => `<h2 id="news-t">Nouveautés</h2><ul>${items.slice(0, SHOWN).map(i => itemHtml(i, who)).join('')}</ul>
  ${items.length > SHOWN ? '<p class="muted small">D\'autres nouveautés vous attendent dans « Réglages ».</p>' : ''}<button class="btn primary block" data-act="newsclose" autofocus>J'ai compris</button>`;

/** Page complète, ouverte depuis Réglages. */
export const newsPage = who => `<button class="back" data-act="helpclose">‹ Retour</button><div class="ph"><h1>Nouveautés</h1></div>
  ${newsFor(who).map(n => `<h2>${new Date(n.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} · version ${n.v}</h2><div class="box news"><ul>${n.items.map(i => itemHtml(i, who)).join('')}</ul></div>`).join('')}`;

// Couleurs de la charte graphique (voir CHARTE.md) : la seule liste de couleurs du code. app.css reprend celles de l'écran dans :root.
// Une couleur garde le même sens partout. Vérifier après chaque changement : node outils/verifier-charte.mjs
export const C = {
  white: '#ffffff', ink: '#14231f',
  // Avis et alertes
  like: '#065a28', ban: '#a0001c', avoid: '#1b1b1b', star: '#ffb300', starEdge: '#8a5a00',      // avoid : pointillés d'un segment interdit, noirs car le rouge d'un tracé veut dire « montée »
  // Pente du tracé ouvert
  up: '#d62828', flat: '#2f9e44', down: '#1864c7',
  // Ce que l'application propose ou que la personne pose sur la carte ; les deux suivantes distinguent la 2e et la 3e boucle
  plan: '#7b2cbf', plan2: '#0077b6', plan3: '#c2185b', old: '#7a8a84', me: '#1c6dd0',
  dfci: '#ffd60a', dfciEdge: '#4a3b00',
  // Sports
  vtt: '#d9480f', gravel: '#9a6a00', route: '#1c6dd0', rando: '#2b8a3e', marche: '#5f3dc4', trail: '#0b7285', course: '#b5179e',
  // Difficulté, de très facile à très difficile : texte blanc dessus
  lv0: '#0a5a69', lv1: '#1c6430', lv2: '#1450a0', lv3: '#a8201a', lv4: '#1b1b1b',
  // Type de séance
  ef: '#1c6430', long: '#1450a0', seuil: '#8a4600', frac: '#a8201a', vma: '#862e9c', race: '#1b1b1b',
};

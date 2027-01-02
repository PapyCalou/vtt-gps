# Charte graphique de Traces & Trail

À suivre pour chaque nouvel écran. L'application se lit dehors, en plein soleil, et se touche avec des gants. Allure : carnet de terrain, fond clair un peu vert, vert sapin.

## Les règles en bref

1. **Une couleur, un sens.** Jamais de couleur pour décorer.
2. **Lisible au soleil** : contraste de 7 pour les textes, 3 pour le bord des boutons et des champs.
3. **Touchable avec des gants** : 44 px de haut au moins, 52 px pour ce qui sert en roulant (Noter ici, guidage, chemin bloqué).
4. **Une seule action principale** (bouton vert plein) par bloc.
5. **Jamais la couleur seule** : un mot, un signe ou un trait différent l'accompagne.

## Couleurs

Écran : variables de `:root` dans `app.css`. Carte et étiquettes : `js/charte.js`. Nulle part ailleurs.

| Sens | Couleur | Où |
|---|---|---|
| Agir | sapin `--accent` | bouton principal, liens, retour |
| Choisi | encre `--ink` | filtre, sport, qualité ou destination sélectionnés |
| Favori, tout va bien | vert foncé `--like`, `--ok` | avis favori, guidage en bonne voie ; étoile ambre `--star` bordée de brun |
| Interdit, bloqué, supprimer | rouge foncé `--ban`, `--danger` | panneau, « Interdire », « Chemin bloqué », « Supprimer », hors du tracé |
| Proposé ou posé par la personne | violet `--plan` | nouvelle boucle, détour, points, notes à placer |
| Montée, plat, descente | rouge, vert, bleu `C.up`, `C.flat`, `C.down` | tracé ouvert et profil seulement |
| Ma position | bleu `C.me` | carte |
| Piste DFCI | jaune `--dfci` bordé de brun | carte et profil |

- Sur la carte, un segment interdit est en pointillés **noirs** avec un panneau rouge, car un trait rouge y veut dire « montée ».
- Chaque sport, chaque niveau de difficulté et chaque type de séance garde sa couleur, toujours à côté de son nom.
- De nuit, seules changent les variables du bloc sombre de `:root`.

## Boutons

| Classe | Usage |
|---|---|
| `.btn.primary` | l'action attendue, une par bloc |
| `.btn` | les autres actions |
| `.btn.danger` | supprimer, signaler un blocage ; demander confirmation si c'est définitif |
| `.btn.block` | toute la largeur, pour ce qui se touche dehors |
| `.chip`, `.quals`, `.seg3` | choisir ; l'état choisi porte `aria-pressed="true"` |
| `.choice` | grand choix avec dessin, titre et phrase, quand une page mène à deux ou trois autres |
| `.link` | action secondaire, sans cadre |
| `.back` | « ‹ Retour » ou « ‹ Annuler », en haut à gauche |

Un bouton commence par un verbe (« Enregistrer », « Suivre en direct ») et garde le même nom partout, aide comprise.

## Textes

- Vouvoiement, mots simples, phrases courtes, pas de mot anglais s'il en existe un français. Dire « favori » et « interdit ».
- Taille courante 15 px, 13 px au moins, 16 px dans les champs (en dessous, l'iPhone agrandit la page). Chiffres importants en `--num`, 19 px et plus ; 32 px pendant le guidage.
- Titre de page `h1`, titre de partie `h2`, contenu dans `.box`, listes en `.card`. Coins de 10 px.
- Une erreur dit quoi faire ensuite.

## Icônes

Peu, et toujours les mêmes : ★ favori, panneau interdit, ampoule (proposer une amélioration), cible (ma position), ↗ (s'ouvre ailleurs), ‹ › (retour, suite). Trait de 2 px, 22 px dans un bouton rond de 44 px. Une icône seule porte un `aria-label`. Pas d'émoji.

## Vérifier

`node outils/verifier-charte.mjs` contrôle couleurs, contrastes, tailles de texte et hauteurs déclarées. Puis regarder l'écran sur un iPhone (390 px de large), de jour et de nuit.

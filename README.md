# Traces & Trail

Nommée VTT-GPS jusqu'à la version 3.60. L'adresse, les dépôts (`vtt-gps`, `vtt-gps-donnees`), la base du navigateur, le cache, le format de sauvegarde et le « creator » des GPX gardent l'ancien nom : les changer ferait perdre les données et les réglages.

Application web personnelle pour gérer des traces GPS de VTT, gravel, route, randonnée, marche, trail et course à pied. Chacun choisit ses sports dans les réglages, avec son propre dépôt de données.

- Import de fichiers GPX (Garmin Connect, Strava, amis, sites spécialisés)
- Carte de toutes les sorties, fiche détaillée avec profil altimétrique
- Filtres par type, année, mois, pays, région, secteur, distance, dénivelé, durée et difficulté
- Parcours mémorisés pour plus tard (GPX importés, boucles créées), séparés des sorties faites, et modifiables portion par portion
- Segments favoris ou interdits, prolongés au besoin par un chemin jamais pris, en montant ou en descendant, qualifiés (difficulté, agrément, type de voie), signalés par une étoile ou par un panneau avec la raison de l'interdiction, et pris en compte dans les boucles proposées
- « Noter ici » : avis donné sur place, dicté ou aux boutons, même sans réseau, puis placé sur la sortie ; notes dictées à Siri importées depuis un fichier texte
- Boucles proposées selon le temps ou la distance, le point de départ (position actuelle ou point choisi sur la carte) et la direction voulue (nord, sud, est…), sans bateau et en évitant la mer, les grandes villes et les allers-retours inutiles
- Trail et course à pied (js/run.js) : allure, vitesse ascensionnelle, zones cardiaques, type de séance proposé (VMA, fractionné, seuil, endurance fondamentale…), statistiques par période, et boucles selon la durée ou la distance et le dénivelé voulus ; la course accepte la ville et les pistes cyclables, le trail les évite
- Randonnée (en colline, hors des villes) et marche (ville et pistes cyclables acceptées), reprises de Garmin quand elles sont choisies
- `js/fit.js` : capacités du moment à pied (sortie habituelle, limites, reprise, historique vide) ; règle la demande, prévient et classe les parcours.
- « Feu vert avant de partir » (js/ready.js) : météo, vent, coucher du soleil (Open-Meteo) et, de juin à septembre, accès aux massifs des Bouches-du-Rhône, relevé dans massifs.json par la récupération Garmin ; `node outils/verifier-feu-vert.mjs`
- « Suivre en direct » : position sur un parcours, distance restante et alerte d'écart ; « Chemin bloqué » : le parcours suivi est reconnu d'après la position, la suite est barrée et un chemin est calculé pour rejoindre le parcours plus loin, rentrer au départ ou aller à un point choisi (rendez-vous accessible en voiture, à envoyer par message), même sans réseau par les chemins déjà roulés (js/live.js)
- Mode d'emploi dans l'application (js/help.js) : avant, pendant et après la sortie, avec mise en route, toutes les possibilités et exemples ; `node outils/verifier-aide.mjs` vérifie que les boutons cités existent
- Nouveautés (js/news.js) : affichées une fois après une mise à jour, puis dans Réglages ; à chaque version, suivre les consignes en tête du fichier et lancer `node outils/verifier-nouveautes.mjs`
- Export GPX vers Garmin Connect (Edge, Epix ; sur iPhone en passant par Fichiers) ou partage vers OsmAnd
- Pistes DFCI repérées en jaune sur les sorties, les parcours et les boucles proposées (BD TOPO de l'IGN, js/dfci.js)
- Fiches vélo, vélo par défaut par pratique, carnet d'entretien
- Synchronisation facultative entre appareils via un dépôt GitHub privé

Installation par une autre personne, avec ses propres comptes : guide `kit/index.html`, en ligne sur https://papycalou.github.io/vtt-gps/kit/.
`kit/garmin_sync.py` est la copie exacte de `outils/garmin_sync.py` du dépôt de données : les recopier ensemble à chaque changement.

Les traces ne sont pas stockées dans ce dépôt : elles restent sur l'appareil,
et dans le dépôt privé choisi pour la synchronisation.

Cartographie : Leaflet, données © contributeurs OpenStreetMap, fonds OpenTopoMap, CyclOSM et IGN.
Contours des pays et régions : Natural Earth (domaine public), simplifiés par `outils/regions.mjs`.

"""Récupère les sorties Garmin Connect (API personnelle) et les ajoute à la bibliothèque VTT-GPS.

Lancé par GitHub Actions (.github/workflows/garmin.yml). La clé Garmin est lue dans la variable
d'environnement GARMIN_PERSONAL_API_KEY ; elle n'est jamais écrite dans le dépôt ni dans le journal.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRACES = ROOT / "traces"
INDEX = ROOT / "index.json"
SEANCES = ROOT / "seances.json"                 # séances de home trainer, sans trace GPS réelle
ETAT = ROOT / "garmin" / "etat.json"
JOURNAL = ROOT / "garmin" / "journal.md"
DEMANDE = ROOT / "garmin" / "demande.json"      # déposée par l'application (bouton « Récupérer mes sorties Garmin »)
REPONSE = ROOT / "garmin" / "reponse.json"      # lue par l'application, qui attend la fin de la récupération
MASSIFS = ROOT / "massifs.json"                 # accès aux massifs forestiers, lu par l'application
PROFIL = ROOT / "profil.json"                   # écrit par l'application : sports choisis dans ses réglages

# Type d'activité Garmin -> type de sortie VTT-GPS. Les activités absentes de cette table sont ignorées.
TYPES = {
    "mountain_biking": "vtt", "enduro_mtb": "vtt", "downhill_biking": "vtt", "e_bike_mountain": "vtt", "e_enduro_mtb": "vtt",
    "gravel_cycling": "gravel", "cyclocross": "gravel", "bikepacking": "gravel",
    "trail_running": "trail", "ultra_run": "trail",
    "running": "course", "street_running": "course", "track_running": "course",      # le tapis de course n'a pas de trace
    "hiking": "rando", "walking": "marche", "casual_walking": "marche", "speed_walking": "marche",
    "road_biking": "route", "cycling": "route", "e_bike_fitness": "route", "recumbent_cycling": "route", "bike_touring": "route",
}
AVEC_VELO = {"vtt", "gravel", "route"}
PIED = {"trail", "course", "rando", "marche"}      # allures lentes : seuil d'arrêt plus bas
COURSE = {"trail", "course"}              # pratiques à pied dont on garde aussi la fréquence cardiaque et la vitesse ascensionnelle
SPORTS_DEFAUT = ["vtt", "gravel", "route"]      # tant que l'application n'a pas enregistré de choix


def sports_choisis():
    """Sports dont les sorties sont reprises. Les autres sont laissés dans Garmin."""
    try:
        choix = json.loads(PROFIL.read_text("utf-8")).get("sports")
    except (OSError, ValueError):
        choix = None
    return set(choix if isinstance(choix, list) and choix else SPORTS_DEFAUT)


# ---------- Calculs, identiques à ceux de l'application (js/geo.js) ----------

def hav(a, b):
    r = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def simplifier(raw, tol):
    lat0, lon0 = raw[0][0], raw[0][1]
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110540
    xy = [((p[1] - lon0) * kx, (p[0] - lat0) * ky) for p in raw]
    garder = [False] * len(raw)
    garder[0] = garder[-1] = True
    pile = [(0, len(raw) - 1)]
    while pile:
        a, b = pile.pop()
        if b <= a + 1:
            continue
        ax, ay = xy[a]
        dx, dy = xy[b][0] - ax, xy[b][1] - ay
        long2 = dx * dx + dy * dy
        md, mi = -1.0, a
        for i in range(a + 1, b):
            px, py = xy[i][0] - ax, xy[i][1] - ay
            if long2 == 0:
                d = math.hypot(px, py)
            else:
                t = max(0.0, min(1.0, (px * dx + py * dy) / long2))
                d = math.hypot(px - t * dx, py - t * dy)
            if d > md:
                md, mi = d, i
        if md > tol:
            garder[mi] = True
            pile += [(a, mi), (mi, b)]
    return garder


def analyser(raw, lent=0.5):
    """raw : liste de (lat, lon, altitude ou None, temps en secondes ou None, …). Renvoie (points, statistiques).

    lent : vitesse en m/s sous laquelle on est à l'arrêt (plus basse à pied, où l'on grimpe parfois à 2 km/h)."""
    n = len(raw)
    a_alt = any(p[2] is not None for p in raw)
    dernier = next((p[2] for p in raw if p[2] is not None), 0.0)
    el = []
    for p in raw:
        if p[2] is not None:
            dernier = p[2]
        el.append(dernier)
    sm = []
    for i in range(n):
        a, b = max(0, i - 3), min(n, i + 4)
        sm.append(sum(el[a:b]) / (b - a))
    cum = [0.0] * n
    mov = 0.0
    for i in range(1, n):
        d = hav(raw[i - 1], raw[i])
        cum[i] = cum[i - 1] + d
        t0, t1 = raw[i - 1][3], raw[i][3]
        if t0 is not None and t1 is not None:
            dt = t1 - t0
            if 0 < dt <= 60 and d / dt > lent:
                mov += dt
    up = dn = 0.0
    ref = sm[0]
    for e in sm:
        if e - ref >= 2:
            up += e - ref
            ref = e
        elif ref - e >= 2:
            dn += ref - e
            ref = e
    pente = 0.0
    if a_alt:
        j = 0
        for i in range(n):
            while j < n - 1 and cum[j] - cum[i] < 100:
                j += 1
            d = cum[j] - cum[i]
            if d >= 100:
                pente = max(pente, (sm[j] - sm[i]) / d * 100)
    garder = simplifier(raw, 6)
    acc = 0.0
    for i in range(1, n):
        acc += cum[i] - cum[i - 1]
        if garder[i]:
            acc = 0.0
        elif acc > 150:
            garder[i] = True
            acc = 0.0
    pts = [[round(raw[i][0], 5), round(raw[i][1], 5), round(sm[i], 1)] for i in range(n) if garder[i]]
    stats = {
        "km": round(cum[-1] / 1000, 2),
        "dplus": round(up) if a_alt else None,
        "dminus": round(dn) if a_alt else None,
        "eleMin": round(min(el)) if a_alt else None,
        "eleMax": round(max(el)) if a_alt else None,
        "maxGrade": round(pente) if a_alt else None,
        "mov": round(mov) if mov > 300 else None,
        "loop": hav(raw[0], raw[-1]) < 400,
    }
    return pts, stats


def effort(raw, reps=None):
    """Mesures propres à la course, identiques à celles de l'application (js/run.js).

    fc / fx : fréquence cardiaque moyenne et maximale ; hz : secondes passées par tranche de 5 battements ;
    up : [mètres gagnés, secondes] dans les montées de 8 % ou plus, mesurées par portions de 100 m ; reps : [nombre, durée médiane] des fractions."""
    n, r = len(raw), {}
    el, dernier = [], next((p[2] for p in raw if p[2] is not None), None)
    for p in raw:
        dernier = p[2] if p[2] is not None else dernier
        el.append(dernier)
    somme = duree = maxi = 0
    tranches = {}
    for i in range(1, n):
        fc, t0, t1 = raw[i][4], raw[i - 1][3], raw[i][3]
        if not fc or t0 is None or t1 is None or not 0 < t1 - t0 <= 60:
            continue
        dt = t1 - t0
        somme, duree, maxi = somme + fc * dt, duree + dt, max(maxi, fc)
        tranches[int(fc // 5 * 5)] = tranches.get(int(fc // 5 * 5), 0) + dt
    if duree >= 300:
        r.update(fc=round(somme / duree), fx=round(maxi), hz={str(k): round(v) for k, v in sorted(tranches.items())})
    if dernier is not None and raw[0][3] is not None:
        sm = [sum(el[max(0, i - 3):i + 4]) / len(el[max(0, i - 3):i + 4]) for i in range(n)]
        gain = temps = d = s = 0.0
        a = 0
        for i in range(1, n):
            d += hav(raw[i - 1], raw[i])
            t0, t1 = raw[i - 1][3], raw[i][3]
            if t0 is not None and t1 is not None and 0 < t1 - t0 <= 60:
                s += t1 - t0
            if d >= 100:
                if sm[i] - sm[a] >= 0.08 * d and s > 0:
                    gain, temps = gain + sm[i] - sm[a], temps + s
                a, d, s = i, 0.0, 0.0
        if gain >= 30:
            r["up"] = [round(gain), round(temps)]
    if reps:
        r["reps"] = reps
    return r


# ---------- Lecture du fichier d'activité ----------

def lire_fit(octets):
    """Extrait d'un fichier FIT les points GPS, avec la fréquence cardiaque, et les fractions d'une séance programmée sur la montre."""
    import fitdecode

    k = 180 / 2 ** 31
    raw, tours = [], []
    with fitdecode.FitReader(io.BytesIO(octets)) as fit:
        for frame in fit:
            if frame.frame_type != fitdecode.FIT_FRAME_DATA or frame.name not in ("record", "lap"):
                continue
            if frame.name == "lap":
                tours.append((frame.get_raw_value("intensity", fallback=None), frame.get_value("total_timer_time", fallback=None)))
                continue
            lat = frame.get_raw_value("position_lat", fallback=None)
            lon = frame.get_raw_value("position_long", fallback=None)
            if lat is None or lon is None:
                continue
            alt = frame.get_value("enhanced_altitude", fallback=None)
            if alt is None:
                alt = frame.get_value("altitude", fallback=None)
            ts = frame.get_value("timestamp", fallback=None)
            t = ts.replace(tzinfo=ts.tzinfo or timezone.utc).timestamp() if isinstance(ts, datetime) else None
            raw.append((lat * k, lon * k, float(alt) if isinstance(alt, (int, float)) else None, t, frame.get_value("heart_rate", fallback=None)))
    return raw, fractions(tours)


def fractions(tours):
    """[nombre, durée médiane en secondes] des efforts suivis d'une récupération, ou None. tours : [(intensité FIT, secondes)]."""
    durees = sorted(d for (i, d), (suite, _) in zip(tours, tours[1:]) if i in (0, 5) and suite in (1, 4) and d)
    return [len(durees), round(durees[len(durees) // 2])] if len(durees) >= 3 else None


def points_du_zip(octets):
    """L'API renvoie une archive ZIP contenant le fichier d'origine de l'activité."""
    with zipfile.ZipFile(io.BytesIO(octets)) as z:
        fits = [n for n in z.namelist() if n.lower().endswith(".fit")]
        if not fits:
            return [], None
        return lire_fit(z.read(fits[0]))


# ---------- Bibliothèque ----------

def blob_sha(contenu: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(contenu) + contenu).hexdigest()


def commune(lat, lon):
    """Commune et rue du départ, par le service de géocodage d'OpenStreetMap (une requête par seconde au plus)."""
    try:
        url = "https://nominatim.openstreetmap.org/reverse?" + urllib.parse.urlencode(
            {"format": "jsonv2", "zoom": 17, "accept-language": "fr", "lat": lat, "lon": lon})
        req = urllib.request.Request(url, headers={"User-Agent": "vtt-gps-perso/1.0 (GitHub Actions)"})
        with urllib.request.urlopen(req, timeout=20) as r:
            a = json.load(r).get("address", {})
        ville = a.get("village") or a.get("town") or a.get("city") or a.get("municipality") or a.get("hamlet") or ""
        time.sleep(1.1)
        return ville, ", ".join(x for x in (a.get("road"), ville) if x)
    except Exception:
        return "", ""


def type_sortie(activite):
    cle = ((activite.get("activityType") or {}).get("typeKey") or "").lower()
    if cle in TYPES:
        return TYPES[cle]
    if any(m in cle for m in ("indoor", "virtual", "motor")):    # « motorcycling » contient « cycl »
        return None
    if "mountain" in cle and "bik" in cle:
        return "vtt"
    if "gravel" in cle:
        return "gravel"
    if "bik" in cle or "cycl" in cle:
        return "route"
    return None


# ---------- Séances de home trainer ----------

HOME_TRAINER = {"virtual_ride", "indoor_cycling"}


def seance(act):
    """Résumé d'une séance de home trainer, tiré de la liste des activités ; None si ce n'en est pas une.

    Zwift envoie une trace GPS inventée : elle n'est jamais lue, la séance n'arrive donc ni sur la carte ni dans les sorties.
    """
    if ((act.get("activityType") or {}).get("typeKey") or "").lower() not in HOME_TRAINER:
        return None
    def nombre(cle, decimales=0):
        v = act.get(cle)            # Garmin note 0 quand le capteur était absent
        return (round(v, decimales) if decimales else round(v)) if isinstance(v, (int, float)) and v > 0 else None
    duree = nombre("duration")
    metres = act.get("distance") or 0
    if duree and metres / duree > 60 / 3.6:      # plus de 60 km/h de moyenne : capteur mal réglé, distance inutilisable
        metres = 0
    if not duree or not act.get("startTimeLocal") or (duree < 300 and metres < 1000):     # essai ou démarrage par erreur
        return None
    nom = (act.get("activityName") or "").strip()
    s = {
        "id": str(act["activityId"]), "d": act["startTimeLocal"][:16], "n": nom.removeprefix("Zwift - ") or "Home trainer",
        "s": duree, "km": round(metres / 1000, 2) or None, "dp": nombre("elevationGain"),
        "w": nombre("avgPower"), "wn": nombre("normPower"), "wx": nombre("maxPower"), "w20": nombre("max20MinPower"),
        "fc": nombre("averageHR"), "fx": nombre("maxHR"), "c": nombre("averageBikingCadenceInRevPerMinute"), "kcal": nombre("calories"),
        "z": 1 if nom.startswith("Zwift") or act.get("manufacturer") == "ZWIFT" else None,
    }
    if not (s["km"] or s["w"] or s["c"]):    # ni distance, ni puissance, ni cadence : échauffement sur un vélo de salle, pas le home trainer
        return None
    return {k: v for k, v in s.items() if v is not None}


def sans_double(seances):
    """Une même séance enregistrée par Zwift et par la montre ne compte qu'une fois : celle de Zwift est gardée."""
    debut = lambda s: datetime.fromisoformat(s["d"]).timestamp()
    gardees = []
    for s in sorted(seances, key=lambda s: (-s.get("z", 0), -s.get("km", 0), s["d"])):
        a, b = debut(s), debut(s) + s["s"]
        if not any(min(b, debut(g) + g["s"]) - max(a, debut(g)) > 0.5 * min(s["s"], g["s"]) for g in gardees):
            gardees.append(s)
    return sorted(gardees, key=lambda s: s["d"], reverse=True)


def ranger_seances(activites, depuis):
    """Met à jour seances.json et renvoie le nombre de séances nouvelles."""
    avant = json.loads(SEANCES.read_text("utf-8"))["seances"] if SEANCES.exists() else []
    if not activites:
        return 0
    # Garmin fait foi pour la période relue ; les séances plus anciennes sont conservées.
    apres = sans_double([s for s in map(seance, activites) if s] + [s for s in avant if s["d"][:10] < depuis])
    if apres != avant:
        SEANCES.write_text(json.dumps({"v": 1, "seances": apres}, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n", "utf-8")
    connues = {s["id"] for s in avant}
    return sum(s["id"] not in connues for s in apres)


def lister(client, depuis):
    """Toutes les activités depuis la date donnée, de la plus récente à la plus ancienne."""
    toutes, debut = [], 0
    while debut < 5000:
        page = client.search_activities(start=debut, limit=100, start_date=depuis, end_date=date.today().isoformat())
        if isinstance(page, dict):
            page = page.get("activities") or page.get("activityList") or []
        if not page:
            break
        toutes += page
        if len(page) < 100:
            break
        debut += 100
    toutes.sort(key=lambda a: a.get("startTimeLocal") or "", reverse=True)
    return toutes


def synchroniser(client, depuis_force=None, maximum=40, geocoder=commune):
    TRACES.mkdir(exist_ok=True)
    ETAT.parent.mkdir(exist_ok=True)
    index = json.loads(INDEX.read_text("utf-8")) if INDEX.exists() else {"v": 1, "tracks": {}, "bikes": [], "bikesAt": 0, "defaults": {}}
    etat = json.loads(ETAT.read_text("utf-8")) if ETAT.exists() else {}
    vus = set(etat.get("vus", []))
    echecs = etat.setdefault("echecs", {})
    depuis = depuis_force or etat.get("depuis") or (date.today() - timedelta(days=365)).isoformat()
    if depuis_force:
        etat["depuis"] = depuis_force

    existantes = []
    for f in TRACES.glob("*.json"):
        try:
            t = json.loads(f.read_text("utf-8"))
            if t.get("status") == "afaire":     # parcours mémorisé : la sortie faite en le suivant n'est pas un doublon
                continue
            existantes.append((t["pts"][0], t["stats"]["km"], t["stats"].get("dplus") or 0))
        except Exception:
            continue

    bilan = {"ajoutees": [], "doublons": 0, "ignorees": 0, "sans_gps": 0, "erreurs": [], "restantes": 0}
    activites = lister(client, depuis)
    bilan["seances"] = ranger_seances(activites, depuis)
    # Sport ajouté depuis le dernier passage : ses anciennes activités, ignorées jusque-là, sont reprises.
    sports = sports_choisis()
    nouveaux = sports - set(etat.get("sports", SPORTS_DEFAUT))
    if nouveaux:
        vus -= {str(a.get("activityId")) for a in activites if type_sortie(a) in nouveaux and "g" + str(a.get("activityId")) not in index["tracks"]}
    etat["sports"] = sorted(sports)
    a_traiter = [a for a in activites if str(a.get("activityId")) not in vus]
    for n, act in enumerate(a_traiter):
        ident = str(act.get("activityId"))
        genre = type_sortie(act)
        if genre not in sports:
            vus.add(ident)
            bilan["ignorees"] += 1
            continue
        if len(bilan["ajoutees"]) >= maximum:
            bilan["restantes"] = sum(1 for a in a_traiter[n:] if type_sortie(a) in sports)
            break
        try:
            raw, reps = points_du_zip(client.download_activity(int(ident)))
            if len(raw) < 20:
                vus.add(ident)
                bilan["sans_gps"] += 1
                continue
            pts, stats = analyser(raw, 0.3 if genre in PIED else 0.5)
            if any(hav(p0, pts[0]) < 150 and abs(km - stats["km"]) < 0.3 and abs(dp - (stats["dplus"] or 0)) < 30 for p0, km, dp in existantes):
                vus.add(ident)
                bilan["doublons"] += 1
                continue
            ville, depart = geocoder(pts[0][0], pts[0][1])
            maintenant = int(time.time() * 1000)
            nom = (act.get("activityName") or "").strip() or "Sortie Garmin"
            trace = {
                "id": "g" + ident, "name": nom, "type": genre, "typeSure": True,
                "date": (act.get("startTimeLocal") or "")[:10] or None,
                "pts": pts, "stats": stats, "sector": ville or "À classer", "startLabel": depart,
                "bikeId": index.get("defaults", {}).get(genre) if genre in AVEC_VELO else None,
                "status": "fait", "diff": None, "notes": "", "garmin": int(ident),
                "createdAt": maintenant, "updatedAt": maintenant,
            }
            if genre in COURSE:
                trace["run"] = effort(raw, reps)
                # Avis de Garmin sur la séance : effet principal (AEROBIC_BASE, TEMPO…) et compétition.
                if act.get("trainingEffectLabel"):
                    trace["run"]["te"] = act["trainingEffectLabel"]
                if (act.get("eventType") or {}).get("typeKey") == "race":
                    trace["run"]["race"] = True
            contenu = json.dumps(trace, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            (TRACES / f"g{ident}.json").write_bytes(contenu)
            index["tracks"]["g" + ident] = {"u": maintenant, "sha": blob_sha(contenu)}
            existantes.append((pts[0], stats["km"], stats["dplus"] or 0))
            vus.add(ident)
            bilan["ajoutees"].append(f"{trace['date']} · {nom} · {stats['km']} km")
        except Exception as e:  # une activité illisible ne doit pas bloquer les autres
            bilan["erreurs"].append(f"activité {ident} : {type(e).__name__} {str(e)[:160]}")
            echecs[ident] = echecs.get(ident, 0) + 1
            if echecs[ident] >= 3:      # après trois échecs, on n'insiste plus sur cette activité
                vus.add(ident)

    # Réparation : toute sortie Garmin présente dans traces/ doit figurer au sommaire (sauf si elle y est marquée supprimée).
    for f in TRACES.glob("g*.json"):
        if f.stem not in index["tracks"]:
            contenu = f.read_bytes()
            index["tracks"][f.stem] = {"u": json.loads(contenu).get("updatedAt", 0), "sha": blob_sha(contenu)}

    etat["depuis"] = depuis
    etat["vus"] = sorted(vus)
    ETAT.write_text(json.dumps(etat, ensure_ascii=False, indent=1), "utf-8")
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")
    return bilan, depuis


def ecrire_journal(lignes):
    JOURNAL.parent.mkdir(exist_ok=True)
    JOURNAL.write_text("# Récupération des sorties Garmin\n\n" + "\n".join(lignes) + "\n", "utf-8")


def repondre(ok, message="", ajoutees=0, restantes=0, erreurs=0, seances=0):
    """Répond à la dernière demande de l'application, une seule fois."""
    try:
        ident = json.loads(DEMANDE.read_text("utf-8"))["id"]
        if REPONSE.exists() and json.loads(REPONSE.read_text("utf-8")).get("id") == ident:
            return
    except (OSError, ValueError, KeyError):
        return
    REPONSE.write_text(json.dumps({"id": ident, "ok": ok, "message": message, "ajoutees": ajoutees,
                                   "restantes": restantes, "erreurs": erreurs, "seances": seances}, ensure_ascii=False), "utf-8")


def relever_massifs(maintenant=None, ouvrir=urllib.request.urlopen):
    """Accès aux massifs des Bouches-du-Rhône, aujourd'hui et demain, de juin à septembre. Un échec n'arrête jamais le reste."""
    jour = ((maintenant or datetime.now(timezone.utc)) + timedelta(hours=2)).date()      # heure d'été en France
    jours = [j for j in (jour, jour + timedelta(days=1)) if 6 <= j.month <= 9]
    if not jours:
        return
    try:
        avant = json.loads(MASSIFS.read_text("utf-8"))["13"]
    except (OSError, ValueError, KeyError, TypeError):
        avant = {}
    apres = {j.isoformat(): avant[j.isoformat()] for j in jours if j.isoformat() in avant}
    for j in jours:
        try:
            demande = urllib.request.Request(f"https://www.risque-prevention-incendie.fr/static/13/import_data/{j:%Y%m%d}.json", headers={"User-Agent": "VTT-GPS"})
            with ouvrir(demande, timeout=20) as r:
                niveaux = {k: int(v[0]) for k, v in json.loads(r.read())["massifs"].items()}
            if niveaux:
                apres[j.isoformat()] = niveaux
        except Exception as e:      # pas encore publié, site en panne ou format changé : l'application dira « pas encore connu »
            print(f"Massifs du {j} : {type(e).__name__}", file=sys.stderr)
    if apres != avant:
        MASSIFS.write_text(json.dumps({"13": apres}, separators=(",", ":")), "utf-8")


def main():
    relever_massifs()
    cle = os.environ.get("GARMIN_PERSONAL_API_KEY", "").strip()
    jour = date.today().isoformat()
    if not cle:
        ecrire_journal([f"Dernier passage : {jour}", "", "Échec : le secret GARMIN_PERSONAL_API_KEY est absent du dépôt."])
        repondre(False, "la clé Garmin est absente du dépôt.")
        return 1
    try:
        from garmin_personal_api import GarminPersonalApiClient, PersonalApiAuthenticator

        with PersonalApiAuthenticator(bearer_token_cache_file=Path(tempfile.mkdtemp()) / "jeton.json") as auth:
            jeton = auth.obtain_token(cle)
        with GarminPersonalApiClient(jeton.access_token) as client:
            bilan, depuis = synchroniser(client, (os.environ.get("DEPUIS") or "").strip() or None, int(os.environ.get("MAXIMUM") or 40))
    except Exception as e:
        message = str(e).replace(cle, "***")[:300]
        ecrire_journal([f"Dernier passage : {jour}", "", f"Échec : {type(e).__name__} {message}"])
        repondre(False, message or type(e).__name__)
        print("Échec :", type(e).__name__, message, file=sys.stderr)
        return 1
    lignes = [f"Dernier passage : {jour}", f"Historique lu depuis le {depuis}", "",
              f"- Sorties ajoutées lors du dernier passage utile : {len(bilan['ajoutees'])}"]
    lignes += [f"  - {x}" for x in bilan["ajoutees"]]
    lignes += [f"- Séances de home trainer ajoutées : {bilan['seances']}",
               f"- Déjà présentes dans la bibliothèque : {bilan['doublons']}",
               f"- Activités d'un autre type (sports non choisis, home trainer…) : {bilan['ignorees']}",
               f"- Activités sans trace GPS : {bilan['sans_gps']}",
               f"- Restant à récupérer aux prochains passages : {bilan['restantes']}"]
    if bilan["erreurs"]:
        lignes += ["", "Erreurs :"] + [f"- {x}" for x in bilan["erreurs"][:20]]
    nouveau = bilan["ajoutees"] or bilan["doublons"] or bilan["erreurs"] or bilan["sans_gps"] or bilan["ignorees"] or bilan["seances"]
    if nouveau or not JOURNAL.exists() or f"Dernier passage : {jour}" not in JOURNAL.read_text("utf-8"):
        ecrire_journal(lignes)
    repondre(True, "", len(bilan["ajoutees"]), bilan["restantes"], len(bilan["erreurs"]), bilan["seances"])
    print("\n".join(lignes))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""
TÉLÉPHONE — Les alertes de Vigie sur le téléphone
=================================================

Les messages passent par ntfy.sh, un service gratuit et sans compte. Le téléphone s'abonne à un canal dont
le nom est tiré au hasard : ce nom sert de mot de passe, il faut le garder pour soi.

Ce qui part : des phrases sur une action ou un marché. Jamais un montant, une quantité ni le poids d'une ligne.

La surveillance :
  - sur Mac, une petite tâche du système (LaunchAgent) lance « telephone.py --passe » toutes les 30 minutes,
    même quand l'application est fermée ; le Mac doit être allumé et connecté ;
  - ailleurs, les passes se font seulement quand l'application est ouverte.
Chaque événement n'est envoyé qu'une fois. La nuit (22 h à 7 h), les messages arrivent sans son.
"""

import json
import os
import plistlib
import re
import secrets
import subprocess
import sys
import threading
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import requests

import chemins
import push

FICHIER = chemins.UTILISATEUR / "telephone.json"
FICHIER_ETAT = chemins.UTILISATEUR / "telephone_etat.json"
SERVEUR = "https://ntfy.sh/"
FAMILLES = {"seuils": "Les seuils de ta liste de suivi", "mouvements": "Un mouvement rare sur une de tes actions", "resultats": "Des résultats attendus le lendemain",
            "mer": "Un détroit ou le Brent qui décroche", "analystes": "Un analyste qui change d'avis",
            "actus": "Les grosses actus éco (4 par jour au plus)", "bulletin": "Le point éco du matin"}
RYTHME = {"seuils": 0, "mouvements": 0, "resultats": 3 * 3600, "mer": 3 * 3600, "analystes": 6 * 3600, "actus": 0, "bulletin": 0}      # secondes entre deux lectures
AMORCE = ("mer", "analystes", "actus")       # à la première lecture, on note l'existant sans l'envoyer
INTERVALLE = 1800
ETIQUETTE = "fr.vigie.telephone"
AGENT = Path.home() / "Library" / "LaunchAgents" / f"{ETIQUETTE}.plist"
_verrou = threading.Lock()


def _lire(fichier: Path) -> dict:
    try:
        d = json.loads(fichier.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _ecrire(fichier: Path, d: dict) -> None:
    chemins.UTILISATEUR.mkdir(parents=True, exist_ok=True)
    prov = fichier.with_suffix(f".{os.getpid()}.tmp")
    prov.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(prov, fichier)


def _nouveau_canal() -> str:
    lettres = "abcdefghjkmnpqrstuvwxyz23456789"          # sans les signes qui se confondent (l, 1, i, o, 0)
    return "vigie-" + "-".join("".join(secrets.choice(lettres) for _ in range(4)) for _ in range(4))


# ---------------------------------------------------------------------------
# Réglages
# ---------------------------------------------------------------------------
def reglages() -> dict:
    r = _lire(FICHIER)
    return {"actif": bool(r.get("actif")), "canal": r.get("canal") or "", "choix": {f: bool(r.get("choix", {}).get(f, True)) for f in FAMILLES}}


def etat() -> dict:
    e = _lire(FICHIER_ETAT)
    return {**reglages(), "push": push.etat(), "familles": FAMILLES, "fond": AGENT.exists() and _installee(), "derniere": e.get("derniere"), "problemes": e.get("problemes", []), "envois": e.get("envois", [])[-5:][::-1]}


def regler(d: dict) -> dict:
    r = reglages()
    if "actif" in d:
        r["actif"] = bool(d["actif"])
    if d.get("nouveau_canal") or (r["actif"] and not r["canal"]):
        r["canal"] = _nouveau_canal()
    r["choix"].update({f: bool(v) for f, v in (d.get("choix") or {}).items() if f in FAMILLES})
    _ecrire(FICHIER, r)
    if "actif" in d:
        (installer_agent if r["actif"] else retirer_agent)()
    return etat()


# ---------------------------------------------------------------------------
# Envoi
# ---------------------------------------------------------------------------
def envoyer(canal: str, titre: str, texte: str, silencieux: bool = False, lien: str = "") -> None:
    m = {"topic": canal, "title": titre, "message": texte, "priority": 2 if silencieux else 5}      # en priorité normale, l'iPhone n'affichait rien
    if lien.startswith("https://"):
        m["click"] = lien                            # toucher la notification ouvre l'article
    r = requests.post(SERVEUR, json=m,
                      headers={"User-Agent": "analyse-actions/1.0"}, timeout=15)
    r.raise_for_status()


def diffuser(canal: str, titre: str, texte: str, silencieux: bool = False, lien: str = "") -> None:
    """Notification de Vigie si un téléphone est relié, et ntfy tant qu'il n'a pas été coupé. ntfy reprend aussi le relais en cas de panne."""
    servi = False
    if push.abonnes():
        try:
            push.envoyer(titre, texte, silencieux, lien)
            servi = True
        except requests.RequestException:
            pass
    if servi and push.seul():
        return
    try:
        envoyer(canal, titre, texte, silencieux, lien)
    except requests.RequestException:
        if not servi:
            raise


def essai() -> dict:
    r = reglages()
    if not r["canal"]:
        raise ValueError("Active d'abord les notifications.")
    try:
        diffuser(r["canal"], "Vigie", "Tout est branché : les alertes arriveront ici.")
    except requests.RequestException:
        raise ValueError("Le message n'est pas parti : le service ne répond pas, ou tu n'es pas connecté.") from None
    return {"ok": True}


# ---------------------------------------------------------------------------
# Ce qui mérite une notification : listes de (clé, titre, texte)
# ---------------------------------------------------------------------------
def _titres() -> dict:
    import suivi
    return {l["ticker"]: l.get("nom") or l["ticker"] for l in suivi.lire(suivi.FICHIER_PF) + suivi.lire() if l.get("ticker") and l["ticker"] != "SANS_RISQUE"}


def _seuils(jour: date) -> list:
    import suivi
    suivi.verifier_alertes()
    toutes, res = suivi.lire(suivi.FICHIER_ALERTES), []
    for a in toutes:
        if a["jour"] != jour.isoformat():
            continue
        # un cours qui reste au-delà d'un seuil : prévenir au franchissement, pas chaque jour
        veille = (jour - timedelta(days=5)).isoformat()
        if a["regle"] in ("haut", "bas") and any(b["ticker"] == a["ticker"] and b["regle"] == a["regle"] and veille <= b["jour"] < a["jour"] for b in toutes):
            continue
        res.append((f"seuil-{a['ticker']}-{a['regle']}-{a['jour']}", "Seuil franchi", a["texte"]))
    return res


def _mouvements(jour: date) -> list:
    import suivi
    import vigie
    import yfinance as yf
    noms = _titres()
    if not noms:
        return []
    px = yf.download(list(noms), period="5y", auto_adjust=True, progress=False)["Close"]
    if px.dropna(how="all").empty:
        raise ValueError("cours indisponibles")
    baisses = {a["ticker"] for a in suivi.lire(suivi.FICHIER_ALERTES) if a["jour"] == jour.isoformat() and a["regle"] == "baisse"}
    res = []
    for t, nom in noms.items():
        e = vigie.ecarts(px[t]) if t in px else []
        if not len(e) or e.index[-1].date() != jour or e.rarete.iloc[-1] > vigie.SEUIL or (t in baisses and e.r.iloc[-1] < 0):
            continue
        r = float(e.r.iloc[-1])
        res.append((f"mouvement-{t}-{jour}", nom, f"{nom} {'gagne' if r > 0 else 'perd'} {suivi.fr(abs(r) * 100, 1)} % aujourd'hui, un mouvement rare pour cette action"))
    return res


def _resultats(jour: date) -> list:
    import suivi
    res = []
    for t, nom in _titres().items():
        dates = sorted(e["date"] for e in suivi._agenda_action(t) if e["type"] == "Résultats")
        if dates and dates[0] in (jour.isoformat(), (jour + timedelta(days=1)).isoformat()):
            quand = "aujourd'hui" if dates[0] == jour.isoformat() else "demain"
            res.append((f"resultats-{t}-{dates[0]}", f"Résultats {quand}", f"{nom} doit publier ses résultats {quand}. Le cours peut bouger fort."))
    return res


def _mer(jour: date) -> list:
    import flux
    return [(f"mer-{a['cle']}", "En mer" if a["id"] else "Pétrole", a["texte"]) for a in flux.alertes()]


def _analystes(jour: date) -> list:
    import avis
    res, depuis = [], (jour - timedelta(days=2)).isoformat()
    for t, nom in _titres().items():
        for a in avis.analystes(t).get("derniers", []):
            if a["sens"] and a["date"] >= depuis:
                res.append((f"avis-{t}-{a['maison']}-{a['date']}", f"Avis sur {nom}", f"{a['maison']} {'relève' if a['sens'] > 0 else 'abaisse'} son avis sur {nom} : {a['avis']}"
                            + (f", contre {a['avant']} avant" if a.get("avant") and a["avant"] != a["avis"] else "")))
    return res


# --- Actualité économique : un titre compte s'il touche à la conjoncture, aux banques centrales ou aux marchés
ACTUS_PAR_JOUR = 4
FORT = re.compile(r"\b(bce|fed|banques? centrales?|taux directeurs?|inflation|deflation|recession|krach|pib|croissance economique|chomage|droits? de douane|guerre commerciale|"
                  r"embargo|defaut de paiement|opep|petrole|brent|gaz naturel|gnl|dette publique|note souveraine|agences? de notation|fmi|frappes?|attaque aerienne|guerre(?! des)|cessez-le-feu|sanctions?|"
                  r"ormuz|canal de suez|motion de censure|shutdown)\b")
MOYEN = re.compile(r"\b(marches?|bourses?|wall street|cac 40|euro|dollar|yen|or|taux|obligations?|budget|budgetaire|deficit|dette|emploi|salaires?|consommation|prix|tarifs?|"
                   r"bercy|commission europeenne|chine|etats-unis|opa|fusion|rachat|faillite|licenciements?|suppressions? de postes|puces|semi-conducteurs|ia)\b")
PAS_UNE_NOUVELLE = re.compile(r"^[«\"“]|\?\s*$|cinq points|a surveiller|ce qui fait bouger|decryptage|scenarios|strateg|analyste|selon |tribune|chronique|podcast|entretien|portrait|horoscope|lancement")
BANALS = {"etats", "unis", "france", "europe", "chine", "russie", "marches", "contre", "apres", "avant", "entre", "leurs", "cette", "pour", "dans", "avec", "sont", "plus", "moins", "annee",
          "face", "sous", "vers", "deux", "trois", "nouveau", "nouvelle", "americains", "americaines", "francaise", "francais", "economie", "milliards", "mondial"}


def _simple(texte: str) -> str:
    import actualites
    return actualites._sans_accent(texte).replace("’", "'")


def poids_actu(titre: str) -> int:
    """0 : sans rapport avec les marchés ; 3 et plus : une nouvelle importante."""
    t = _simple(titre)
    fort, moyen = len(set(FORT.findall(t))), len(set(MOYEN.findall(t)))
    return max(0, 3 * fort + moyen - (3 if PAS_UNE_NOUVELLE.search(t) else 0))


def meme_sujet(a: str, b: str) -> bool:
    """Deux titres parlent de la même chose s'ils partagent un nom propre, ou trois mots."""
    mots = lambda x: {m for m in re.findall(r"[a-z0-9]{3,}", _simple(x)) if m not in BANALS and (len(m) > 3 or m in ("bce", "fed", "fmi", "pib"))}
    noms = lambda x: {_simple(m) for m in re.findall(r"\b[A-ZÉÈ][\w-]{2,}", x)} & mots(x)
    return bool(noms(a) & noms(b)) or len(mots(a) & mots(b)) >= 3


def _titres_recents(m: datetime, heures: float) -> list:
    """Titres publiés depuis moins de n heures, du plus important au moins important. Un sujet repris par deux journaux compte plus."""
    import actualites
    res = []
    for a in actualites.generales(60, 300):
        age = m.timestamp() - datetime.fromisoformat(a["date"]).timestamp() if a.get("date") else 1e9
        if 0 <= age + 600 and age < heures * 3600:
            res.append({**a, "poids": poids_actu(a["titre"])})
    for a in res:
        if a["poids"]:
            a["poids"] += 2 * bool({b["source"] for b in res if b["poids"] and b is not a and meme_sujet(a["titre"], b["titre"])} - {a["source"]})
    return sorted(res, key=lambda a: -a["poids"])


def _actus(m: datetime, vus: dict) -> list:
    if m.hour >= 22 or m.hour < 7:                   # la nuit, rien : le point du matin résume
        return []
    veille = (m.date() - timedelta(days=1)).isoformat()
    deja = [c[5:] for c, j in vus.items() if c.startswith("actu-") and j >= veille]
    reste = ACTUS_PAR_JOUR - sum(c.startswith("actu-") and j == m.date().isoformat() for c, j in vus.items())
    res = []
    for a in _titres_recents(m, 4):
        if len(res) >= reste or a["poids"] < 4:
            break
        if any(meme_sujet(a["titre"], d) for d in deja):
            continue
        deja.append(a["titre"])
        res.append((f"actu-{a['titre']}", a["source"], a["titre"], a.get("lien") or ""))
    return res


def sans_drapeau(pays: str) -> str:
    return re.sub(r"^\W+", "", pays or "")


def _bulletin(m: datetime, vus: dict) -> list:
    if not 7 <= m.hour < 12 or f"bulletin-{m.date()}" in vus:
        return []
    import calendrier
    jour = m.date().isoformat()
    annonces = [f"{e['heure'].replace(':', ' h ')} : {e['titre']} ({sans_drapeau(e['pays'])})" for e in calendrier.evenements() if e["date"] == jour and e["niveau"] == "High" and e["heure"]][:5]
    titres = []
    for a in _titres_recents(m, 24):
        if len(titres) == 5 or a["poids"] < 2:
            break
        if not any(meme_sujet(a["titre"], t) for t in titres):
            titres.append(a["titre"])
    if not annonces and not titres:
        raise ValueError("rien reçu")                # sources muettes : on réessaie à la passe suivante
    vus.update({f"actu-{t}": (m.date() - timedelta(days=1)).isoformat() for t in titres})      # déjà lus le matin : pas de seconde notification
    texte = ("À suivre aujourd'hui\n" + "\n".join(annonces) if annonces else "Pas de grande annonce prévue aujourd'hui") + ("\n\nÀ la une\n" + "\n".join(f"- {t}" for t in titres) if titres else "")
    return [(f"bulletin-{jour}", "Le point éco du matin", texte)]


LECTURES = {"seuils": _seuils, "mouvements": _mouvements, "resultats": _resultats, "mer": _mer, "analystes": _analystes, "bulletin": _bulletin, "actus": _actus}


# ---------------------------------------------------------------------------
# Une passe de surveillance
# ---------------------------------------------------------------------------
def passe(maintenant: datetime = None) -> list:
    """Lit ce qui a changé et envoie les nouveautés. Un message non parti sera retenté à la passe suivante."""
    r = reglages()
    if not r["actif"] or not r["canal"]:
        return []
    m = maintenant or datetime.now()
    with _verrou:
        e = _lire(FICHIER_ETAT)
        vus, lues, problemes, neuves = e.get("vus", {}), e.get("lues", {}), [], []
        for f, lire in LECTURES.items():
            if not r["choix"][f] or 0 <= m.timestamp() - lues.get(f, 0) < RYTHME[f] - 60:
                continue
            try:
                trouves = lire(m, vus) if f in ("actus", "bulletin") else lire(m.date())
            except Exception:                        # noqa: BLE001  une source en panne ne doit pas bloquer les autres
                problemes.append(f)
                continue
            if f in AMORCE and f not in lues:
                vus.update({x[0]: (m.date() - timedelta(days=1)).isoformat() for x in trouves})      # hors du compte du jour
            lues[f] = m.timestamp()
            neuves += [(f, x) for x in trouves if x[0] not in vus]
        envois = [([x], x[1], x[2], "") for f, x in neuves if f == "bulletin"]
        neuves_autres = [(f, x) for f, x in neuves if f != "bulletin"]
        if len(neuves_autres) > 3:                          # journée agitée : un seul message plutôt qu'une rafale
            n = neuves_autres
            envois.append(([x for _, x in n], f"{len(n)} alertes", "\n".join(x[2] for _, x in n[:8]) + (f"\net {len(n) - 8} autres" if len(n) > 8 else ""), ""))
        else:
            envois += [([x], x[1], x[2], x[3] if len(x) > 3 else "") for _, x in neuves_autres]
        partis, familles = [], {x[0]: f for f, x in neuves}
        for liste, titre, texte, lien in envois:
            try:
                diffuser(r["canal"], titre, texte, m.hour >= 22 or m.hour < 7, lien)
            except requests.RequestException:
                problemes.append("envoi")
                lues.update({familles[x[0]]: 1 for x in liste})      # à relire dès la prochaine passe
                continue
            vus.update({x[0]: m.date().isoformat() for x in liste})
            partis.append(texte)
        limite = (m.date() - timedelta(days=90)).isoformat()
        _ecrire(FICHIER_ETAT, {"vus": {c: j for c, j in vus.items() if j >= limite}, "lues": lues, "problemes": problemes, "derniere": m.strftime("%Y-%m-%dT%H:%M"),
                               "envois": (e.get("envois", []) + [{"quand": m.strftime("%Y-%m-%dT%H:%M"), "texte": t} for t in partis])[-30:]})
    return partis


# ---------------------------------------------------------------------------
# Tâche du système (Mac) : seulement pour l'application installée, jamais depuis le dossier de développement
# ---------------------------------------------------------------------------
def _installee() -> bool:
    return chemins.MAC and not chemins.APPLICATION_AUTONOME and chemins.DONNEES == chemins._dossier_donnees()


def installer_agent() -> bool:
    if not _installee():
        return False
    AGENT.parent.mkdir(parents=True, exist_ok=True)
    with open(AGENT, "wb") as f:
        plistlib.dump({"Label": ETIQUETTE, "ProgramArguments": [str(chemins.DONNEES / ".venv" / "bin" / "python"), str(chemins.DONNEES / "telephone.py"), "--passe"],
                       "WorkingDirectory": str(chemins.DONNEES), "StartInterval": INTERVALLE, "RunAtLoad": True, "ProcessType": "Background", "LowPriorityIO": True, "Nice": 10}, f)
    domaine = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", f"{domaine}/{ETIQUETTE}"], capture_output=True, timeout=15)
    r = subprocess.run(["launchctl", "bootstrap", domaine, str(AGENT)], capture_output=True, timeout=15)
    return r.returncode == 0


def retirer_agent() -> None:
    if not _installee():
        return
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{ETIQUETTE}"], capture_output=True, timeout=15)
    AGENT.unlink(missing_ok=True)


def demarrer() -> None:
    """Sans tâche du système (Windows, Linux, développement) : une passe toutes les 30 minutes, application ouverte."""
    def boucle():
        time.sleep(90)
        while True:
            if not (AGENT.exists() and _installee()):
                try:
                    passe()
                except Exception:                    # noqa: BLE001
                    pass
            time.sleep(INTERVALLE)
    threading.Thread(target=boucle, daemon=True).start()


if __name__ == "__main__" and "--passe" in sys.argv:
    threading.Timer(600, lambda: os._exit(1)).start()        # une connexion bloquée ne doit pas retenir la tâche
    passe()
    os._exit(0)

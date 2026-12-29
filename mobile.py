"""
MOBILE — Vigie sur l'iPhone, par le Wi-Fi de la maison
======================================================

Un second petit serveur, séparé de celui de la fenêtre, répond aux appareils du même réseau. Il n'existe que si
l'utilisateur l'active, et seulement tant que Vigie est ouverte.

  - les mêmes calculs que la fenêtre du Mac, montrés en miniature : globe, placements, marchés, actus, fiches ;
  - lecture seule : le téléphone ne peut rien modifier, à part relier ses propres notifications ;
  - un code à six chiffres, affiché sur le Mac, est demandé une fois par appareil ; cinq erreurs bloquent
    toute nouvelle tentative pendant quinze minutes ;
  - les adresses extérieures au réseau local sont refusées.
La liaison n'est pas chiffrée (HTTP) : à réserver à un réseau de confiance, pas à un Wi-Fi public.
"""

import gzip
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import subprocess
import threading
import time
from datetime import date

from flask import Flask, abort, jsonify, make_response, request, send_from_directory

import chemins

FICHIER = chemins.UTILISATEUR / "mobile.json"
PORT = 8477
ESSAIS, ATTENTE = 5, 900
DOSSIER = chemins.INTERFACE / "mobile"
POLICES = {"vigie-titre.ttf", "IBMPlexSans-Regular.woff2", "IBMPlexSans-Medium.woff2", "IBMPlexSans-SemiBold.woff2", "IBMPlexMono-Regular.woff2", "IBMPlexMono-Medium.woff2"}
OUTILS = {"d3-array.js": "tiers", "d3-geo.js": "tiers", "topojson-client.js": "tiers", "monde-110m.json": "tiers", "routes.js": ""}      # partagés avec la fenêtre du Mac
TICKER = re.compile(r"^[A-Za-z0-9^._=\-]{1,20}$")

serveur = Flask("vigie_mobile", static_folder=None)
_verrou = threading.Lock()
_marche = {"serveur": None, "erreur": ""}
_echecs = {"n": 0, "jusqu": 0.0}


# ---------------------------------------------------------------------------
# Réglages (fichier de l'utilisateur, jamais publié)
# ---------------------------------------------------------------------------
def _lire() -> dict:
    try:
        d = json.loads(FICHIER.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _ecrire(d: dict) -> None:
    chemins.UTILISATEUR.mkdir(parents=True, exist_ok=True)
    prov = FICHIER.with_suffix(".tmp")
    prov.write_text(json.dumps(d), encoding="utf-8")
    os.chmod(prov, 0o600)
    os.replace(prov, FICHIER)


def _code() -> str:
    return f"{secrets.randbelow(10 ** 6):06d}"


def _nom_local() -> str:
    if chemins.MAC:
        try:
            n = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True, timeout=5).stdout.strip()
            if n:
                return n + ".local"
        except (OSError, subprocess.SubprocessError):
            pass
    return ""


def _ip() -> str:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))              # adresse de documentation : rien n'est envoyé
            ip = s.getsockname()[0]
            return "" if ip.startswith("192.0.0.") else ip      # adresse de traduction d'un réseau tout IPv6 : injoignable de l'extérieur
        except OSError:
            return ""


_voisins = {"t": 0.0, "r": []}


def _reseaux_v6() -> list:
    """Réseaux IPv6 des cartes Wi-Fi et Ethernet du Mac : leurs adresses sont publiques, on n'accepte donc que les voisins directs."""
    if time.time() - _voisins["t"] > 30:
        r, carte = [], ""
        try:
            for l in subprocess.run(["ifconfig"], capture_output=True, text=True, timeout=5).stdout.splitlines() if chemins.MAC else []:
                if not l[:1].isspace():
                    carte = l.split(":")[0]
                m = re.match(r"\s+inet6 ([0-9a-f:]+)\S* prefixlen (\d+)", l)
                if m and re.match(r"(en|bridge)\d", carte) and int(m[2]) >= 64:
                    r.append(ipaddress.ip_network(f"{m[1]}/64", strict=False))
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        _voisins.update(t=time.time(), r=r)
    return _voisins["r"]


def _proche(adresse: str) -> bool:
    try:
        ip = ipaddress.ip_address(adresse.split("%")[0])
    except ValueError:
        return False
    ip = getattr(ip, "ipv4_mapped", None) or ip
    if ip.is_private or ip.is_loopback or ip.is_link_local:
        return True
    return ip.version == 6 and any(ip in r for r in _reseaux_v6())


def _ecoute() -> socket.socket:
    """Écoute en IPv6 et en IPv4 à la fois ; en IPv4 seul si la machine n'a pas d'IPv6."""
    for famille, hote in ((socket.AF_INET6, "::"), (socket.AF_INET, "0.0.0.0")):
        s = None
        try:
            s = socket.socket(famille, socket.SOCK_STREAM)
            if os.name != "nt":
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if famille == socket.AF_INET6:
                s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
            s.bind((hote, PORT))
            s.listen(64)
            return s
        except OSError as e:
            if s:
                s.close()
            erreur = e
    raise erreur


def _qr(texte: str) -> list:
    from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
    q = QRCode(None, QRErrorCorrectLevel.M)
    q.addData(texte)
    q.make()
    n = q.getModuleCount()
    return ["".join("1" if q.isDark(i, j) else "0" for j in range(n)) for i in range(n)]


def etat() -> dict:
    d, nom, ip = _lire(), _nom_local(), _ip()
    r = {"actif": bool(d.get("actif")), "marche": _marche["serveur"] is not None, "erreur": _marche["erreur"], "code": d.get("code", ""), "appareils": len(d.get("jetons", []))}
    if r["marche"]:
        r["adresse"] = f"http://{nom or ip}:{PORT}/"
        r["secours"] = f"http://{ip}:{PORT}/" if nom and ip else ""
        r["qr"] = _qr(r["adresse"])
    return r


def regler(d: dict) -> dict:
    with _verrou:
        r = _lire()
        if "actif" in d:
            r["actif"] = bool(d["actif"])
        if d.get("deconnecter") or not r.get("code"):
            r["code"], r["jetons"] = _code(), []      # nouveau code, et tous les appareils sont à reconnecter
            _echecs.update(n=0, jusqu=0.0)
        _ecrire(r)
    (demarrer if r.get("actif") else arreter)()
    return etat()


# ---------------------------------------------------------------------------
# Marche et arrêt
# ---------------------------------------------------------------------------
def demarrer() -> None:
    if not _lire().get("actif") or _marche["serveur"]:
        return
    from werkzeug.serving import make_server
    try:
        s = _ecoute()
    except OSError:
        _marche["erreur"] = "L'accès est déjà ouvert par une autre fenêtre de Vigie. Ferme-la, puis réactive."
        return
    with s:                                          # werkzeug garde sa propre copie de la prise
        _marche.update(serveur=make_server("::" if s.family == socket.AF_INET6 else "0.0.0.0", PORT, serveur, threaded=True, fd=s.fileno()), erreur="")
    threading.Thread(target=_marche["serveur"].serve_forever, daemon=True).start()


def arreter() -> None:
    s, _marche["serveur"] = _marche["serveur"], None
    if s:
        s.shutdown()
        s.server_close()


# ---------------------------------------------------------------------------
# Gardien : réseau local, nom d'hôte, code
# ---------------------------------------------------------------------------
def _empreinte(jeton: str) -> str:
    return hashlib.sha256(jeton.encode()).hexdigest()


def _connecte() -> bool:
    e = _empreinte(request.cookies.get("vigie", ""))
    return any(hmac.compare_digest(e, j) for j in _lire().get("jetons", []))


@serveur.before_request
def gardien():
    if not _proche(request.remote_addr or ""):
        abort(403)
    hote = request.host.rsplit(":", 1)[0].lower()
    if not (hote.endswith(".local") or hote == "localhost" or re.fullmatch(r"[\d.]+|\[[0-9a-f:]+\]", hote)):
        abort(403)                                   # un site web ne peut pas se faire passer pour ce serveur
    if request.path.startswith("/m/") and request.path != "/m/entrer" and not _connecte():
        return jsonify(erreur="code"), 401
    return None


@serveur.after_request
def entetes(r):
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["X-Frame-Options"] = "DENY"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'"
    if not request.path.startswith(("/polices/", "/outils/")):
        r.headers["Cache-Control"] = "no-store"
    if r.mimetype == "application/json" and not r.direct_passthrough and "gzip" in request.headers.get("Accept-Encoding", "") and len(r.get_data()) > 20_000:
        r.set_data(gzip.compress(r.get_data(), 5))
        r.headers["Content-Encoding"] = "gzip"
    return r


@serveur.post("/m/entrer")
def entrer():
    if not request.is_json:                          # un formulaire venu d'un autre site ne passe pas
        abort(400)
    d = request.get_json(silent=True)
    code = re.sub(r"\D", "", str(d.get("code", ""))) if isinstance(d, dict) else ""
    with _verrou:
        reste = _echecs["jusqu"] - time.time()
        if reste > 0:
            return jsonify(erreur=f"Trop d'essais. Réessaie dans {max(1, round(reste / 60))} min."), 429
        r = _lire()
        if not r.get("code") or not hmac.compare_digest(code, r["code"]):
            _echecs["n"] += 1
            if _echecs["n"] >= ESSAIS:
                _echecs.update(n=0, jusqu=time.time() + ATTENTE)
            return jsonify(erreur="Ce n'est pas le bon code."), 403
        _echecs["n"] = 0
        jeton = secrets.token_urlsafe(32)
        r["jetons"] = (r.get("jetons", []) + [_empreinte(jeton)])[-10:]
        _ecrire(r)
    rep = make_response(jsonify(ok=True))
    rep.set_cookie("vigie", jeton, max_age=365 * 86400, httponly=True, samesite="Strict")
    return rep


# ---------------------------------------------------------------------------
# Pages et données (lecture seule)
# ---------------------------------------------------------------------------
@serveur.get("/")
def page():
    return send_from_directory(DOSSIER, "index.html")


@serveur.get("/<nom>")
def fichier(nom):
    if nom not in ("app.js", "globe.js", "marches.js", "app.css", "icone.png"):
        abort(404)
    return send_from_directory(DOSSIER, nom)


@serveur.get("/outils/<nom>")
def outil(nom):
    if nom not in OUTILS:
        abort(404)
    return send_from_directory(chemins.INTERFACE / OUTILS[nom], nom, max_age=0 if nom == "routes.js" else 30 * 86400)


@serveur.get("/polices/<nom>")
def police(nom):
    if nom not in POLICES:
        abort(404)
    return send_from_directory(chemins.INTERFACE / "tiers", nom, max_age=30 * 86400)


def _donner(calcul):
    import app
    try:
        return jsonify(app._json_propre(calcul()))
    except Exception:                                # noqa: BLE001  pas de détail technique vers le réseau
        return jsonify(erreur="Les données ne répondent pas pour le moment. Réessaie dans un instant."), 503


_cours_gardes = {}


def _cours(tickers: list) -> dict:
    """Cours du jour, relus au plus toutes les deux minutes."""
    import suivi
    cle = tuple(sorted(tickers))
    v = _cours_gardes.get(cle)
    if v and time.time() - v[0] < 120:
        return v[1]
    c = suivi._cours(list(tickers))
    if tickers and not c:
        raise ValueError("cours indisponibles")
    _cours_gardes.clear()
    _cours_gardes[cle] = (time.time(), c)
    return c


def _tout() -> dict:
    import suivi
    pf, su = suivi.lire(suivi.FICHIER_PF), suivi.lire()
    c = _cours([t for t in dict.fromkeys(l["ticker"] for l in pf + su) if t != "SANS_RISQUE"])
    jour = date.today().isoformat()
    ligne = lambda l: {"ticker": l["ticker"], "nom": l.get("nom") or l["ticker"], "place": l.get("place") or "", **{k: c.get(l["ticker"], {}).get(k) for k in ("dernier", "var_jour", "jour")}}
    lignes, effet, couvert, total = [], 0.0, 0.0, sum(float(l.get("montant") or 0) for l in pf)
    for l in pf:
        m, x = float(l.get("montant") or 0), ligne(l)
        x.update(montant=m, poids=m / total if total else 0)
        if x["var_jour"] is not None:
            effet += m * x["var_jour"]
            couvert += m
        lignes.append(x)
    jours = [x["jour"] for x in lignes if x["jour"]]
    return {"total": total, "effet": effet, "variation": effet / couvert if couvert else None, "aujourdhui": bool(jours) and max(jours) == jour,
            "lignes": sorted(lignes, key=lambda x: -x["montant"]), "suivi": [ligne(l) for l in su]}


@serveur.get("/m/cours")
def m_cours():
    return _donner(_tout)


@serveur.get("/m/actus")
def m_actus():
    def calcul():
        import actualites
        import calendrier
        import telephone
        jour = date.today().isoformat()
        return {"alertes": telephone.etat()["envois"], "titres": actualites.generales(24, 120),
                "agenda": [{**{k: e[k] for k in ("date", "heure", "titre")}, "pays": telephone.sans_drapeau(e["pays"])} for e in calendrier.evenements() if e["date"] >= jour and e["niveau"] == "High"][:8]}
    return _donner(calcul)


# ---------------------------------------------------------------------------
# Les vues de Vigie en miniature : mêmes calculs que sur le Mac, allégés de ce qu'un petit écran ne montre pas
# ---------------------------------------------------------------------------
def _garder(d: dict, cles: str) -> dict:
    return {k: d.get(k) for k in cles.split()}


def _places():
    import places
    d = places.tableau()
    return {"places": d["places"], "liens": d["liens"]}


def _detroits():
    import flux
    d = flux.detroits()
    return {"fin": d["fin"], "brent": _garder(d.get("brent") or {}, "dernier date un_an"),
            "lieux": [{**_garder(l, "id nom nom_en role majeur pos sept normale"), "serie": l["serie"][-52:]} for l in d["lieux"]]}


def _avions():
    import flux
    d = flux.avions()
    return {"heure": d["heure"], "vols": [[round(v[0], 2), round(v[1], 2), *v[2:8]] for v in d["vols"]], "compagnies": [c["nom"] for c in d["compagnies"]]}


def _pays():
    import positions
    return positions.geographie()


def _macro():
    import macro
    return [{**_garder(t, "titre unite repere repere_nom lecture"), "series": [{**_garder(s, "nom dernier date il_y_a_1an"), "points": [p for p in s["points"] if p[0] >= f"{date.today().year - 10}"]} for s in t["series"]]} for t in macro.tableau()]


def _tendances():
    import postes
    return [_garder(l, "code nom classe note un_mois un_an") for l in postes.tendances(None, None, False)["lignes"]]


def _alertes():
    import vigie
    d = vigie.tableau()
    return {"jours": d["jours"], "suivis": d["suivis"], "mouvements": [_garder(m, "ticker nom date variation une_sur seances record") for m in d["mouvements"]]}


_calcul_risque = threading.Lock()


def _risque():
    import app
    import risque
    import suivi
    lignes = suivi.lire(suivi.FICHIER_PF)
    if not any(l["ticker"] != "SANS_RISQUE" for l in lignes):
        return {"vide": True}
    cle = json.dumps([[l["ticker"], l.get("montant")] for l in lignes] + [str(date.today())])
    with _calcul_risque:                              # même calcul, et même mémoire, que la vue Risque du Mac
        if app._risque.get("portefeuille", {}).get("cle") != cle:
            r = risque.analyser(lignes, lambda *a, **k: None)
            contexte = r.pop("_contexte")
            app._risque["portefeuille"] = {"cle": cle, "contexte": contexte, "resultat": app._json_propre({**r, "source": "portefeuille"})}
        r = app._risque["portefeuille"]["resultat"]
    m = r["recommandation"]
    return {"total": r["total"], "debut": r["debut"], "limitante": r.get("limitante"), "methode": m["nom"], "valide": m["valide"], "perte": r["serie"][m["cle"]][-1], "vol": r["vol_quotidienne"],
            "contributions": [_garder(c, "ticker nom poids part_risque") for c in r["contributions"]],
            "stress": [{**_garder(s, "nom debut fin perte"), "estimes": bool(s.get("estimes"))} for s in r["stress"]], "pires": r["pires_jours"][:5]}


def _simple(module: str, fonction: str):
    def calcul():
        import importlib
        return getattr(importlib.import_module(module), fonction)()
    return calcul


VUES = {"places": _places, "detroits": _detroits, "avions": _avions, "pays": _pays, "macro": _macro, "tendances": _tendances, "alertes": _alertes, "risque": _risque,
        "indices": _simple("marche", "indices"), "variations": _simple("marche", "palmares"), "actifs": _simple("marche", "actifs"), "secteurs": _simple("secteurs", "vue_ensemble"), "fictifs": _simple("fictifs", "liste")}


@serveur.get("/m/vue/<nom>")
def m_vue(nom):
    if nom not in VUES:
        abort(404)
    return _donner(VUES[nom])


@serveur.get("/m/carte/<univers>")
def m_carte(univers):
    if univers not in ("cac", "eu", "sp"):
        abort(404)

    def calcul():
        import base_fondamentale
        import marche
        if not base_fondamentale.charger(reconstruire_si_perimee=False):
            return {"preparation": True}
        return {"cases": sorted(({**_garder(a, "ticker nom capi var_jour")} for a in marche.carte(univers) if a.get("capi")), key=lambda a: -a["capi"])[:45]}
    return _donner(calcul)


@serveur.get("/m/societe/<ticker>")
def m_societe(ticker):
    """Comptes, valorisation et presse d'une action. Une partie muette n'empêche pas les autres."""
    if not TICKER.match(ticker):
        abort(404)
    t, r = ticker.upper(), {"comptes": None, "multiples": [], "presse": []}

    def calcul():
        import actualites
        import comptes
        try:
            c = comptes.annuels(t)
            r["comptes"] = {"devise": c["devise"], "annees": [x[:4] for x in c["exercices"]][-4:], **{k: c["lignes"][k][-4:] for k in ("ca", "resultat") if c["lignes"].get(k)}}
        except Exception:                            # noqa: BLE001
            pass
        try:
            r["multiples"] = [_garder(m, "nom actuel mediane inverse") for m in comptes.valorisation(t)["multiples"]]
        except Exception:                            # noqa: BLE001
            pass
        try:
            p = actualites.par_entreprise(request.args.get("nom", t)[:80], t)
            r["presse"] = [_garder(a, "titre lien source date") for a in (p.get("fr") or []) + (p.get("en") or [])][:5]
        except Exception:                            # noqa: BLE001
            pass
        return r
    return _donner(calcul)


@serveur.get("/m/notifications")
def m_notifications():
    def calcul():
        import telephone
        e = telephone.push.etat()
        return {"possible": e["possible"], "actif": telephone.reglages()["actif"], "relies": e.get("relies", 0), "cle": e.get("cle", "")}
    return _donner(calcul)


@serveur.post("/m/notifications")
def m_relier():
    """Seule écriture permise au téléphone : relier ses propres notifications."""
    if not request.is_json:
        abort(400)
    d = request.get_json(silent=True)
    import push
    try:
        return jsonify(ok=True, relies=push.relier(d.get("code", "") if isinstance(d, dict) else "")["relies"])
    except ValueError as e:
        return jsonify(erreur=str(e)), 400
    except Exception:                                # noqa: BLE001
        return jsonify(erreur="Vigie n'a pas pu relier l'iPhone. Réessaie dans un instant."), 503


_liste = []


@serveur.get("/m/chercher")
def m_chercher():
    import actualites
    simple = actualites._sans_accent
    if not _liste:
        _liste.extend((simple(a["nom"]), a["ticker"].lower(), a) for a in json.loads(chemins.liste_actions().read_text(encoding="utf-8")))
    q = simple(request.args.get("q", ""))[:40].strip()
    if not q:
        return jsonify([])
    rang = lambda n, t: 0 if t == q else 1 if n.startswith(q) else 2 if t.startswith(q) else 3 if " " + q in n else 4 if q in n else 9
    r = sorted(((rang(n, t), -(a.get("liquidite") or 0), n, a) for n, t, a in _liste if rang(n, t) < 9), key=lambda x: x[:3])[:20]
    return jsonify([{k: a.get(k) for k in ("ticker", "nom", "place")} for *_, a in r])


@serveur.get("/m/action/<ticker>")
def m_action(ticker):
    if not TICKER.match(ticker):
        abort(404)

    def calcul():
        import fiche
        f = fiche.fiche(ticker.upper())
        r, n = f["risque"], 1300                      # cinq ans de séances
        return {"ticker": f["ticker"], "nom_indice": f["nom_indice"], "dates": f["dates"][-n:], "cours": f["cours"][-n:], "indice": f["cours_indice"][-n:],
                "vol": r["vol"]["un_an"], "vol_indice": r["vol"]["un_an_indice"], "perte": r["var"]["demain"], "repli": r["repli_actuel"], "repli_max": r["repli_max"], "annees": r["annees"]}
    return _donner(calcul)


@serveur.get("/m/analystes/<ticker>")
def m_analystes(ticker):
    if not TICKER.match(ticker):
        abort(404)

    def calcul():
        import avis
        a = avis.analystes(ticker.upper())
        return {"cible": a.get("cible"), "avis": next((x for x in a.get("avis", []) if x["mois"] == 0), None), "derniers": [{k: d[k] for k in ("date", "maison", "avis", "sens")} for d in a.get("derniers", [])[:4]]}
    return _donner(calcul)

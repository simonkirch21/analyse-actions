"""
Les entreprises de chaque place financière, pour la ville en relief de l'accueil : une tour par entreprise, dont la hauteur
est la valeur en Bourse et la couleur la variation de la dernière séance. Source : filtre d'actions de Yahoo Finance.
"""

import json
import re
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import yfinance as yf
from yfinance import EquityQuery as Q

import base_fondamentale
import chemins
import yahoo
from marche import _en_cache
from portefeuille import SECTEURS_FR, infos_liste

_verrou = threading.Lock()
NOMBRE = 100                # tours par ville
DUREE = 15 * 60
# Une action étrangère simplement recopiée sur une place (Apple à Francfort) s'y échange très peu par rapport à sa valeur.
ACTIVITE = 1.5e-4

BOURSES = {"^GSPC": ["NMS", "NYQ"], "^GSPTSE": ["TOR"], "^MXX": ["MEX"], "^BVSP": ["SAO"], "^FCHI": ["PAR"], "^FTSE": ["LSE"],
           "^GDAXI": ["GER"], "^SSMI": ["EBS"], "^AEX": ["AMS"], "FTSEMIB.MI": ["MIL"], "^IBEX": ["MCE"], "^OMX": ["STO"],
           "XU100.IS": ["IST"], "^TASI.SR": ["SAU"], "^BSESN": ["NSI"], "^STI": ["SES"], "^HSI": ["HKG"], "000001.SS": ["SHH"],
           "^TWII": ["TAI"], "^KS11": ["KSC"], "^N225": ["JPX"], "^AXJO": ["ASX"]}
MONNAIES = {"^FTSE": "GBp", "^GDAXI": "EUR", "^MXX": "MXN", "^BVSP": "BRL", "^STI": "SGD"}      # ailleurs, la monnaie la plus courante
SECTEURS = ["Technology", "Financial Services", "Healthcare", "Consumer Cyclical", "Consumer Defensive", "Industrials",
            "Energy", "Basic Materials", "Communication Services", "Utilities", "Real Estate"]

_JURIDIQUE = re.compile(r"[\s,]+(incorporated|inc|corporation|corp|company|co|limited|ltd|plc|s\.?a\.?b?\.?( de c\.?v\.?)?|se|n\.?v\.?|ag|a\.?g\.?|ab|s\.?p\.?a\.?|s\.?e|kgaa|asa|oyj|holdings?|group|a\.?s\.?|\(publ\)|société anonyme|societe anonyme|aktiengesellschaft|public|pbc)\.?$", re.I)


def _joli(nom: str) -> str:
    """« Apple Inc. » devient « Apple »."""
    nom = re.sub(r"\s*\((class|cl\.?) \w+\)$", "", re.sub(r"\s+", " ", nom or "").strip(), flags=re.I)
    for _ in range(4):
        court = _JURIDIQUE.sub("", nom).rstrip(" ,.&-")
        if court == nom or len(court) < 3:
            break
        nom = court
    return nom


def _cle(nom: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", nom.lower()))


def _secteur(bourses: list, secteur: str) -> list:
    if yahoo.bloque():                                        # inutile d'insister : la ville de secours prend le relais
        raise ValueError("Yahoo Finance limite les demandes en ce moment.")
    r = yf.screen(Q("and", [Q("is-in", ["exchange", *bourses]), Q("eq", ["sector", secteur])]), sortField="intradaymarketcap", sortAsc=False, size=250)
    return [(secteur, x) for x in r.get("quotes", [])]


GARDE = chemins.DONNEES / "data" / "villes.json"
# Places couvertes par la base de l'app : de quoi bâtir la ville même quand Yahoo refuse son filtre d'actions
LOCALES = {"^GSPC": "S&P 500", "^FCHI": "Paris", "^AEX": "Amsterdam", "FTSEMIB.MI": "Milan", "^GDAXI": "Francfort (DAX)", "^FTSE": "Londres (FTSE 100)",
           "^IBEX": "Madrid (IBEX 35)", "^SSMI": "Zurich (SMI)", "^OMX": "Stockholm (OMXS30)"}


def _lire_garde() -> dict:
    try:
        return json.loads(GARDE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def _garder(d: dict) -> None:
    with _verrou:
        g = _lire_garde()
        g[d["code"]] = d
        try:
            GARDE.parent.mkdir(exist_ok=True)
            GARDE.write_text(json.dumps(g, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass


def _ville_de_secours(code: str) -> dict:
    """Valeurs en Bourse de la base de l'app et variations calculées sur les derniers cours."""
    vues, choix = set(), []
    for a in sorted(base_fondamentale.charger(False, europe=True) or [], key=lambda a: -(a.get("capi_eur") or 0)):
        cle = _cle(_joli(a["nom"]))
        if a["place"] == LOCALES.get(code) and a.get("capi_eur") and cle not in vues:
            vues.add(cle)
            choix.append(a)
    choix = choix[:NOMBRE]
    if not choix:
        raise ValueError("Yahoo Finance limite les demandes en ce moment. Réessaie dans quelques minutes.")
    c = yf.download([a["ticker"] for a in choix], period="5d", auto_adjust=False, progress=False)["Close"]
    tours, jour = [], None
    for a in choix:
        s = c[a["ticker"]].dropna() if a["ticker"] in c else []
        if len(s) >= 2:
            jour = max(jour, s.index[-1]) if jour is not None else s.index[-1]
            tours.append({"t": a["ticker"], "n": _joli(a["nom"]), "s": a.get("secteur") or "Non renseigné", "c": a["capi_eur"], "v": round(float(s.iloc[-1] / s.iloc[-2] - 1), 5)})
    if len(tours) < 5:
        raise ValueError("Yahoo Finance limite les demandes en ce moment. Réessaie dans quelques minutes.")
    return _assembler(code, "EUR", int(min(time.time(), (pd.Timestamp(jour) + pd.Timedelta(hours=16)).timestamp())), tours)


def _ville(code: str) -> dict:
    with ThreadPoolExecutor(4) as p:
        brut = [x for l in p.map(lambda s: _secteur(BOURSES[code], s), SECTEURS) for x in l]
    seuil = 0.2e-4 if code == "^TASI.SR" else ACTIVITE         # à Riyad, l'État garde presque tout Aramco : peu d'échanges, mais une vraie cotation
    connus = {t: a["nom"] for t, a in infos_liste().items()}
    vus, tours = set(), []
    monnaies = [x.get("currency") for _, x in brut if (x.get("averageDailyVolume3Month") or 0) > 0 and x["exchange"] in BOURSES[code]]
    locale = MONNAIES.get(code) or max(set(monnaies), key=monnaies.count)
    for secteur, x in sorted(brut, key=lambda y: -(y[1].get("marketCap") or 0)):
        capi, prix, var = x.get("marketCap"), x.get("regularMarketPrice"), x.get("regularMarketChangePercent")
        if not capi or not prix or var is None or x.get("currency") != locale:
            continue
        echange = prix * (x.get("averageDailyVolume3Month") or 0) / (100 if x.get("currency") in ("GBp", "ILA", "ZAc") else 1)
        nom = _joli(connus.get(x["symbol"]) or x.get("longName") or x.get("shortName") or x["symbol"])
        cle = _cle(_joli(x.get("longName") or nom))
        if echange / capi < seuil or cle in vus:              # deux catégories d'actions d'une même entreprise : une seule tour
            continue
        vus.add(cle)
        tours.append({"t": x["symbol"], "n": nom, "s": SECTEURS_FR.get(secteur, secteur), "c": float(capi), "v": round(var / 100, 5), "d": x.get("currency"),
                      "h": x.get("regularMarketTime")})
        if len(tours) == NOMBRE:
            break
    if len(tours) < 5:
        raise ValueError("Entreprises de cette place indisponibles pour le moment.")
    devise = {"GBp": "GBP"}.get(tours[0]["d"], tours[0]["d"])
    heure = max((t.pop("h") or 0) for t in tours)
    for t in tours:
        t.pop("d")
    return _assembler(code, devise, heure, tours)


def _assembler(code: str, devise: str, heure: int, tours: list) -> dict:
    total = sum(t["c"] for t in tours)
    secteurs = {}
    for t in tours:
        s = secteurs.setdefault(t["s"], {"nom": t["s"], "capi": 0.0, "gain": 0.0, "nombre": 0})
        s["capi"] += t["c"]; s["nombre"] += 1
        s["gain"] += t["c"] - t["c"] / (1 + t["v"]) if t["v"] > -1 else 0
    for s in secteurs.values():                               # variation du secteur : valeur gagnée sur valeur de la veille
        s["var"] = round(s["gain"] / (s["capi"] - s.pop("gain")), 5)
        s["part"] = round(s["capi"] / total, 4)
    return {"code": code, "devise": devise, "heure": heure, "total": total, "tours": tours,
            "secteurs": sorted(secteurs.values(), key=lambda s: -s["capi"]), "cinq": round(sum(t["c"] for t in tours[:5]) / total, 4)}


def ville(code: str) -> dict:
    if code not in BOURSES:
        raise ValueError("Place inconnue.")

    def calcul():
        try:
            if yahoo.bloque():
                raise ValueError("Yahoo Finance limite les demandes en ce moment.")
            d = _ville(code)
        except Exception:                                     # Yahoo refuse ou ne répond pas : relevé gardé s'il est récent, sinon ville de secours
            v = _lire_garde().get(code)
            if v and time.time() - v["heure"] < 4 * 86400:
                return v
            try:
                d = _ville_de_secours(code)
                _garder(d)
                return d
            except Exception:
                if v:
                    return v
                raise
        _garder(d)
        return d
    return _en_cache(f"ville_{code}", DUREE, calcul)

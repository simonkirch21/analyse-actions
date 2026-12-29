"""
Le lien entre le globe et les actions :
  - la sensibilité d'une action au pétrole : de combien elle bouge, en plus de son marché, quand le Brent bouge ;
  - le choc pétrole appliqué au portefeuille ;
  - les actions concernées par chaque détroit ;
  - le portefeuille rangé par pays.

Sensibilité : régression des variations hebdomadaires de l'action, sur cinq ans, sur celles de son indice et du Brent.
Si le lien n'est pas net (statistique de Student sous 2), il compte pour zéro : mieux vaut ne rien dire qu'afficher du bruit.
"""

import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
import yfinance as yf

import chemins
from partie3_marche import indice_par_defaut

BRENT = "BZ=F"
SANS_RISQUE = "SANS_RISQUE"
MINIMUM = 104                    # semaines nécessaires
NET = 2.0                        # statistique de Student à partir de laquelle le lien est jugé net
FICHIER_PAYS = chemins.DONNEES / "data" / "pays.json"
_verrou, _cours = threading.Lock(), {}


def _hebdo(tickers: list) -> pd.DataFrame:
    """Clôtures de fin de semaine sur cinq ans, gardées six heures. Yahoo oublie parfois un titre : on le redemande une fois."""
    maintenant = time.time()
    with _verrou:
        manque = [t for t in dict.fromkeys(tickers) if t not in _cours or maintenant - _cours[t][0] > 21600]
    for essai in range(2):
        if not manque:
            break
        d = yf.download(manque, period="5y", auto_adjust=True, progress=False)["Close"]
        d = d.to_frame(manque[0]) if isinstance(d, pd.Series) else d
        d.index = d.index.tz_localize(None) if d.index.tz is not None else d.index
        with _verrou:
            for t in manque:
                s = d[t].dropna() if t in d else pd.Series(dtype=float)
                if len(s) > 5:
                    _cours[t] = (time.time(), s.resample("W-FRI").last())
            manque = [t for t in manque if t not in _cours]
    with _verrou:
        return pd.DataFrame({t: _cours[t][1] for t in dict.fromkeys(tickers) if t in _cours})


def regression(action: pd.Series, indice: pd.Series, brent: pd.Series):
    """(part du marché, part du pétrole, Student du pétrole, semaines), ou None si l'historique est trop court."""
    x = pd.concat([action, indice, brent], axis=1).pct_change(fill_method=None).dropna()
    x = x[np.isfinite(x).all(axis=1)]
    if len(x) < MINIMUM:
        return None
    A = np.column_stack([np.ones(len(x)), x.iloc[:, 1], x.iloc[:, 2]])
    y = x.iloc[:, 0].values
    b = np.linalg.lstsq(A, y, rcond=None)[0]
    e = y - A @ b
    V = np.linalg.inv(A.T @ A) * (e @ e) / (len(y) - 3)
    return float(b[1]), float(b[2]), float(b[2] / np.sqrt(V[2, 2])), len(x)


def sensibilites(tickers: list) -> dict:
    """{ticker: {petrole, net, t, semaines, un_an}} pour chaque titre dont Yahoo donne les cours."""
    indices = {t: indice_par_defaut(t) for t in tickers}
    h = _hebdo(list(tickers) + list(indices.values()) + [BRENT])
    if BRENT not in h:
        raise ValueError("Cours du Brent indisponible pour le moment. Réessaie dans quelques minutes.")
    res = {}
    for t in tickers:
        if t not in h:
            continue
        s, i = h[t].dropna(), indices[t]
        r = regression(h[t], h[i], h[BRENT]) if i in h else None
        res[t] = {"un_an": float(s.iloc[-1] / s.iloc[-53] - 1) if len(s) > 53 else None,
                  "petrole": r[1] if r else None, "t": r[2] if r else None, "semaines": r[3] if r else len(s), "net": bool(r and abs(r[2]) >= NET)}
    return res


# ---------------------------------------------------------------------------
# Portefeuille
# ---------------------------------------------------------------------------
def _lignes() -> tuple:
    """Lignes du portefeuille avec un montant, ou le portefeuille d'exemple de la page Risque s'il est vide."""
    try:
        l = json.loads((chemins.UTILISATEUR / "portefeuille.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        l = []
    l = [x for x in l if float(x.get("montant") or 0) > 0]
    if any(x["ticker"] != SANS_RISQUE for x in l):
        return l, False
    import risque
    return risque.fonds_exemple(100_000), True


def choc() -> dict:
    lignes, exemple = _lignes()
    total = sum(float(l["montant"]) for l in lignes)
    s = sensibilites([l["ticker"] for l in lignes if l["ticker"] != SANS_RISQUE])
    res = []
    for l in lignes:
        x = {"petrole": 0.0, "net": False, "t": None} if l["ticker"] == SANS_RISQUE else s.get(l["ticker"]) or {"petrole": None, "net": False, "t": None}
        res.append({"ticker": l["ticker"], "nom": l.get("nom") or l["ticker"], "place": l.get("place") or "", "montant": float(l["montant"]), "poids": float(l["montant"]) / total,
                    "petrole": x["petrole"], "net": x["net"], "t": x["t"]})
    return {"lignes": sorted(res, key=lambda x: -abs((x["petrole"] or 0) * x["montant"]) if x["net"] else 0), "total": total, "exemple": exemple}


# pays Yahoo : nom français, longitude, latitude (là où poser le point)
PAYS = {
    "United States": ("États-Unis", -98, 39), "Canada": ("Canada", -100, 56), "Mexico": ("Mexique", -102, 24), "Brazil": ("Brésil", -52, -11), "Argentina": ("Argentine", -65, -35),
    "Chile": ("Chili", -71, -31), "Uruguay": ("Uruguay", -56, -33), "Peru": ("Pérou", -75, -10), "Colombia": ("Colombie", -73, 4), "France": ("France", 2.5, 46.7), "Germany": ("Allemagne", 10.3, 51),
    "United Kingdom": ("Royaume-Uni", -1.5, 52.8), "Ireland": ("Irlande", -8, 53.2), "Netherlands": ("Pays-Bas", 5.4, 52.3), "Belgium": ("Belgique", 4.6, 50.6), "Luxembourg": ("Luxembourg", 6.1, 49.7),
    "Switzerland": ("Suisse", 8.2, 46.8), "Austria": ("Autriche", 14.5, 47.5), "Italy": ("Italie", 12.5, 42.8), "Spain": ("Espagne", -3.7, 40), "Portugal": ("Portugal", -8.2, 39.6), "Monaco": ("Monaco", 7.4, 43.7),
    "Denmark": ("Danemark", 9.4, 56), "Sweden": ("Suède", 15.5, 61), "Norway": ("Norvège", 9, 61.3), "Finland": ("Finlande", 26, 63), "Iceland": ("Islande", -18.6, 65), "Poland": ("Pologne", 19.3, 52),
    "Czech Republic": ("Tchéquie", 15.4, 49.8), "Greece": ("Grèce", 22.5, 39.3), "Cyprus": ("Chypre", 33.2, 35), "Turkey": ("Turquie", 35, 39), "Israel": ("Israël", 34.9, 31.4), "Saudi Arabia": ("Arabie saoudite", 45, 24),
    "United Arab Emirates": ("Émirats arabes unis", 54.3, 24), "Qatar": ("Qatar", 51.2, 25.3), "South Africa": ("Afrique du Sud", 24, -29.5), "Nigeria": ("Nigeria", 8, 9.5), "Egypt": ("Égypte", 30, 27),
    "Morocco": ("Maroc", -6.5, 32), "India": ("Inde", 79, 22), "China": ("Chine", 104, 35), "Hong Kong": ("Hong Kong", 114.2, 22.3), "Taiwan": ("Taïwan", 121, 23.7), "South Korea": ("Corée du Sud", 127.8, 36.4),
    "Japan": ("Japon", 138.2, 36.4), "Singapore": ("Singapour", 103.8, 1.35), "Malaysia": ("Malaisie", 102, 4), "Indonesia": ("Indonésie", 113, -1), "Thailand": ("Thaïlande", 101, 15), "Vietnam": ("Viêt Nam", 108, 14),
    "Philippines": ("Philippines", 122, 13), "Australia": ("Australie", 134, -25), "New Zealand": ("Nouvelle-Zélande", 172, -42), "Bermuda": ("Bermudes", -64.8, 32.3), "Kazakhstan": ("Kazakhstan", 67, 48),
}


def _pays(tickers: list) -> dict:
    """Pays du siège d'après Yahoo, gardé sur le disque : il ne change presque jamais. « Fonds » pour un ETF."""
    try:
        connus = json.loads(FICHIER_PAYS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        connus = {}

    def lire(t):
        try:
            i = yf.Ticker(t).info
            return t, "Fonds" if i.get("quoteType") in ("ETF", "MUTUALFUND") else i.get("country")
        except Exception:                            # noqa: BLE001
            return t, None
    manque = [t for t in tickers if t not in connus]
    if manque:
        with ThreadPoolExecutor(5) as ex:
            connus.update({t: p for t, p in ex.map(lire, manque) if p})
        try:
            FICHIER_PAYS.parent.mkdir(parents=True, exist_ok=True)
            FICHIER_PAYS.write_text(json.dumps(connus, ensure_ascii=False, indent=0), encoding="utf-8")
        except OSError:
            pass
    return {t: connus.get(t) for t in tickers}


def geographie() -> dict:
    lignes, exemple = _lignes()
    total = sum(float(l["montant"]) for l in lignes)
    pays = _pays([l["ticker"] for l in lignes if l["ticker"] != SANS_RISQUE])
    from risque import _devises
    devises = _devises([l["ticker"] for l in lignes if l["ticker"] != SANS_RISQUE])
    groupes, hors, monnaies = {}, [], {}
    for l in lignes:
        t, m = l["ticker"], float(l["montant"])
        x = {"ticker": t, "nom": l.get("nom") or t, "place": l.get("place") or "", "poids": m / total}
        dev = devises.get(t, "EUR")
        monnaies[dev] = monnaies.get(dev, 0) + m / total
        if pays.get(t) in PAYS:
            groupes.setdefault(pays[t], []).append(x)
        else:
            hors.append({**x, "raison": "sans risque" if t == SANS_RISQUE else "fonds" if pays.get(t) == "Fonds" else "pays inconnu"})
    res = [{"pays": PAYS[p][0], "pos": PAYS[p][1:], "poids": sum(x["poids"] for x in g), "lignes": sorted(g, key=lambda x: -x["poids"])} for p, g in groupes.items()]
    return {"pays": sorted(res, key=lambda x: -x["poids"]), "hors": hors, "total": total, "exemple": exemple, "monnaies": sorted(monnaies.items(), key=lambda x: -x[1])}


# ---------------------------------------------------------------------------
# Actions concernées par un détroit : le choix des métiers est un jugement, le lien au pétrole est mesuré
# ---------------------------------------------------------------------------
METIERS = {
    "petrole": ("Producteurs de pétrole", "Un baril plus cher gonfle leurs ventes, sauf s'ils produisent derrière le détroit bloqué.",
                [("TTE.PA", "TotalEnergies"), ("SHEL.L", "Shell"), ("BP.L", "BP"), ("EQNR.OL", "Equinor"), ("XOM", "ExxonMobil"), ("CVX", "Chevron")]),
    "petroliers": ("Armateurs de pétroliers", "Une route plus longue occupe plus de navires et peut faire monter le prix du transport.",
                   [("FRO", "Frontline"), ("DHT", "DHT Holdings"), ("INSW", "International Seaways"), ("STNG", "Scorpio Tankers"), ("HAFNI.OL", "Hafnia")]),
    "gaz": ("Gaz liquéfié", "Une partie du gaz mondial voyage par bateau. Les autres vendeurs en profitent quand une route se ferme.",
            [("LNG", "Cheniere Energy"), ("FLNG", "Flex LNG"), ("GTT.PA", "GTT")]),
    "conteneurs": ("Porte-conteneurs", "Un détour rallonge le voyage et raréfie les navires : le fret monte, les coûts aussi.",
                   [("MAERSK-B.CO", "Maersk"), ("HLAG.DE", "Hapag-Lloyd"), ("ZIM", "ZIM"), ("MATX", "Matson")]),
    "vrac": ("Minerai, charbon et céréales en vrac", "Leurs revenus suivent le prix du transport en vrac.", [("SBLK", "Star Bulk"), ("GNK", "Genco")]),
    "voitures": ("Transport de voitures", "Leurs navires relient l'Asie, l'Europe et l'Amérique.", [("WAWI.OL", "Wallenius Wilhelms"), ("HAUTO.OL", "Höegh Autoliners")]),
    "aerien": ("Compagnies aériennes", "Le carburant est l'une de leurs plus grosses dépenses : un baril cher leur coûte.",
               [("AF.PA", "Air France-KLM"), ("LHA.DE", "Lufthansa"), ("IAG.L", "IAG"), ("RYA.IR", "Ryanair"), ("DAL", "Delta Air Lines")]),
    "engrais": ("Engrais et chimie", "Le gaz est leur matière première, et une partie des engrais passe par ces détroits.",
                [("YAR.OL", "Yara"), ("CF", "CF Industries"), ("NTR", "Nutrien"), ("BAS.DE", "BASF")]),
    "cereales": ("Négoce de céréales", "Les grains de la mer Noire sortent par là.", [("ADM", "Archer Daniels Midland"), ("BG", "Bunge")]),
    "mode": ("Distributeurs approvisionnés en Asie", "Leurs produits font la route Asie-Europe : un détour retarde les livraisons.", [("ITX.MC", "Inditex"), ("HM-B.ST", "H&M")]),
    "puces": ("Semi-conducteurs", "Une grande partie des puces avancées est fabriquée à Taïwan.", [("TSM", "TSMC"), ("NVDA", "Nvidia"), ("AAPL", "Apple"), ("ASML.AS", "ASML")]),
}
PAR_DETROIT = {"Strait of Hormuz": ["petrole", "petroliers", "gaz", "aerien", "engrais"], "Bab el-Mandeb Strait": ["conteneurs", "petroliers", "mode", "petrole"],
               "Suez Canal": ["conteneurs", "petroliers", "mode", "gaz"], "Malacca Strait": ["petroliers", "conteneurs", "vrac"], "Bosporus Strait": ["cereales", "petroliers", "petrole"],
               "Cape of Good Hope": ["vrac", "conteneurs", "petroliers"], "Panama Canal": ["gaz", "petroliers", "conteneurs"], "Gibraltar Strait": ["petroliers", "conteneurs", "vrac"],
               "Dover Strait": ["petroliers", "conteneurs", "voitures"], "Taiwan Strait": ["puces", "conteneurs"], "Korea Strait": ["voitures", "conteneurs", "petroliers"]}
PAR_TYPE = {"petroliers": "petroliers", "conteneurs": "conteneurs", "vrac": "vrac", "rouliers": "voitures"}


def exposees(ident: int) -> dict:
    import flux
    l = next((x for x in flux.detroits()["lieux"] if x["id"] == ident), None)
    if not l:
        raise ValueError("Détroit inconnu.")
    metiers = PAR_DETROIT.get(l["nom_en"]) or [PAR_TYPE[k] for k, v in l["mix"] if k in PAR_TYPE and v >= .15][:2]
    s = sensibilites([t for m in metiers for t, _ in METIERS[m][2]])
    try:
        miens = {x["ticker"] for x in json.loads((chemins.UTILISATEUR / "portefeuille.json").read_text(encoding="utf-8"))}
    except (OSError, json.JSONDecodeError):
        miens = set()
    return {"choisi": l["nom_en"] in PAR_DETROIT, "groupes": [{"nom": METIERS[m][0], "texte": METIERS[m][1],
            "actions": [{"ticker": t, "nom": n, "chez_toi": t in miens, **s[t]} for t, n in METIERS[m][2] if t in s]} for m in metiers]}

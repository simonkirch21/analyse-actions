"""
Postes de veille : trois tableaux de marché lus chaque jour.

  - spéculateurs : les positions déclarées chaque semaine à la CFTC (régulateur américain des marchés à terme) ;
  - saisons      : les périodes de l'année où un marché a le plus souvent bougé dans le même sens, avec un test du hasard ;
  - tendances    : une note de −100 à +100 par marché, et l'accord ou non entre les horizons et les spéculateurs.
Tout décrit le passé : aucune de ces mesures ne garantit la suite.
"""

import time

import numpy as np
import pandas as pd
import requests
import yfinance as yf

import chemins
from marche import _en_cache

# Code Yahoo, code court, nom, famille, code du contrat à la CFTC (None : pas de contrat suivi par la CFTC)
ACTIFS = [
    ("^FCHI", "CAC 40", "Actions françaises", "Indices", None), ("^STOXX50E", "ESTX 50", "Actions de la zone euro", "Indices", None),
    ("^GDAXI", "DAX", "Actions allemandes", "Indices", None), ("^FTSE", "FTSE", "Actions britanniques", "Indices", None),
    ("^GSPC", "S&P 500", "Actions américaines", "Indices", "13874A"), ("^NDX", "NASDAQ", "Technologie américaine", "Indices", "209742"),
    ("^DJI", "DOW", "30 grandes valeurs américaines", "Indices", "124603"), ("^RUT", "RUSSELL", "Petites valeurs américaines", "Indices", "239742"),
    ("^N225", "NIKKEI", "Actions japonaises", "Indices", None),
    ("EURUSD=X", "EUR", "Euro", "Devises", "099741"), ("GBPUSD=X", "GBP", "Livre sterling", "Devises", "096742"),
    ("JPYUSD=X", "JPY", "Yen", "Devises", "097741"), ("CHFUSD=X", "CHF", "Franc suisse", "Devises", "092741"),
    ("CADUSD=X", "CAD", "Dollar canadien", "Devises", "090741"), ("AUDUSD=X", "AUD", "Dollar australien", "Devises", "232741"),
    ("GC=F", "OR", "Once d'or", "Métaux", "088691"), ("SI=F", "ARGENT", "Once d'argent", "Métaux", "084691"),
    ("HG=F", "CUIVRE", "Cuivre", "Métaux", "085692"), ("PL=F", "PLATINE", "Platine", "Métaux", "076651"),
    ("CL=F", "WTI", "Pétrole américain", "Énergie", "067651"), ("BZ=F", "BRENT", "Pétrole mer du Nord", "Énergie", None),
    ("NG=F", "GAZ", "Gaz naturel américain", "Énergie", "023651"),
    ("ZW=F", "BLÉ", "Blé", "Agricole", "001602"), ("ZC=F", "MAÏS", "Maïs", "Agricole", "002602"), ("ZS=F", "SOJA", "Soja", "Agricole", "005602"),
    ("KC=F", "CAFÉ", "Café arabica", "Agricole", "083731"), ("CC=F", "CACAO", "Cacao", "Agricole", "073732"), ("SB=F", "SUCRE", "Sucre", "Agricole", "080732"),
    ("ZN=F", "US 10A", "Obligation américaine à 10 ans", "Taux", "043602"), ("BTC-USD", "BTC", "Bitcoin", "Crypto", "133741"),
]
FENETRE = 156                   # trois ans de relevés hebdomadaires : la référence des spéculateurs
ANNEES_SAISON = 15
TIRAGES = 300


def _garde(nom: str, duree: float, calcul):
    """Mémoire, puis disque, puis téléchargement. Si la source ne répond pas, on ressert la dernière version connue."""
    fichier = chemins.DONNEES / "data" / f"postes_{nom}.pkl"
    def charger():
        ancien = None
        try:
            ancien = pd.read_pickle(fichier)
            if time.time() - fichier.stat().st_mtime < duree:
                return ancien
        except Exception:
            pass
        try:
            neuf = calcul()
        except Exception:
            if ancien is None:
                raise
            return ancien
        fichier.parent.mkdir(parents=True, exist_ok=True)
        neuf.to_pickle(fichier)
        return neuf
    return _en_cache(f"postes_{nom}", 1800, charger)


def _prix() -> pd.DataFrame:
    def telecharger():
        d = yf.download([a[0] for a in ACTIFS], period="17y", auto_adjust=True, progress=False)["Close"]
        manquants = [c for c in d if d[c].notna().sum() < 700]
        if len(manquants) > 8:
            raise ValueError("Yahoo Finance limite les demandes pour le moment. Réessaie dans quelques minutes.")
        d.index = d.index.tz_localize(None)
        for code in manquants:                                           # Yahoo oublie parfois un marché dans un envoi groupé
            x = yf.download(code, period="17y", auto_adjust=True, progress=False)
            if len(x) > 700:
                x.index = x.index.tz_localize(None)
                d[code] = x["Close"].squeeze().reindex(d.index)
        return d.loc[:, d.notna().sum() >= 700].dropna(how="all")
    return _garde("prix", 6 * 3600, telecharger)


def _serie(code: str) -> pd.Series:
    """Cours d'un marché de la liste, ou d'une action ajoutée par l'utilisateur."""
    if code in [a[0] for a in ACTIFS]:
        p = _prix()
        if code in p:
            return p[code].dropna()
        raise ValueError(f"{code} : cours indisponibles.")
    def charger():
        d = yf.download(code, period="17y", auto_adjust=True, progress=False)
        if d.empty:
            raise ValueError(f"Pas de cours pour {code}.")
        s = d["Close"].squeeze().dropna()
        s.index = s.index.tz_localize(None)
        return s
    return _en_cache(f"postes_{code}", 3 * 3600, charger)


def _actifs(ticker: str = None, nom: str = None) -> list:
    if ticker and ticker not in [a[0] for a in ACTIFS]:
        return [(ticker, ticker.split(".")[0], nom or ticker, "Action", None)] + ACTIFS
    return ACTIFS


def _n(x, d=4):
    return None if x is None or not np.isfinite(x) else round(float(x), d)


# =====================================================================
# Spéculateurs
# =====================================================================
def _cot() -> pd.DataFrame:
    """Positions des spéculateurs (« non-commercial ») : une ligne par contrat et par semaine, dix ans."""
    def charger():
        codes = ",".join(f"'{a[4]}'" for a in ACTIFS if a[4])
        depuis = (pd.Timestamp.today() - pd.DateOffset(years=10)).strftime("%Y-%m-%d")
        r = requests.get("https://publicreporting.cftc.gov/resource/6dca-aqww.json", timeout=40, params={
            "$select": "cftc_contract_market_code as code,report_date_as_yyyy_mm_dd as date,open_interest_all as oi,"
                       "noncomm_positions_long_all as longs,noncomm_positions_short_all as shorts",
            "$where": f"report_date_as_yyyy_mm_dd > '{depuis}' AND cftc_contract_market_code in({codes})", "$limit": 50000})
        r.raise_for_status()
        d = pd.DataFrame(r.json())
        d["date"] = pd.to_datetime(d["date"])
        d[["oi", "longs", "shorts"]] = d[["oi", "longs", "shorts"]].astype(float)
        d["net"] = (d["longs"] - d["shorts"]) / d["oi"] * 100
        return d.drop_duplicates(["code", "date"]).sort_values("date")
    return _garde("cot", 6 * 3600, charger)


def _rang(s: pd.Series, n: int = FENETRE) -> pd.Series:
    """Place de chaque valeur parmi les n précédentes, de 0 (la plus basse) à 100 (la plus haute)."""
    return s.rolling(n, min_periods=min(n, 104)).apply(lambda x: (x[:-1] < x[-1]).mean() * 100, raw=True)


def _apres_extreme(rang: pd.Series, cours: pd.Series, haut: bool) -> dict:
    """Ce que le cours a fait dans les 13 semaines suivant chaque entrée dans une zone extrême."""
    zone = rang >= 90 if haut else rang <= 10
    entrees = zone[zone & ~zone.shift(1, fill_value=False)].index
    suites, dernier = [], None
    for e in entrees:
        if dernier is not None and (e - dernier).days < 91:      # épisodes distincts seulement
            continue
        i = cours.index.searchsorted(e + pd.Timedelta(days=4))   # relevé du mardi, publié le vendredi soir
        j = cours.index.searchsorted(e + pd.Timedelta(days=95))
        if j < len(cours) and cours.iloc[i] > 0:
            suites.append(float(cours.iloc[j] / cours.iloc[i] - 1))
            dernier = e
    return {"n": len(suites), "baisses": int(sum(x < 0 for x in suites)), "moyenne": _n(np.mean(suites)) if suites else None}


def speculateurs() -> dict:
    d = _cot()
    lignes = []
    for code, court, nom, classe, contrat in ACTIFS:
        x = d[d["code"] == contrat].set_index("date") if contrat else None
        if x is None or len(x) < 120:
            continue
        if code not in _prix():
            continue
        net, cours = x["net"], _serie(code)
        rang = _rang(net)
        ref = net.iloc[-FENETRE:]
        diff = np.sign(net.diff().fillna(0)).to_numpy()
        suite = 1
        while suite < len(diff) and diff[-suite - 1] == diff[-1]:
            suite += 1
        hebdo = cours.reindex(net.index, method="ffill")
        var = lambda n: _n(cours.iloc[-1] / cours.iloc[-n - 1] - 1)
        p = float(rang.iloc[-1])
        lignes.append({
            "code": code, "court": court, "nom": nom, "classe": classe, "net": _n(net.iloc[-1], 1), "rang": _n(p, 0),
            "s1": _n(net.iloc[-1] - net.iloc[-2], 1), "s4": _n(net.iloc[-1] - net.iloc[-5], 1), "s13": _n(net.iloc[-1] - net.iloc[-14], 1),
            "ecart": _n((net.iloc[-1] - ref.mean()) / ref.std(), 1), "suite": int(suite * diff[-1]), "cours4": var(20), "cours1": var(5),
            "longs": int(x["longs"].iloc[-1]), "shorts": int(x["shorts"].iloc[-1]),
            "dlongs": int(x["longs"].iloc[-1] - x["longs"].iloc[-2]), "dshorts": int(x["shorts"].iloc[-1] - x["shorts"].iloc[-2]),
            "bande": [_n(v, 0) for v in rang.iloc[-52:]], "dates": [str(t.date()) for t in net.index[-FENETRE:]],
            "h_net": [_n(v, 1) for v in ref], "h_cours": [_n(v, 5) for v in hebdo.iloc[-FENETRE:]], "h_rang": [_n(v, 0) for v in rang.iloc[-FENETRE:]],
            "extreme": "haut" if p >= 90 else "bas" if p <= 10 else None,
            "apres_haut": _apres_extreme(rang, cours, True), "apres_bas": _apres_extreme(rang, cours, False)})
    familles = []
    for f in dict.fromkeys(l["classe"] for l in lignes):
        g = [l for l in lignes if l["classe"] == f]
        n = min(len(l["h_rang"]) for l in g)
        familles.append({"nom": f, "n": len(g), "rang": _n(np.mean([l["rang"] for l in g]), 0),
                         "histoire": [_n(v, 0) for v in np.nanmean([[np.nan if v is None else v for v in l["h_rang"][-min(n, 52):]] for l in g], axis=0)],
                         "extremes": [{"court": l["court"], "sens": l["extreme"]} for l in g if l["extreme"]]})
    return {"date": str(d["date"].max().date()), "lignes": lignes, "familles": familles, "calcule": time.time()}


# =====================================================================
# Saisons
# =====================================================================
RECUL, HORIZON = 7, 90
DEPARTS = np.arange(0, RECUL + HORIZON + 1, 2)
LONGUEURS = np.arange(10, 61, 5)


def _force(r: np.ndarray) -> np.ndarray:
    """Moyenne rapportée à son erreur (statistique t), sur l'axe des années."""
    n = r.shape[0]
    return r.mean(0) / (r.std(0, ddof=1) / np.sqrt(n) + 1e-9)


def _saison(s: pd.Series, graine: int):
    """La fenêtre la plus régulière des 90 prochains jours, et sa rareté face à des calendriers mélangés au hasard."""
    log = np.log(s[s > 0]).resample("D").last().ffill()
    ancre = pd.Timestamp.today().normalize() - pd.Timedelta(days=RECUL)
    annees = []
    for k in range(1, ANNEES_SAISON + 1):
        a = ancre - pd.DateOffset(years=k)
        if a - pd.Timedelta(days=1) < log.index[0]:
            break
        x = log.reindex(pd.date_range(a - pd.Timedelta(days=1), periods=366)).ffill()
        if x.isna().any():
            break
        annees.append((a.year, np.diff(x.to_numpy())))
    if len(annees) < 10:
        return None
    R = np.array([x for _, x in annees])                                    # années x 365 jours
    D, L = np.meshgrid(DEPARTS, LONGUEURS, indexing="ij")
    def fenetres(jours):
        c = np.concatenate([np.zeros((len(jours), 1)), np.cumsum(np.concatenate([jours, jours[:, :200]], axis=1), axis=1)], axis=1)
        return c[:, D + L] - c[:, D]
    vraies = fenetres(R)
    t = _force(vraies)
    # Le hasard : on fait tourner chaque année de son côté, puis on refait la même recherche
    alea = np.random.default_rng(graine)
    records = []
    for _ in range(TIRAGES):
        decal = alea.integers(0, 365, len(R))
        records.append(np.abs(_force(fenetres(np.array([np.roll(x, d) for x, d in zip(R, decal)])))).max())
    i, j = np.unravel_index(np.abs(t).argmax(), t.shape)
    debut, duree = int(DEPARTS[i]), int(LONGUEURS[j])
    sens = 1 if t[i, j] > 0 else -1
    r = np.expm1(vraies[:, i, j])
    chemins = np.expm1(np.cumsum(R[:, debut:debut + duree], axis=1))
    contre = (chemins * sens).min(axis=1)
    d0 = ancre + pd.Timedelta(days=debut)
    en_cours = None
    if d0 <= pd.Timestamp.today():
        base = s[s.index < d0]
        en_cours = float(s.iloc[-1] / base.iloc[-1] - 1) if len(base) else None
    return {"debut": str(d0.date()), "fin": str((d0 + pd.Timedelta(days=duree)).date()), "jours": duree, "sens": sens,
            "reussites": int((r * sens > 0).sum()), "annees": len(r), "moyenne": _n(r.mean()), "mediane": _n(np.median(r)),
            "meilleure": _n((r * sens).max() * sens), "pire": _n((r * sens).min() * sens), "contre_moy": _n(contre.mean()), "contre_pire": _n(contre.min()),
            "rarete": _n((np.array(records) < abs(t[i, j])).mean() * 100, 0), "force": _n(abs(t[i, j]), 2), "en_cours": _n(en_cours),
            "detail": [{"an": int((pd.Timestamp(d0) - pd.DateOffset(years=k + 1)).year), "v": _n(v)} for k, v in enumerate(r)][::-1],
            "chemin": [0.0] + [_n(v) for v in chemins.mean(axis=0)]}


def saisons(ticker: str = None, nom: str = None, seul: bool = False) -> dict:
    def une(a, k):
        try:
            x = _saison(_serie(a[0]), k + 1)
        except ValueError:
            x = None
        return {"code": a[0], "court": a[1], "nom": a[2], "classe": a[3], **x} if x else None
    def marches():
        _prix()
        return [x for k, a in enumerate(ACTIFS) if (x := une(a, k))]
    lignes = [] if seul else list(_en_cache("postes_saisons", 6 * 3600, marches))
    absent = None
    if ticker and not any(l["code"] == ticker for l in lignes):
        x = _en_cache(f"postes_saison_{ticker}", 6 * 3600, lambda: une(_actifs(ticker, nom)[0], 99))
        if x:
            lignes.insert(0, x)
        else:
            absent = f"{nom or ticker} n'a pas dix ans de cotation : impossible de juger une saison."
    return {"lignes": lignes, "recherches": int(DEPARTS.size * LONGUEURS.size), "tirages": TIRAGES, "horizon": HORIZON,
            "aujourdhui": str(pd.Timestamp.today().date()), "absent": absent}


# =====================================================================
# Tendances
# =====================================================================
def _note(z):
    """Ramène un mouvement mesuré en écarts-types sur une échelle de −100 à +100."""
    return 100 * np.tanh(z / 1.5)


def _tendance(a: tuple, cot) -> dict:
    try:
        s = _serie(a[0]).iloc[-900:]
    except ValueError:
        return None
    if len(s) < 330:
        return None
    r = np.log(s).diff()
    vol = r.rolling(126).std()
    axes = {"court": _note((np.log(s) - np.log(s.shift(21))) / (vol * np.sqrt(21))),
            "moyen": _note((np.log(s) - np.log(s.shift(126))) / (vol * np.sqrt(126))),
            "long": _note((np.log(s) - np.log(s.rolling(200).mean())) / (vol * np.sqrt(100)))}
    if a[4] and cot is not None:
        x = cot[cot["code"] == a[4]].set_index("date")["net"]
        if len(x) > 160:
            rang = _rang(x).dropna()
            rang.index = rang.index + pd.Timedelta(days=4)              # connu à partir de la séance suivant la publication
            axes["speculateurs"] = ((rang - 50) * 2).reindex(s.index, method="ffill")
    T = pd.DataFrame(axes).dropna()
    total = T.mean(axis=1)
    histoire = total.iloc[-90:]
    noms = ("court", "moyen", "long", "speculateurs")
    return {"code": a[0], "court": a[1], "nom": a[2], "classe": a[3], "note": _n(total.iloc[-1], 0), "bouge": _n(total.iloc[-1] - total.iloc[-6], 1),
            "axes": {k: _n(T[k].iloc[-1], 0) if k in T else None for k in noms},
            "avant": {k: _n(T[k].iloc[-6], 0) if k in T else None for k in noms},
            "dates": [str(t.date()) for t in histoire.index], "histoire": [_n(v, 0) for v in histoire],
            "h_axes": {k: [_n(v, 0) for v in T[k].iloc[-90:]] for k in T}, "un_mois": _n(s.iloc[-1] / s.iloc[-22] - 1), "un_an": _n(s.iloc[-1] / s.iloc[-253] - 1),
            "vol": _n(r.iloc[-20:].std() * np.sqrt(252))}


def tendances(ticker: str = None, nom: str = None, seul: bool = False) -> dict:
    def marches():
        _prix()
        try:
            cot = _cot()
        except Exception:
            cot = None                                                  # sans la CFTC, la note repose sur les cours seuls
        return [x for a in ACTIFS if (x := _tendance(a, cot))]
    lignes = [] if seul else list(_en_cache("postes_tendances", 3 * 3600, marches))
    if ticker and not any(l["code"] == ticker for l in lignes):
        x = _en_cache(f"postes_tendance_{ticker}", 3 * 3600, lambda: _tendance(_actifs(ticker, nom)[0], None))
        if x:
            lignes.insert(0, x)
    return {"lignes": lignes, "date": max((l["dates"][-1] for l in lignes), default=None)}


# =====================================================================
# Publications d'une entreprise, et voisins de marché de la page « action »
# =====================================================================
def publications(ticker: str) -> dict:
    from partie3_marche import indice_par_defaut
    import interpretation
    import resultats
    import suivi
    def calcul():
        i = indice_par_defaut(ticker)
        r = resultats.analyser(ticker, i)
        s = _serie(ticker).iloc[-252:]
        return {"ticker": ticker, "indice": interpretation.nom_indice(i), "agenda": suivi._agenda_action(ticker), "resultats": r,
                "seance": _n(s.pct_change().abs().median())}
    return _en_cache(f"postes_pub_{ticker}", 3600, calcul)


REPERES = [a for a in ACTIFS if a[1] in ("CAC 40", "ESTX 50", "DAX", "S&P 500", "NASDAQ", "NIKKEI", "EUR", "GBP", "JPY", "OR", "CUIVRE", "WTI", "BRENT", "GAZ", "US 10A", "BTC")]


def voisins(ticker: str) -> dict:
    """Entreprises comparables et grands marchés : leur dernière séance, et à quel point ils bougent avec l'action (deux ans, par semaine)."""
    import base_fondamentale
    import suivi
    def calcul():
        base = base_fondamentale.charger(reconstruire_si_perimee=False)
        pairs = base_fondamentale.concurrents(ticker, 12, reconstruire=False) if base and any(a["ticker"] == ticker for a in base) else []
        codes = [ticker] + [p["ticker"] for p in pairs] + [a[0] for a in REPERES]
        d = yf.download(codes, period="2y", auto_adjust=True, progress=False)["Close"]
        hebdo = d.ffill().resample("W-FRI").last().pct_change(fill_method=None)
        def tuile(code, court, nom):
            s = d[code].dropna() if code in d else []
            if len(s) < 60:
                return None
            return {"code": code, "court": court, "nom": nom, "var": _n(s.iloc[-1] / s.iloc[-2] - 1), "lien": _n(hebdo[code].corr(hebdo[ticker]), 2)}
        groupes = [("Même métier", [tuile(p["ticker"], p["ticker"].split(".")[0], p["nom"]) for p in pairs])]
        for f in dict.fromkeys(a[3] for a in REPERES):
            groupes.append((f, [tuile(a[0], a[1], a[2]) for a in REPERES if a[3] == f]))
        if not any(l and any(l) for _, l in groupes):
            raise ValueError("Yahoo Finance limite les demandes pour le moment.")
        return {"groupes": [{"nom": n, "tuiles": [t for t in l if t]} for n, l in groupes if any(l)], "agenda": suivi._agenda_action(ticker)}
    return _en_cache(f"postes_voisins_{ticker}", 1800, calcul)



# Bourse d'un titre d'après la fin de son code Yahoo. Un code sans point est coté aux États-Unis.
BOURSES = {"PA": "^FCHI", "L": "^FTSE", "DE": "^GDAXI", "F": "^GDAXI", "SW": "^SSMI", "AS": "^AEX", "MI": "FTSEMIB.MI", "MC": "^IBEX", "ST": "^OMX",
           "IS": "XU100.IS", "SR": "^TASI.SR", "BO": "^BSESN", "NS": "^BSESN", "SI": "^STI", "HK": "^HSI", "SS": "000001.SS", "TW": "^TWII", "KS": "^KS11",
           "T": "^N225", "AX": "^AXJO", "TO": "^GSPTSE", "MX": "^MXX", "SA": "^BVSP"}
AILLEURS = {"BR": ("Bruxelles", 4.35, 50.85), "LS": ("Lisbonne", -9.14, 38.72), "OL": ("Oslo", 10.75, 59.91), "IR": ("Dublin", -6.26, 53.35),
            "CO": ("Copenhague", 12.57, 55.68), "HE": ("Helsinki", 24.94, 60.17), "VI": ("Vienne", 16.37, 48.21)}


def carte(ticker: str) -> dict:
    """La Bourse du titre et son lien avec chaque grande place (corrélation des rendements hebdomadaires sur deux ans)."""
    import places
    def calcul():
        c = yf.download(ticker, period="2y", auto_adjust=True, progress=False)["Close"]
        s = (c.iloc[:, 0] if isinstance(c, pd.DataFrame) else c).dropna()
        if len(s) < 120:
            raise ValueError("Historique trop court pour relier ce titre aux places financières.")
        hebdo = lambda x: x.dropna().resample("W-FRI").last().pct_change(fill_method=None)
        moi, d = hebdo(s), places._cours()
        return {p[0]: _n(moi.corr(hebdo(d[p[0]]), min_periods=60), 2) for p in places.PLACES if p[0] in d}
    liens, monde = _en_cache(f"postes_carte_{ticker}", 6 * 3600, calcul), places.tableau()["places"]
    fin = ticker.rsplit(".", 1)[1] if "." in ticker else ""
    code = BOURSES.get(fin) if fin else "^GSPC"
    chez = next((p for p in monde if p["code"] == code), None)
    siege = {"code": code, "ville": chez["ville"], "lon": chez["lon"], "lat": chez["lat"]} if chez else None
    if fin in AILLEURS:
        siege = dict(zip(("ville", "lon", "lat"), AILLEURS[fin]), code=None)
    return {"siege": siege, "places": [{**p, "lien": liens.get(p["code"])} for p in monde if liens.get(p["code"]) is not None]}


if __name__ == "__main__":
    t = time.time()
    s = speculateurs()
    print(s["date"], len(s["lignes"]), "contrats", [(l["court"], l["net"], l["rang"]) for l in s["lignes"][:6]], f"{time.time() - t:.1f} s"); t = time.time()
    s = saisons("TTE.PA", "TotalEnergies")
    for l in sorted(s["lignes"], key=lambda l: -l["rarete"])[:6] + s["lignes"][:1]:
        print(l["court"], l["debut"], l["fin"], l["sens"], f"{l['reussites']}/{l['annees']}", l["moyenne"], "rareté", l["rarete"])
    print(f"{time.time() - t:.1f} s"); t = time.time()
    s = tendances("TTE.PA", "TotalEnergies")
    print(s["date"], [(l["court"], l["note"], l["axes"]) for l in s["lignes"][:4]], f"{time.time() - t:.1f} s"); t = time.time()
    print(publications("AAPL")["agenda"], [(g["nom"], len(g["tuiles"])) for g in voisins("TTE.PA")["groupes"]], f"{time.time() - t:.1f} s")

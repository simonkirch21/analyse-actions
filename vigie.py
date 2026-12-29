"""
VIGIE — Ce qui sort de l'ordinaire sur les marchés
==================================================

Une baisse de 2 % est banale pour une action technologique, exceptionnelle pour l'euro/dollar.
On divise donc chaque variation par la volatilité que l'on prévoyait LA VEILLE (EWMA, comme dans
risque.py) : on obtient un écart en « sigmas », comparable d'un actif à l'autre.

  - Rareté : part des séances passées où l'actif a bougé au moins autant (« 1 séance sur 200 »)
  - Régime de volatilité : volatilité des 20 dernières séances, située dans l'historique de l'actif
  - En même temps : les autres actifs dont le mouvement était lui aussi inhabituel ce jour-là

La vigie montre ce qui a bougé ensemble. Elle ne dit pas ce qui a causé quoi.
"""

import json
import threading
import time

import numpy as np
import pandas as pd
import yfinance as yf

import chemins
from risque import LAMBDA, variance_garch

UNIVERS = [
    ("^FCHI", "CAC 40", "Indices"), ("^STOXX50E", "Euro Stoxx 50", "Indices"), ("^GDAXI", "DAX", "Indices"),
    ("^FTSE", "FTSE 100", "Indices"), ("^GSPC", "S&P 500", "Indices"), ("^IXIC", "Nasdaq", "Indices"), ("^N225", "Nikkei 225", "Indices"),
    ("EURUSD=X", "Euro / dollar", "Devises"), ("EURGBP=X", "Euro / livre", "Devises"), ("EURCHF=X", "Euro / franc suisse", "Devises"),
    ("USDJPY=X", "Dollar / yen", "Devises"), ("GC=F", "Or", "Matières premières"), ("BZ=F", "Pétrole Brent", "Matières premières"),
    ("HG=F", "Cuivre", "Matières premières"), ("NG=F", "Gaz naturel", "Matières premières"),
    ("TLT", "Obligations américaines longues", "Obligations"), ("HYG", "Obligations d'entreprises à risque", "Obligations"),
]
SEUIL = 0.01                # inhabituel : ce que l'actif ne fait qu'une séance sur 100
SEUIL_ENSEMBLE = 0.05       # « a bougé en même temps » : une séance sur 20
JOURS_AFFICHES = 30
MINIMUM = 500               # séances nécessaires pour parler de rareté
_cache, _verrou = {}, threading.Lock()


def _univers() -> list:
    """Marchés suivis + actions du portefeuille et de la liste de suivi."""
    res, vus = list(UNIVERS), {t for t, _, _ in UNIVERS}
    for fichier, groupe in (("portefeuille.json", "Mon portefeuille"), ("suivi.json", "Ma liste de suivi")):
        try:
            lignes = json.loads((chemins.UTILISATEUR / fichier).read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        for l in lignes:
            t = l.get("ticker")
            if t and t != "SANS_RISQUE" and t not in vus:
                vus.add(t)
                res.append((t, l.get("nom") or t, groupe))
    return res


def ecarts(prix: pd.Series) -> pd.DataFrame:
    """Rendement, écart en sigmas et rareté de chaque séance. La rareté compare au seul passé."""
    p = prix.dropna()
    p = p[p > 0]
    r = p.pct_change().dropna()
    r = r[r != 0]                                                   # jours fériés prolongés par Yahoo
    if len(r) < MINIMUM + 60:
        return pd.DataFrame()
    s = np.sqrt(variance_garch(r.values, 0.0, 1 - LAMBDA, LAMBDA, r.values[:60].var()))[:-1]
    z = pd.Series(r.values / s, r.index).iloc[60:]
    rang = z.abs().expanding(MINIMUM).rank(ascending=False, method="max")      # 1 = le plus fort jamais vu
    n = np.arange(1, len(z) + 1)
    return pd.DataFrame({"r": r.loc[z.index], "z": z, "rarete": rang / n, "seances": n})


def regime(prix: pd.Series):
    """Volatilité annualisée sur 20 séances et sa place dans l'historique de l'actif."""
    v = (prix.dropna().pct_change().rolling(20).std() * np.sqrt(252)).dropna()
    if len(v) < MINIMUM:
        return None
    rang = float((v <= v.iloc[-1]).mean())
    nom = "calme" if rang < 0.25 else "normal" if rang < 0.75 else "agité" if rang < 0.95 else "crise"
    return {"volatilite": float(v.iloc[-1]), "mediane": float(v.median()), "rang": rang, "nom": nom}


def _evenements() -> dict:
    """Annonces économiques importantes, par jour (semaine en cours et suivante seulement)."""
    try:
        import calendrier
        res = {}
        for e in calendrier.evenements():
            if e.get("niveau") == "High":
                res.setdefault(e["date"], []).append(f"{e['titre']} ({e['code_pays']})")
        return res
    except Exception:
        return {}


def construire(px: pd.DataFrame, univers: list, evenements: dict = None) -> dict:
    tableaux, actifs = {}, []
    for t, nom, groupe in univers:
        e = ecarts(px[t]) if t in px else pd.DataFrame()
        if e.empty:
            continue
        tableaux[t] = e
        d = e.iloc[-1]
        actifs.append({"ticker": t, "nom": nom, "groupe": groupe, "date": str(e.index[-1].date()), "variation": float(d.r),
                       "sigmas": float(d.z), "une_sur": float(1 / d.rarete), "inhabituel": bool(d.rarete <= SEUIL), "regime": regime(px[t])})
    noms = {t: n for t, n, _ in univers}
    depuis = max(e.index[-1] for e in tableaux.values()) - pd.offsets.BDay(JOURS_AFFICHES)
    mouvements = []
    for t, e in tableaux.items():
        for j, l in e[(e.index > depuis) & (e.rarete <= SEUIL)].iterrows():
            autres = [(a, f.loc[j]) for a, f in tableaux.items() if a != t and j in f.index and f.loc[j].rarete <= SEUIL_ENSEMBLE]
            autres.sort(key=lambda x: -abs(x[1].z))
            jour = str(j.date())
            mouvements.append({"ticker": t, "nom": noms[t], "date": jour, "variation": float(l.r), "sigmas": float(l.z),
                               "une_sur": float(1 / l.rarete), "seances": int(l.seances), "record": bool(round(l.rarete * l.seances) == 1),
                               "ensemble": [{"nom": noms[a], "variation": float(x.r), "sigmas": float(x.z)} for a, x in autres[:6]],
                               "nb_ensemble": len(autres), "annonces": (evenements or {}).get(jour, [])[:4]})
    mouvements.sort(key=lambda m: (m["date"], abs(m["sigmas"])), reverse=True)
    return {"actifs": actifs, "mouvements": mouvements, "jours": JOURS_AFFICHES, "suivis": len(actifs), "attendus": len(actifs) * JOURS_AFFICHES * SEUIL}


def tableau() -> dict:
    u = _univers()
    cle = tuple(t for t, _, _ in u)
    with _verrou:
        v = _cache.get(cle)
        if v and time.time() - v[0] < 900:
            return v[1]
    px = yf.download(list(cle), period="10y", auto_adjust=True, progress=False)["Close"]
    px.index = px.index.tz_localize(None) if px.index.tz is not None else px.index
    if px.dropna(how="all").empty:
        raise ValueError("Yahoo Finance ne répond pas pour le moment. Réessaie dans quelques minutes.")
    res = construire(px[px.index.dayofweek < 5], u, _evenements())
    with _verrou:
        _cache[cle] = (time.time(), res)
    return res


if __name__ == "__main__":
    r = tableau()
    for a in r["actifs"]:
        print(f"{a['nom']:36s} {a['date']} {a['variation']:+7.2%} {a['sigmas']:+5.1f}σ 1/{a['une_sur']:<6.0f} {a['regime']['nom']:7s} {a['regime']['rang']:.0%}")
    print(len(r["mouvements"]), "mouvements inhabituels, environ", round(r["attendus"]), "attendus par simple hasard")
    for m in r["mouvements"][:12]:
        print(m["date"], m["nom"], f"{m['variation']:+.2%} {m['sigmas']:+.1f}σ 1/{m['une_sur']:.0f}", "| avec", [(x["nom"], round(x["sigmas"], 1)) for x in m["ensemble"]])

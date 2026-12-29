"""
ATTRIBUTION DE PERFORMANCE — Pourquoi le portefeuille bat ou rate le marché mondial
===================================================================================

Méthode de Brinson-Fachler, celle des gérants. Pour chaque secteur, chaque mois :
  - effet SECTEUR  : (poids du portefeuille − poids de l'indice) × (rendement du secteur − rendement de l'indice)
    → avoir misé davantage sur un secteur qui a fait mieux que l'ensemble ;
  - effet ACTIONS : poids du portefeuille × (rendement de tes actions − rendement du secteur)
    → avoir choisi, dans le secteur, des actions meilleures que lui.
Les mois sont ensuite assemblés avec les coefficients de Carino, pour que la somme des effets redonne exactement l'écart.

Les rendements des secteurs sont ceux des dix ETF « MSCI World » sectoriels (en euros, dividendes réinvestis).
Leur poids dans l'indice n'est pas publié gratuitement mois par mois : on le retrouve chaque année en cherchant le dosage
des dix ETF qui reproduit le mieux l'ETF MSCI World complet, jour après jour, à 0,15 point près sur l'année.
"""

import numpy as np
import pandas as pd
import yfinance as yf
from scipy.optimize import minimize

from marche import _en_cache

MONDE = "XDWD.DE"
SECTEURS = {"Technologie": "XDWT.DE", "Santé": "XDWH.DE", "Finance": "XDWF.DE", "Consommation cyclique": "XDWC.DE", "Consommation de base": "XDWS.DE",
            "Matériaux": "XDWM.DE", "Industrie": "XDWI.DE", "Énergie": "XDW0.DE", "Services aux collectivités": "XDWU.DE", "Communication": "XWTS.DE"}


def _etf() -> pd.DataFrame:
    def lire():
        d = yf.download([*SECTEURS.values(), MONDE], period="10y", auto_adjust=True, progress=False)["Close"].dropna()
        if len(d) < 250:
            raise ValueError("Cours des ETF sectoriels indisponibles.")
        d.index = d.index.tz_localize(None)
        return d.rename(columns={v: k for k, v in SECTEURS.items()})
    return _en_cache("attribution_etf", 6 * 3600, lire)


def poids_indice(d: pd.DataFrame) -> tuple:
    """Dosage des dix secteurs qui imite le mieux l'indice, année par année, et qualité de l'imitation (R²)."""
    r, noms, res, r2 = d.pct_change().dropna(), list(SECTEURS), {}, []
    for an in sorted(set(r.index.year)):
        g = r[r.index.year == an]
        if len(g) < 120:                                       # année à peine commencée : on prend les 250 dernières séances
            g = r[r.index <= g.index[-1]].tail(250)
        x, y, n = g[noms].values * 100, g[MONDE].values * 100, len(noms)
        # Le dosage doit aussi redonner le rendement de l'année (étape 2) : somme des rendements mensuels égale à celle de l'indice
        m = d.loc[:g.index[-1]].tail(len(g) + 1).resample("ME").last()
        m = pd.concat([d.loc[:g.index[0]].iloc[[-2]], m]).pct_change().dropna().sum() * 100
        ecart = (m[noms] - m[MONDE]).values
        o = minimize(lambda w: ((x @ w - y) ** 2).sum(), np.full(n, 1 / n), jac=lambda w: 2 * x.T @ (x @ w - y), bounds=[(0, 1)] * n,
                     constraints={"type": "eq", "fun": lambda w: w.sum() - 1, "jac": lambda w: np.ones(n)}, method="SLSQP", options={"maxiter": 500, "ftol": 1e-10})
        # Étape 2 : la plus petite retouche, proportionnée à chaque secteur, qui ramène l'écart annuel sous 0,15 point
        libre = o.x
        k = 1 / np.maximum(libre, 0.01)
        o = minimize(lambda w: (k * (w - libre) ** 2).sum() * 100, libre, jac=lambda w: 200 * k * (w - libre), bounds=[(0, 1)] * n, method="SLSQP",
                     constraints=[{"type": "eq", "fun": lambda w: w.sum() - 1, "jac": lambda w: np.ones(n)},
                                  {"type": "ineq", "fun": lambda w: 0.15 - w @ ecart, "jac": lambda w: -ecart},
                                  {"type": "ineq", "fun": lambda w: 0.15 + w @ ecart, "jac": lambda w: ecart}], options={"maxiter": 500, "ftol": 1e-12})
        res[an] = pd.Series(o.x, index=noms)
        r2.append(1 - ((x @ o.x - y) ** 2).sum() / ((y - y.mean()) ** 2).sum())
    return res, float(np.mean(r2))


def calculer(prix: pd.DataFrame, reference: pd.Series, nb_titres: pd.Series, secteurs: dict, sans_risque: str, etf: pd.DataFrame = None) -> dict:
    """prix (en euros) et nombre de titres de chaque ligne ; portefeuille acheté puis conservé."""
    e = _etf() if etf is None else etf
    prix, reference = prix.copy(), reference.copy()
    prix.index, reference.index = prix.index.tz_localize(None).normalize(), reference.index.tz_localize(None).normalize()
    debut = max(prix.index[0], e.index[0])
    prix, reference = prix[prix.index >= debut], reference[reference.index >= debut]
    if len(prix) < 60:
        raise ValueError("Période trop courte pour expliquer la performance.")
    bornes = [prix.index[0]] + [g.index[-1] for _, g in prix.iloc[1:].groupby([prix.index[1:].year, prix.index[1:].month])]
    bornes = pd.DatetimeIndex(sorted(set(bornes)))
    e = e.reindex(e.index.union(bornes)).ffill().reindex(bornes)
    poids_an, r2 = poids_indice(_etf() if etf is None else etf)
    valeur, sect = prix.loc[bornes] * nb_titres, pd.Series({t: secteurs[t] for t in prix.columns})
    groupes, mois = sorted(set(sect)), []
    for a, b in zip(bornes[:-1], bornes[1:]):
        rb = e.loc[b] / e.loc[a] - 1
        wb = poids_an[min(max(b.year, min(poids_an)), max(poids_an))]
        total_b = float((wb * rb[list(SECTEURS)]).sum())
        v0, v1 = valeur.loc[a], valeur.loc[b]
        total_p = float(v1.sum() / v0.sum() - 1)
        for g in sorted(set(groupes) | set(SECTEURS)):
            l = sect.index[sect == g]
            wp = float(v0[l].sum() / v0.sum()) if len(l) else 0.0
            rp = float(v1[l].sum() / v0[l].sum() - 1) if len(l) else 0.0
            if g in SECTEURS:
                w, r = float(wb[g]), float(rb[g])
            elif g == sans_risque:                             # hors indice : tout l'effet vient de la décision de garder du sans risque
                w, r = 0.0, rp
            else:                                              # immobilier ou secteur inconnu : comparé à l'indice entier
                w, r = 0.0, total_b
            mois.append((b, g, wp, w, rp, r, (wp - w) * (r - total_b), wp * (rp - r), total_p, total_b))
    m = pd.DataFrame(mois, columns=["mois", "secteur", "wp", "wb", "rp", "rb", "e_secteur", "e_actions", "tp", "tb"])
    par_mois = m.drop_duplicates("mois").set_index("mois")
    rp, rb = float((1 + par_mois["tp"]).prod() - 1), float((1 + par_mois["tb"]).prod() - 1)
    carino = lambda p, b: np.where(abs(p - b) < 1e-10, 1 / (1 + p), (np.log1p(p) - np.log1p(b)) / np.where(abs(p - b) < 1e-10, 1, p - b))
    coef = pd.Series(carino(par_mois["tp"].values, par_mois["tb"].values) / float(carino(np.array(rp), np.array(rb))), index=par_mois.index)
    for c in ("e_secteur", "e_actions"):
        m[c] = m[c] * m["mois"].map(coef)
    t = m.groupby("secteur").agg(poids=("wp", "mean"), poids_indice=("wb", "mean"), e_secteur=("e_secteur", "sum"), e_actions=("e_actions", "sum"))
    cumul = lambda c, garde: m[garde].groupby("secteur")[c].apply(lambda s: float((1 + s).prod() - 1))
    t["rendement"] = cumul("rp", m["wp"] > 0)
    t["rendement_indice"] = cumul("rb", m["secteur"].notna())
    t["total"] = t["e_secteur"] + t["e_actions"]
    reel = float(reference.iloc[-1] / reference.iloc[0] - 1)
    return {"tableau": t.sort_values("total", ascending=False), "portefeuille": rp, "indice": reel, "indice_reconstruit": rb, "ecart": rp - reel,
            "secteurs": float(t["e_secteur"].sum()), "actions": float(t["e_actions"].sum()), "imprecision": rb - reel, "r2": r2,
            "debut": bornes[0], "fin": bornes[-1], "mois": len(bornes) - 1}

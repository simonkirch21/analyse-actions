"""
Fiche d'une action : les séries des graphiques et l'analyse de risque affichées dans la page « action ».

Le rapport complet (analyse_complete.py) répond à « que vaut cette entreprise ? ». Cette fiche répond d'abord à
« combien puis-je perdre, à quelle vitesse, et pendant combien de temps ? », en comparant toujours l'action à son indice :
  - régime de volatilité (l'action est-elle plus agitée que d'habitude ?)
  - VaR 99 % jour après jour, contrôlée sur le passé (dépassements)
  - pertes par durée de détention, plus longues périodes sous l'eau
  - comportement pendant les crises et quand le marché baisse
  - risque de saut à l'ouverture (contre lequel un ordre stop ne protège pas) et liquidité
Tout est calculé dans la devise de cotation, dividendes réinvestis.
"""

import threading
import time

import numpy as np
import pandas as pd
import yfinance as yf
from scipy import stats

import interpretation as ip
import risque
from partie3_marche import indice_par_defaut

ANNEES = 10                 # historique des mesures et des graphiques
FENETRE_Z = 500             # jours utilisés pour la forme des pertes (VaR historique filtrée)
MINIMUM = 300               # séances nécessaires pour mesurer un risque
DUREES = [("1 mois", 21), ("6 mois", 126), ("1 an", 252), ("3 ans", 756), ("5 ans", 1260)]
MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]

_cache, _verrou = {}, threading.Lock()


def _liste(s: pd.Series, dec: int = 5) -> list:
    return [None if not np.isfinite(x) else round(float(x), dec) for x in s]


def _historique(ticker: str) -> pd.DataFrame:
    for attente in (0, 1.5, 4):                      # Yahoo oublie parfois un titre au hasard : on redemande
        time.sleep(attente)
        d = yf.download(ticker, period="max", auto_adjust=True, actions=True, progress=False)
        if not d.empty:
            break
    if d.empty:
        raise ValueError(f"Aucun cours reçu pour {ticker} : connexion à Yahoo Finance instable, ou ticker inconnu. Réessaie dans un instant.")
    d.columns = d.columns.get_level_values(0)
    return d.dropna(subset=["Close"])


def volatilite(r: pd.Series) -> pd.Series:
    """Volatilité du jour (moyenne pondérée, les jours récents comptent plus), en écart-type quotidien."""
    v = r.pow(2).ewm(alpha=1 - risque.LAMBDA, adjust=False).mean()
    v.iloc[:60] = np.nan
    return np.sqrt(v)


def var_filtree(r: pd.Series, p: float = 0.01) -> tuple:
    """VaR et perte moyenne au-delà, prévues la veille : volatilité du moment x forme des pertes passées.
    La dernière valeur est la prévision pour la prochaine séance."""
    s = volatilite(r)
    z = r / s.shift(1)
    q = z.rolling(FENETRE_Z, min_periods=250).quantile(p)
    # Perte moyenne au-delà du seuil, calculée sur la dernière fenêtre seulement (suffisant pour l'affichage)
    fin = z.dropna().iloc[-FENETRE_Z:]
    au_dela = -float(fin[fin <= fin.quantile(0.025)].mean() * s.iloc[-1]) if len(fin) >= 250 else None
    prevue = (-q * s)
    return prevue.shift(1), float(prevue.iloc[-1]), au_dela


def _hebdo(r: pd.Series) -> pd.Series:
    return (1 + r).resample("W-FRI").prod() - 1


def _regression(x: pd.Series, y: pd.Series):
    c = pd.concat([x, y], axis=1, join="inner").dropna()
    if len(c) < 30 or c.iloc[:, 0].var() == 0:
        return None, None
    m = c.cov().iloc[0, 1] / c.iloc[:, 0].var()
    return float(m), float(c.corr().iloc[0, 1])


def _episode(e: dict) -> dict:
    jour = lambda t: None if t is None else str(t.date())
    return {**e, "debut": jour(e["debut"]), "creux": jour(e["creux"]), "retour": jour(e["retour"])}


def mesures(d: pd.DataFrame, r: pd.Series, ri: pd.Series) -> dict:
    """Toutes les mesures de risque de l'action, avec celles de l'indice quand la comparaison a un sens."""
    prix = d["Close"]
    s, si = volatilite(r), volatilite(ri)
    annuel = np.sqrt(252)
    prevue, demain, es = var_filtree(r)
    _, demain_i, _ = var_filtree(ri)
    test = pd.concat([r, prevue], axis=1, keys=["r", "v"]).dropna().iloc[-250:]
    depassements = int((test["r"] < -test["v"]).sum())

    recent = s.dropna()
    vol = {"un_an": float(r.iloc[-252:].std() * annuel), "un_an_indice": float(ri.iloc[-252:].std() * annuel),
           "actuelle": float(recent.iloc[-1] * annuel), "mediane": float(recent.median() * annuel),
           "rang": float((recent <= recent.iloc[-1]).mean())}

    cumul, cumul_i = np.log1p(r).cumsum(), np.log1p(ri).cumsum()
    durees = []
    for nom, n in DUREES:
        x, xi = np.expm1(cumul.diff(n).dropna()), np.expm1(cumul_i.diff(n).dropna())
        if len(x) < max(n, 250):         # il faut au moins deux fois la durée pour que la fréquence ait un sens
            continue
        durees.append({"nom": nom, "jours": n, "frequence": float((x < 0).mean()), "frequence_indice": float((xi < 0).mean()) if len(xi) else None,
                       "mauvais": float(x.quantile(0.05)), "pire": float(x.min()), "median": float(x.median())})

    valeur, valeur_i = (1 + r).cumprod(), (1 + ri).cumprod()
    repli = valeur / valeur.cummax() - 1
    episodes = [_episode(e) for e in risque._episodes(valeur)]

    # Crises : du plus haut au plus bas du marché, action contre indice (tout l'historique disponible)
    ferme, crises = prix, []
    for nom, debut, fin in risque.STRESS:
        a = ferme.loc[debut:fin]
        b = (1 + ri.attrs["complet"]).cumprod().loc[debut:fin]
        if len(a) < 5 or ferme.index[0] > pd.Timestamp(debut) or len(b) < 5:
            continue
        crises.append({"nom": nom, "action": float(a.iloc[-1] / a.iloc[0] - 1), "indice": float(b.iloc[-1] / b.iloc[0] - 1)})

    # Sensibilité au marché : semaine par semaine, sur 5 ans, puis séparément à la hausse et à la baisse
    h, hi = _hebdo(r).iloc[-260:], _hebdo(ri).iloc[-260:]
    beta, corr = _regression(hi, h)
    beta_h, _ = _regression(hi[hi > 0], h)
    beta_b, _ = _regression(hi[hi < 0], h)
    c = pd.concat([ri, r], axis=1, join="inner").dropna()
    pires = c[c.iloc[:, 0] <= c.iloc[:, 0].quantile(0.05)]
    marche = {"beta": beta, "r2": corr ** 2 if corr is not None else None, "beta_hausse": beta_h, "beta_baisse": beta_b,
              "pires_jours_indice": float(pires.iloc[:, 0].mean()), "pires_jours_action": float(pires.iloc[:, 1].mean()),
              "baisse_ensemble": float((pires.iloc[:, 1] < 0).mean())}
    scenarios = [{"marche": k, "action": max(k * (beta_b if beta_b is not None else beta), -0.95)} for k in (-0.1, -0.2, -0.3, -0.4)] if beta is not None else []

    # Sauts d'ouverture : écart entre la clôture de la veille et l'ouverture
    e = d.loc[r.index[0]:]
    nuit = (e["Open"] / e["Close"].shift(1) - 1).dropna()
    seance = np.log(e["Close"] / e["Open"]).dropna()
    part = float(np.log1p(nuit).var() / (np.log1p(nuit).var() + seance.var())) if len(nuit) > 250 else None
    pire_saut = nuit.idxmin()
    sauts = {"part": part, "par_an": float((nuit <= -0.03).sum() / (len(nuit) / 252)), "pire": float(nuit.min()), "pire_date": str(pire_saut.date()),
             "derniers": [{"date": str(i.date()), "saut": float(v)} for i, v in nuit.nsmallest(5).items()]}

    echanges = (d["Close"] * d["Volume"]).iloc[-60:]
    m = float(echanges.median()) * (0.01 if d.attrs.get("pence") else 1)      # Londres cote en pence
    liquidite = {"par_jour": m, "un_million": float(1e6 / (risque.PART_VOLUME * m)) if m > 0 else None}

    sd = r.std()
    forme = {"kurt": float(stats.kurtosis(r)), "asymetrie": float(stats.skew(r)), "extremes": int((r.abs() > 4 * sd).sum()),
             "extremes_normale": float(len(r) * 2 * stats.norm.sf(4)), "pire": float(r.min()), "pire_date": str(r.idxmin().date()),
             "meilleur": float(r.max()), "meilleur_date": str(r.idxmax().date())}
    mois = np.expm1(cumul.diff(21).dropna())
    return {"annees": round(len(r) / 252, 1), "vol": vol, "var": {"demain": demain, "indice": demain_i, "es": es, "depassements": depassements,
            "attendus": len(test) * 0.01, "jours": len(test), "feu": risque.feu(depassements) if len(test) == 250 else None},
            "durees": durees, "episodes": episodes, "repli_actuel": float(repli.iloc[-1]), "repli_max": float(repli.min()),
            "repli_max_indice": float((valeur_i / valeur_i.cummax() - 1).min()), "crises": crises, "marche": marche, "scenarios": scenarios,
            "sauts": sauts, "liquidite": liquidite, "forme": forme, "mois_noir": float(mois.quantile(0.01))}


def _calculer(ticker: str) -> dict:
    indice = indice_par_defaut(ticker)
    d, di = _historique(ticker), _historique(indice)
    d.attrs["pence"] = ticker.endswith(".L")
    complet_i = di["Close"].pct_change().dropna()
    r = d["Close"].pct_change().dropna().iloc[-ANNEES * 252:]
    if len(r) < MINIMUM:
        raise ValueError(f"Seulement {len(r)} séances de cotation : il en faut {MINIMUM} pour mesurer un risque sérieusement.")
    # Jours de bourse de l'action ; l'indice garde sa dernière valeur les jours où il est fermé
    prix = d["Close"].loc[r.index]
    pi = di["Close"].reindex(prix.index, method="ffill")
    ri = pi.pct_change().dropna()
    ri.attrs["complet"] = complet_i

    s, si = volatilite(r) * np.sqrt(252), volatilite(ri) * np.sqrt(252)
    prevue, _, _ = var_filtree(r)
    c = pd.concat([ri, r], axis=1, join="inner")
    beta = c.iloc[:, 1].rolling(252).cov(c.iloc[:, 0]) / c.iloc[:, 0].rolling(252).var()
    valeur, valeur_i = prix / prix.iloc[0], pi / pi.iloc[0]
    par_an = lambda p: p.resample("YE").last().pct_change()
    an, an_i = par_an(d["Close"]).dropna().iloc[-ANNEES:], par_an(di["Close"])
    pm = d["Close"].resample("ME").last().pct_change().dropna().iloc[-ANNEES * 12:]
    bornes = np.linspace(-max(4.5 * r.std(), 0.02), max(4.5 * r.std(), 0.02), 46)
    compte, _ = np.histogram(r.clip(bornes[0], bornes[-1]), bins=bornes)
    normale = np.diff(stats.norm.cdf(bornes, r.mean(), r.std())) * len(r)

    idx = prix.index
    return {
        "ticker": ticker, "indice": indice, "nom_indice": ip.nom_indice(indice), "calcule": time.time(),
        "dates": [str(i.date()) for i in idx], "cours": _liste(prix, 4), "cours_indice": _liste(pi, 4),
        "rendements": _liste(r.reindex(idx)), "var": _liste(prevue.reindex(idx)),
        "repli": _liste(valeur / valeur.cummax() - 1), "repli_indice": _liste(valeur_i / valeur_i.cummax() - 1),
        "vol": _liste(s.reindex(idx), 4), "vol_indice": _liste(si.reindex(idx), 4), "beta": _liste(beta.reindex(idx), 3),
        "annuels": [{"an": int(i.year), "action": float(v), "indice": float(an_i[i]) if i in an_i.index and np.isfinite(an_i[i]) else None}
                    for i, v in an.items()],
        "mensuels": [{"an": int(i.year), "mois": int(i.month), "v": float(v)} for i, v in pm.items()],
        "distribution": {"bornes": [float(b) for b in bornes], "compte": [int(x) for x in compte], "normale": [float(x) for x in normale]},
        "dividendes": [{"date": str(i.date()), "montant": round(float(v), 4)} for i, v in d.get("Dividends", pd.Series(dtype=float)).items() if v > 0][-60:],
        "risque": mesures(d, r, ri),
    }


def fiche(ticker: str, forcer: bool = False) -> dict:
    with _verrou:
        v = _cache.get(ticker)
    if v and not forcer and time.time() - v["calcule"] < 1800:
        return v
    v = _calculer(ticker)
    with _verrou:
        _cache[ticker] = v
        while len(_cache) > 20:
            _cache.pop(next(iter(_cache)))
    return v


if __name__ == "__main__":
    import json
    import sys
    f = fiche(sys.argv[1] if len(sys.argv) > 1 else "TTE.PA")
    print(json.dumps(f["risque"], indent=1, ensure_ascii=False, default=str))

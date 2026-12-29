"""
Ce que pensent ceux qui suivent l'entreprise de près :
  - les analystes : révisions de leurs prévisions de bénéfice, avis et objectifs de cours, avec leurs derniers changements ;
  - les dirigeants : achats et ventes de leurs propres actions, déclarés aux autorités de marché.
Source : Yahoo Finance.
"""

import datetime as dt
import re

import numpy as np
import pandas as pd
import yfinance as yf

from marche import _en_cache

AVIS = {"strong buy": "achat", "buy": "achat", "overweight": "achat", "outperform": "achat", "positive": "achat", "accumulate": "achat", "add": "achat", "market outperform": "achat", "sector outperform": "achat", "conviction buy": "achat", "top pick": "achat", "long-term buy": "achat",
        "hold": "neutre", "neutral": "neutre", "equal-weight": "neutre", "equal weight": "neutre", "market perform": "neutre", "sector perform": "neutre", "peer perform": "neutre", "in-line": "neutre", "perform": "neutre", "sector weight": "neutre", "mixed": "neutre", "fair value": "neutre",
        "sell": "vente", "underweight": "vente", "underperform": "vente", "reduce": "vente", "negative": "vente", "strong sell": "vente", "sector underperform": "vente", "market underperform": "vente"}


def _n(x):
    try:
        x = float(x)
        return x if np.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def _table(f):
    """Yahoo renvoie None, un tableau vide ou une erreur quand personne ne suit le titre."""
    try:
        d = f()
        return d if isinstance(d, pd.DataFrame) and len(d) else None
    except Exception:                                # noqa: BLE001
        return None


def _analystes(ticker: str) -> dict:
    k = yf.Ticker(ticker)
    tendance, revisions, estime, reco, notes = (_table(lambda c=c: getattr(k, c)) for c in ("eps_trend", "eps_revisions", "earnings_estimate", "recommendations_summary", "upgrades_downgrades"))
    try:
        cible = k.analyst_price_targets or {}
    except Exception:                                # noqa: BLE001
        cible = {}
    if tendance is None and reco is None and not _n(cible.get("mean")):
        return {"vide": True}
    annees = []
    for p in ("0y", "+1y"):
        t = tendance.loc[p] if tendance is not None and p in tendance.index else None
        if t is None or _n(t.get("current")) is None:
            continue
        r = revisions.loc[p] if revisions is not None and p in revisions.index else {}
        e = estime.loc[p] if estime is not None and p in estime.index else {}
        annees.append({"cle": p, "points": [_n(t.get(c)) for c in ("90daysAgo", "60daysAgo", "30daysAgo", "7daysAgo", "current")], "devise": t.get("currency"),
                       "hausses": _n(r.get("upLast30days")), "baisses": _n(r.get("downLast30days")), "analystes": _n(e.get("numberOfAnalysts")),
                       "bas": _n(e.get("low")), "haut": _n(e.get("high")), "avant": _n(e.get("yearAgoEps"))})
    avis = [{"mois": int(re.sub(r"\D", "", str(l["period"])) or 0), "achat": int(l["strongBuy"] + l["buy"]), "neutre": int(l["hold"]), "vente": int(l["sell"] + l["strongSell"])}
            for _, l in reco.iterrows()] if reco is not None else []
    derniers = []
    if notes is not None:
        for j, l in notes.sort_index(ascending=False).head(12).iterrows():
            vers, de = (AVIS.get(str(l.get(c) or "").strip().lower()) for c in ("ToGrade", "FromGrade"))
            derniers.append({"date": f"{j:%Y-%m-%d}", "maison": l["Firm"], "avis": vers or str(l.get("ToGrade") or ""), "sens": {"up": 1, "down": -1}.get(l.get("Action"), 0), "avant": de,
                             "nouveau": l.get("Action") == "init", "objectif": _n(l.get("currentPriceTarget")) or None, "objectif_avant": _n(l.get("priorPriceTarget")) or None})
        ici = pd.Timestamp.now() - pd.Timedelta(days=90)
        rec = notes[(notes.index.tz_localize(None) if notes.index.tz is not None else notes.index) >= ici]
        mouvements = {"hausses": int((rec["Action"] == "up").sum()), "baisses": int((rec["Action"] == "down").sum()),
                      "cibles_hausse": int((rec["priceTargetAction"] == "Raises").sum()), "cibles_baisse": int((rec["priceTargetAction"] == "Lowers").sum())} if "priceTargetAction" in rec else None
    else:
        mouvements = None
    return {"annees": annees, "avis": avis, "derniers": derniers, "mouvements": mouvements,
            "cible": {c: _n(cible.get(c)) for c in ("current", "low", "mean", "median", "high")} if _n(cible.get("mean")) else None}


def analystes(ticker: str) -> dict:
    return _en_cache("analystes" + ticker, 21600, lambda: _analystes(ticker))


def _genre(texte: str) -> str:
    t = texte.lower()
    if re.search(r"\b(purchase|bought|buy)\b", t):
        return "achat"
    if re.search(r"\b(sale|sold|sell)\b", t):
        return "vente"
    if "gift" in t:
        return "don"
    return "attribution"                             # actions gratuites, options exercées, retenues pour impôt : ce n'est pas un pari


POSTES = {"chief executive officer": "Directeur général", "chief financial officer": "Directeur financier", "chief operating officer": "Directeur des opérations", "chief technology officer": "Directeur technique",
          "director": "Administrateur", "independent director": "Administrateur", "officer": "Dirigeant", "general counsel": "Directeur juridique", "president": "Président", "chairman of the board": "Président du conseil",
          "beneficial owner of more than 10% of a class of security": "Actionnaire de plus de 10 %"}


def _dirigeants(ticker: str) -> dict:
    d = _table(lambda: yf.Ticker(ticker).insider_transactions)
    if d is None:
        return {"vide": True}
    lignes = []
    for _, l in d.iterrows():
        j = pd.to_datetime(l.get("Start Date"), errors="coerce")
        if pd.isna(j):
            continue
        texte = str(l.get("Text") or "")
        prix = re.search(r"price ([\d.,]+)", texte)
        poste = str(l.get("Position") or "").strip()
        lignes.append({"date": f"{j:%Y-%m-%d}", "nom": re.sub(r"^(.+?) \((.+)\)$", r"\2 \1", str(l.get("Insider") or "").title()), "poste": POSTES.get(poste.lower(), poste), "genre": _genre(texte), "titres": _n(l.get("Shares")), "valeur": _n(l.get("Value")) or None,
                       "prix": _n(prix.group(1).rstrip(".").replace(",", "")) if prix else None})
    lignes.sort(key=lambda x: x["date"], reverse=True)
    if not lignes:
        return {"vide": True}
    un_an = (dt.date.today() - dt.timedelta(days=365)).isoformat()
    recents = [l for l in lignes if l["date"] >= un_an]
    somme = lambda g: {"nombre": sum(l["genre"] == g for l in recents), "personnes": len({l["nom"] for l in recents if l["genre"] == g}), "valeur": sum(l["valeur"] or 0 for l in recents if l["genre"] == g)}
    mois = pd.period_range(end=pd.Period(dt.date.today(), "M"), periods=24, freq="M")
    par_mois = {g: [round(sum(l["valeur"] or 0 for l in lignes if l["genre"] == g and l["date"][:7] == str(m))) for m in mois] for g in ("achat", "vente")}
    try:
        devise = yf.Ticker(ticker).fast_info.get("currency")
    except Exception:                                # noqa: BLE001
        devise = None
    return {"achats": somme("achat"), "ventes": somme("vente"), "mois": [str(m) for m in mois], "par_mois": par_mois, "devise": devise, "depuis": lignes[-1]["date"],
            "operations": [l for l in lignes if l["genre"] in ("achat", "vente")][:25], "autres": sum(l["genre"] not in ("achat", "vente") for l in lignes)}


def dirigeants(ticker: str) -> dict:
    return _en_cache("dirigeants" + ticker, 21600, lambda: _dirigeants(ticker))

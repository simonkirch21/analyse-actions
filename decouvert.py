"""
VENTES À DÉCOUVERT — Qui parie sur la baisse d'une action
=========================================================

Vendre à découvert, c'est emprunter une action, la vendre, puis la racheter plus tard en espérant l'avoir moins cher.

  - Actions suivies par l'AMF : tout investisseur dont le pari dépasse 0,5 % du capital est rendu public, avec son nom.
    Le total affiché est donc un MINIMUM : les paris plus petits ne sont pas visibles.
  - Actions américaines : les courtiers déclarent à la FINRA, deux fois par mois, le total des actions vendues à découvert.
    Ce total est complet, mais anonyme.
"""

import io

import numpy as np
import pandas as pd
import requests

import comptes
import postes
from marche import _en_cache

JEU_AMF = "https://www.data.gouv.fr/api/1/datasets/62738e33f1be79935d3e5553/"
FINRA = "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest"
SEUIL = 0.5


def _amf() -> pd.DataFrame:
    def charger():
        fiche = requests.get(JEU_AMF, headers=comptes.ENTETES, timeout=20).json()
        url = max((r for r in fiche["resources"] if r["format"] == "csv"), key=lambda r: r["last_modified"])["url"]
        r = requests.get(url, headers=comptes.ENTETES, timeout=60)
        r.raise_for_status()
        d = pd.read_csv(io.StringIO(r.content.decode("utf-8-sig")), sep=";")
        d.columns = ["detenteur", "lei", "emetteur", "ratio", "isin", "date", "publie", "fin"]
        for c in ("date", "publie", "fin"):
            d[c] = pd.to_datetime(d[c], errors="coerce")
        return d.dropna(subset=["ratio", "date"]).sort_values(["isin", "detenteur", "date", "publie"]).reset_index(drop=True)
    return postes._garde("decouvert", 12 * 3600, charger)


def _episodes(d: pd.DataFrame) -> pd.DataFrame:
    """Chaque déclaration vaut jusqu'à la suivante du même investisseur, ou jusqu'à la fin de sa publication."""
    d = d.drop_duplicates(["isin", "detenteur", "date"], keep="last").copy()
    suivante = d.groupby(["isin", "detenteur"])["date"].shift(-1)
    d["jusque"] = pd.concat([suivante, d["fin"]], axis=1).min(axis=1)
    return d[d["ratio"] >= SEUIL]


def _classement() -> pd.Series:
    """Total déclaré aujourd'hui, action par action."""
    def calcul():
        e = _episodes(_amf())
        return e[e["jusque"].isna()].groupby("isin")["ratio"].sum().sort_values(ascending=False)
    return _en_cache("decouvert_classement", 3600, calcul)


def _joli(nom: str) -> str:
    return " ".join(m if len(m) <= 3 or m.strip(".,").replace(".", "") in ("LLP", "LP", "LLC", "LLLP", "PLC", "SAS", "GMBH") else m.capitalize() for m in str(nom).split())


def _france(isin: str) -> dict:
    d = _amf()
    tout, maj = d[d["isin"] == isin], d["publie"].max()
    if tout.empty:
        return {"zone": "AMF", "vide": True, "maj": maj.strftime("%Y-%m-%d")}
    e = _episodes(tout)
    jours = pd.date_range(maj - pd.DateOffset(years=5), maj, freq="7D")
    fin = e["jusque"].fillna(pd.Timestamp.max)
    total = [float(e.loc[(e["date"] <= j) & (fin > j), "ratio"].sum()) for j in jours]
    ici = e[e["jusque"].isna()].sort_values("ratio", ascending=False)
    fonds = []
    for _, l in ici.iterrows():
        h = tout[(tout["detenteur"] == l["detenteur"]) & (tout["date"] < l["date"])]
        fonds.append({"nom": _joli(l["detenteur"]), "ratio": float(l["ratio"]), "date": l["date"].strftime("%Y-%m-%d"),
                      "avant": float(h["ratio"].iloc[-1]) if len(h) else None})
    rangs = _classement()
    il_y_a = lambda n: total[-1 - n] if len(total) > n else None
    return {"zone": "AMF", "vide": False, "maj": maj.strftime("%Y-%m-%d"), "total": round(float(ici["ratio"].sum()), 2), "fonds": fonds,
            "rang": int(rangs.index.get_loc(isin)) + 1 if isin in rangs.index else None, "nombre": len(rangs),
            "mois3": round(il_y_a(13), 2), "an1": round(il_y_a(52), 2), "max": round(max(total), 2),
            "dates": [j.strftime("%Y-%m-%d") for j in jours], "valeurs": [round(x, 2) for x in total]}


def _usa(ticker: str) -> dict:
    auj = pd.Timestamp.now()
    r = requests.post(FINRA, headers={**comptes.ENTETES, "Accept": "application/json"}, timeout=30, json={
        "limit": 200, "compareFilters": [{"compareType": "EQUAL", "fieldName": "symbolCode", "fieldValue": ticker.replace("-", ".")}],
        "dateRangeFilters": [{"fieldName": "settlementDate", "startDate": (auj - pd.DateOffset(years=3)).strftime("%Y-%m-%d"), "endDate": auj.strftime("%Y-%m-%d")}]})
    if r.status_code == 204 or not r.content.strip():
        return {"zone": "FINRA", "vide": True}
    r.raise_for_status()
    d = pd.DataFrame(r.json())
    if d.empty:
        return {"zone": "FINRA", "vide": True}
    d = d.sort_values("settlementDate").drop_duplicates("settlementDate", keep="last")
    pos, titres = d["currentShortPositionQuantity"].astype(float), None
    cik = comptes.identifiants(ticker).get("cik")
    if cik:
        try:
            l = comptes._faits(cik)["dei"]["EntityCommonStockSharesOutstanding"]["units"]["shares"]
            der = max(x["end"] for x in l)
            titres = float(sum({x["val"] for x in l if x["end"] == der}))
        except Exception:
            titres = None
    il_y_a = lambda n: float(pos.iloc[-1] / pos.iloc[-1 - n] - 1) if len(pos) > n and pos.iloc[-1 - n] else None
    part = float(pos.iloc[-1] / titres * 100) if titres else None
    return {"zone": "FINRA", "vide": False, "maj": d["settlementDate"].iloc[-1], "titres": float(pos.iloc[-1]), "total": round(part, 2) if part is not None else None,
            "jours": comptes._n(d["daysToCoverQuantity"].iloc[-1], 1), "mois3": il_y_a(6), "an1": il_y_a(24),
            "rang": round(float((pos.iloc[:-1] < pos.iloc[-1]).mean() * 100)) if len(pos) > 12 else None, "releves": len(pos),
            "dates": list(d["settlementDate"]), "valeurs": [round(x / 1e6, 3) for x in pos]}


def tableau(ticker: str) -> dict:
    def calcul():
        if "." not in ticker:
            return _usa(ticker)
        isin = comptes.identifiants(ticker).get("isin")
        if not isin or not ticker.endswith((".PA", ".AS", ".BR")):
            raise ValueError("Pas de source gratuite des ventes à découvert pour cette place. Vigie couvre les actions suivies par l'AMF et les actions américaines.")
        d = _france(isin)
        if d["vide"] and not isin.startswith("FR"):
            raise ValueError("Cette action n'est pas suivie par l'AMF : ses ventes à découvert sont déclarées dans un autre pays.")
        return d
    return _en_cache(f"decouvert_{ticker}", 3600, calcul)


if __name__ == "__main__":
    import sys
    for t in sys.argv[1:] or ["UBI.PA", "AAPL"]:
        try:
            x = tableau(t)
            print(t, {k: v for k, v in x.items() if k not in ("dates", "valeurs", "fonds")}, x.get("fonds", [])[:3])
        except Exception as e:
            print(t, "ERREUR", type(e).__name__, e)

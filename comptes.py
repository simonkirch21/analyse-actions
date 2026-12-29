"""
COMPTES — Les comptes sur la durée, et l'action comparée à son propre passé
===========================================================================

Deux sources :
  - grandes entreprises américaines (S&P 500) : la SEC, le régulateur des marchés américains, qui publie les
    comptes déposés par les entreprises, trimestre par trimestre, avec leur date de dépôt ;
  - les autres : les comptes annuels de Yahoo Finance (quatre ou cinq ans).

Règle suivie pour la valorisation : à chaque date, on n'utilise que les comptes DÉJÀ PUBLIÉS ce jour-là. Diviser
le cours de janvier par un bénéfice connu en mars donnerait un historique que personne n'a pu voir.
"""

import json

import numpy as np
import pandas as pd
import requests
import yfinance as yf

import chemins
from marche import _en_cache

ENTETES = {"User-Agent": "analyse-actions/1.0"}
DELAI = 90                  # jours entre la clôture et la publication, quand la date réelle n'est pas connue

BALISES = {
    "ca": ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax",
           "SalesRevenueNet", "RevenuesNetOfInterestExpense", "SalesRevenueGoodsNet"],
    "resultat": ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"],
    "bpa": ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"],
    "actions": ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted",
                "WeightedAverageNumberOfSharesOutstandingBasic"],
    "exploitation": ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
    "investissement": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "fonds": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
}


def identifiants(ticker: str) -> dict:
    """Code ISIN (Euronext) et numéro SEC (S&P 500) d'une action de la liste."""
    liste = _en_cache("comptes_identifiants", 86400, lambda: {
        a["ticker"]: a for a in json.loads(chemins.liste_actions().read_text(encoding="utf-8"))})
    return liste.get(ticker, {})


# ---------------------------------------------------------------------------
# SEC
# ---------------------------------------------------------------------------
def _faits(cik) -> dict:
    def lire():
        r = requests.get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{int(cik):010d}.json", headers=ENTETES, timeout=30)
        r.raise_for_status()
        return r.json()["facts"]
    return _en_cache(f"comptes_sec_{cik}", 12 * 3600, lire)


def _table(faits: dict, cle: str, divisions: pd.Series) -> pd.DataFrame:
    """Toutes les valeurs déposées pour une ligne des comptes : début, fin, dépôt, valeur, balise."""
    blocs = []
    for rang, b in enumerate(BALISES[cle]):
        for unite, l in faits.get("us-gaap", {}).get(b, {}).get("units", {}).items():
            if not unite.startswith(("USD", "shares")):
                continue
            t = pd.DataFrame(l)
            t["rang"], t["balise"] = rang, b
            blocs.append(t)
    if not blocs:
        return pd.DataFrame(columns=["debut", "fin", "depot", "val", "rang", "balise", "an", "jours"])
    t = pd.concat(blocs, ignore_index=True)
    t = pd.DataFrame({"debut": pd.to_datetime(t["start"]) if "start" in t else pd.NaT, "fin": pd.to_datetime(t["end"]),
                      "depot": pd.to_datetime(t["filed"]), "val": t["val"].astype(float), "rang": t["rang"], "balise": t["balise"],
                      "an": t["form"].str.startswith(("10-K", "20-F"))})
    t["jours"] = (t["fin"] - t["debut"]).dt.days
    # Une division d'actions rend incomparables les chiffres par action déposés avant elle : on les ramène à aujourd'hui
    if cle in ("bpa", "actions") and len(divisions):
        f = t["depot"].map(lambda d: float(divisions[divisions.index > d].prod()))
        t["val"] = t["val"] / f if cle == "bpa" else t["val"] * f
    return t


def _annuel(t: pd.DataFrame, premier: bool) -> pd.DataFrame:
    """Une valeur par exercice. premier=True : telle que publiée la première fois ; sinon la dernière version déposée."""
    t = t[t["an"].astype(bool)]                                # rapports annuels seulement : certains publient aussi des cumuls glissants
    a = t[t["jours"].between(350, 380)] if t["debut"].notna().any() else t
    if a.empty:
        return a
    recent = a.groupby("balise")["fin"].max()                  # la balise encore utilisée passe avant les anciennes
    a = a.assign(vieux=-a["balise"].map(recent).astype("int64"))
    a = a.sort_values(["fin", "vieux", "rang", "depot"], ascending=[True, True, True, premier])
    return a.drop_duplicates("fin").set_index("fin")


def _douze_mois(t: pd.DataFrame) -> pd.DataFrame:
    """Cumul des douze derniers mois à chaque publication : exercice précédent + cumul de l'année − même cumul un an plus tôt."""
    ans = _annuel(t, True)
    if ans.empty:
        return pd.DataFrame(columns=["fin", "depot", "val"])
    res = [{"fin": f, "depot": l["depot"], "val": l["val"]} for f, l in ans.iterrows()]
    cumuls = t[t["jours"].between(80, 290)].sort_values(["rang", "depot"])
    for fin_ex in ans.index:
        c = cumuls[(cumuls["debut"] - fin_ex).dt.days.between(-3, 6)]
        for fin, g in c.groupby("fin"):
            l = g.sort_values(["rang", "depot"]).iloc[0]
            avant = t[(t["balise"] == l["balise"]) & (abs(t["jours"] - l["jours"]) <= 8) & (t["depot"] <= l["depot"])
                      & ((l["fin"] - t["fin"]).dt.days.between(355, 380))]
            base = t[(t["balise"] == l["balise"]) & (t["fin"] == fin_ex) & t["jours"].between(350, 380) & (t["depot"] <= l["depot"])]
            if len(avant) and len(base):
                res.append({"fin": fin, "depot": l["depot"], "val": base.sort_values("depot")["val"].iloc[-1] + l["val"] - avant.sort_values("depot")["val"].iloc[-1]})
    return pd.DataFrame(res).sort_values(["depot", "fin"]).drop_duplicates("fin").reset_index(drop=True)


def _sec(cik, divisions) -> dict:
    faits = _faits(cik)
    t = {c: _table(faits, c, divisions) for c in BALISES}
    annuel = {c: _annuel(x, False)["val"] for c, x in t.items() if len(x)}
    fins = annuel.get("resultat", pd.Series(dtype=float)).index
    an = pd.DataFrame({c: s.reindex(fins) for c, s in annuel.items()})
    if "exploitation" in an:
        an["libre"] = an["exploitation"] - (an["investissement"].fillna(0) if "investissement" in an else 0)
    # Séries utilisables pour la valorisation : par action, à la date de dépôt
    actions = _annuel(t["actions"], True)
    trimestre = t["actions"][t["actions"]["jours"].between(80, 380)].sort_values("depot").drop_duplicates("fin").sort_values("fin")
    nb = trimestre.set_index("fin")["val"] if len(trimestre) else actions["val"]
    def par_action(s):
        if s.empty or nb.empty:
            return s
        s = s.assign(val=[v / nb.iloc[max(0, nb.index.searchsorted(f, side="right") - 1)] for f, v in zip(s["fin"], s["val"])])
        return s
    series = {"bpa": _douze_mois(t["bpa"])}
    if series["bpa"].empty:
        series["bpa"] = par_action(_douze_mois(t["resultat"]))
    series["ca"] = par_action(_douze_mois(t["ca"]))
    ex, inv = _douze_mois(t["exploitation"]), _douze_mois(t["investissement"])
    if len(ex):
        l = ex.merge(inv[["fin", "val"]] if len(inv) else pd.DataFrame({"fin": pd.Series(dtype="datetime64[ns]"), "val": []}), on="fin", how="left", suffixes=("", "_i"))
        l = l[l["val_i"].notna()] if len(inv) else l
        series["libre"] = par_action(l.assign(val=l["val"] - l["val_i"].fillna(0))[["fin", "depot", "val"]])
    return {"source": "SEC", "devise": "USD", "annuel": an, "series": series, "trimestriel": True,
            "lien": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={int(cik):010d}&type=10-K"}


# ---------------------------------------------------------------------------
# Yahoo Finance
# ---------------------------------------------------------------------------
def _devise_comptes(ticker: str) -> str:
    """La devise des comptes n'est pas toujours celle du cours (TotalEnergies : cours en euros, comptes en dollars)."""
    from yfinance.data import YfData
    r = YfData().get(f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}",
                     params={"symbol": ticker, "type": "annualNetIncome", "period1": 1262304000, "period2": int(pd.Timestamp.now().timestamp())}, timeout=15)
    for x in r.json()["timeseries"]["result"]:
        for v in reversed(x.get("annualNetIncome") or []):
            if v and v.get("currencyCode"):
                return v["currencyCode"]
    raise ValueError("Devise des comptes inconnue.")


def _yahoo(ticker: str, divisions) -> dict:
    a = yf.Ticker(ticker)
    res, bil, flux = a.income_stmt, a.balance_sheet, a.cashflow
    if res is None or res.empty:
        raise ValueError("Yahoo Finance ne donne pas les comptes de cette entreprise pour le moment.")
    def ligne(d, *noms):
        for n in noms:
            if d is not None and n in d.index and d.loc[n].notna().any():
                s = d.loc[n].astype(float)
                return s[~s.index.duplicated()].sort_index()
        return pd.Series(dtype=float)
    an = pd.DataFrame({"ca": ligne(res, "Total Revenue", "Operating Revenue"), "resultat": ligne(res, "Net Income Common Stockholders", "Net Income"),
                       "libre": ligne(flux, "Free Cash Flow"), "fonds": ligne(bil, "Stockholders Equity", "Common Stock Equity"),
                       "actions": ligne(bil, "Ordinary Shares Number", "Share Issued")}).dropna(subset=["resultat"]).sort_index()
    recentes = divisions[divisions.index > an.index[0]] if len(an) else divisions
    if len(recentes):                       # nombre d'actions avant ou après division : ambigu, on écarte ces années-là
        an = an[an.index > recentes.index[-1]]
    nb = an["actions"].ffill().bfill()
    def serie(c):
        s = (an[c] / nb).dropna()
        return pd.DataFrame({"fin": s.index, "depot": s.index + pd.Timedelta(days=DELAI), "val": s.values})
    return {"source": "Yahoo Finance", "devise": _devise_comptes(ticker), "annuel": an, "trimestriel": False, "lien": None,
            "series": {"bpa": serie("resultat"), "ca": serie("ca"), "libre": serie("libre")}}


def _dossier(ticker: str) -> dict:
    def calcul():
        a = yf.Ticker(ticker)
        h = a.history(start=(pd.Timestamp.now() - pd.DateOffset(years=16)).strftime("%Y-%m-%d"), auto_adjust=False)          # cours corrigés des divisions, pas des dividendes : c'est le prix payé à l'époque
        if h.empty:
            raise ValueError("Yahoo Finance ne donne pas les cours de cette action pour le moment.")
        cours = h["Close"].dropna()
        cours.index = cours.index.tz_localize(None).normalize()
        s = h["Stock Splits"] if "Stock Splits" in h else pd.Series(dtype=float)
        s = s[s > 0]
        s.index = s.index.tz_localize(None).normalize()
        meta = a.history_metadata or {}
        cik = identifiants(ticker).get("cik")
        d = _sec(cik, s) if cik else None
        if d is None or len(d["annuel"]) < 3:                   # société récente à la SEC (nouvelle maison mère) : trop peu d'historique
            d = _yahoo(ticker, s)
        return {**d, "cours": cours, "devise_cours": meta.get("currency") or d["devise"]}
    return _en_cache(f"comptes_dossier_{ticker}", 6 * 3600, calcul)


def _change(de: str, vers: str, dates: pd.DatetimeIndex) -> pd.Series:
    if de == vers:
        return pd.Series(1.0, index=dates)
    d = yf.download(f"{de}{vers}=X", start=dates[0] - pd.Timedelta(days=10), auto_adjust=True, progress=False)["Close"]
    s = (d.iloc[:, 0] if isinstance(d, pd.DataFrame) else d).dropna()
    if s.empty:
        raise ValueError(f"Taux de change {de}/{vers} indisponible.")
    s.index = s.index.tz_localize(None).normalize()
    return s.reindex(dates.union(s.index)).ffill().reindex(dates)


def _n(x, d=4):
    return None if x is None or not np.isfinite(x) else round(float(x), d)


# ---------------------------------------------------------------------------
# Ce que montre l'application
# ---------------------------------------------------------------------------
def valorisation(ticker: str) -> dict:
    """Prix de l'action rapporté à ses bénéfices, ses ventes et sa trésorerie : aujourd'hui, et à chaque semaine passée."""
    def calcul():
        d = _dossier(ticker)
        cours, dev = d["cours"], d["devise_cours"]
        if dev in ("GBp", "ZAc", "ILA"):                         # cours en centièmes
            cours, dev = cours / 100, {"GBp": "GBP", "ZAc": "ZAR", "ILA": "ILS"}[dev]
        if "." not in ticker and d["devise"] != dev:
            raise ValueError("Action étrangère cotée aux États-Unis : le nombre d'actions par titre n'est pas connu, le calcul serait faux.")
        hebdo = cours.resample("W-FRI").last().dropna()
        hebdo.index = [min(i, cours.index[-1]) for i in hebdo.index]
        hebdo = hebdo[hebdo.index >= cours.index[-1] - pd.DateOffset(years=15)]
        fx = _change(dev, d["devise"], pd.DatetimeIndex(hebdo.index))
        prix, res, banque = hebdo * fx.values, [], _banque(ticker)
        for cle, nom, inverse in (("bpa", "PER", False), ("ca", "Prix des ventes", False), ("libre", "Rendement en trésorerie", True)):
            s = d["series"].get(cle)
            if s is None or s.empty or (banque and cle == "libre"):
                continue
            # À chaque date, le dernier exercice connu ; une ancienne période déposée en retard ne remplace pas une plus récente
            s = s.sort_values(["depot", "fin"])
            s = s[s["fin"] >= s["fin"].cummax()].drop_duplicates("depot", keep="last")
            i = s["depot"].searchsorted(prix.index, side="right") - 1
            connu = pd.Series([s["val"].iloc[k] if k >= 0 else np.nan for k in i], index=prix.index)
            age = pd.Series([(t - s["fin"].iloc[k]).days if k >= 0 else np.nan for t, k in zip(prix.index, i)], index=prix.index)
            connu[age > 700] = np.nan                            # comptes trop vieux : on ne prolonge pas
            m = (connu / prix) if inverse else (prix / connu).where(connu > 0)
            total, m = int(connu.notna().sum()), m.dropna()
            if len(m) < 52:
                continue
            m = m if inverse else m.clip(upper=200)
            v, actuel = m.values, connu.iloc[-1]
            a_jour = np.isfinite(actuel) and (inverse or actuel > 0)
            res.append({"cle": cle, "nom": nom, "inverse": inverse, "actuel": _n(v[-1]) if a_jour else None, "mediane": _n(np.median(v)),
                        "bas": _n(np.percentile(v, 25)), "haut": _n(np.percentile(v, 75)), "min": _n(v.min()), "max": _n(v.max()),
                        "rang": _n((v[:-1] < v[-1]).mean() * 100, 0) if a_jour else None, "annees": round((m.index[-1] - m.index[0]).days / 365.25, 1),
                        "negatif": _n(1 - len(m) / total, 3) if not inverse else 0, "par_action": _n(actuel), "arrete": s["fin"].iloc[-1].strftime("%Y-%m-%d"),
                        "dates": [x.strftime("%Y-%m-%d") for x in m.index], "valeurs": [_n(x) for x in v]})
        if not res:
            raise ValueError("Pas assez de comptes publiés pour comparer l'action à son passé.")
        _controler(ticker, res)
        return {"source": d["source"], "lien": d["lien"], "devise": d["devise"], "trimestriel": d["trimestriel"], "multiples": res}
    return _en_cache(f"comptes_valo_{ticker}", 3600, calcul)


def _banque(ticker: str) -> bool:
    """Banques et assurances : l'argent des clients passe dans leurs flux, leur « trésorerie libre » ne veut rien dire."""
    import base_fondamentale
    if identifiants(ticker).get("secteur") in ("Financials", "Finance"):
        return True
    return any(a["ticker"] == ticker and a.get("secteur") == "Finance" for a in base_fondamentale.charger(reconstruire_si_perimee=False) or [])


def _controler(ticker: str, res: list) -> None:
    """Garde-fou : un PER trois fois plus grand ou plus petit que celui de la base trahit une erreur d'unité (classes d'actions, etc.)."""
    import base_fondamentale
    per = next((m["actuel"] for m in res if m["cle"] == "bpa"), None)
    ref = next((a.get("per") for a in base_fondamentale.charger(reconstruire_si_perimee=False) or [] if a["ticker"] == ticker), None)
    if per and ref and ref > 0 and not 1 / 3 < per / ref < 3:
        raise ValueError("Les comptes et le cours ne portent pas sur la même action (plusieurs classes d'actions) : la comparaison serait fausse.")


def annuels(ticker: str) -> dict:
    """Les comptes année par année, dans leur version la plus récente."""
    d = _dossier(ticker)
    an = d["annuel"].tail(12)
    if an.empty:
        raise ValueError("Pas de comptes annuels pour cette entreprise.")
    return {"source": d["source"], "lien": d["lien"], "devise": d["devise"], "exercices": [x.strftime("%Y-%m-%d") for x in an.index],
            "lignes": {c: [_n(x, 2) for x in an[c]] for c in ("ca", "resultat", "libre", "fonds", "actions") if c in an and an[c].notna().sum() >= 2 and not (c == "libre" and _banque(ticker))}}



def _etages(v) -> dict:
    """Un exercice, des ventes au bénéfice net : chaque étage reçoit une somme, une charge en prend une part, le reste descend d'un étage."""
    ca, net, avant, impot = v("Total Revenue", "Operating Revenue"), v("Net Income Common Stockholders", "Net Income"), v("Pretax Income"), v("Tax Provision")
    if not ca or ca <= 0 or net is None:
        return None
    etages, reste, infime = [], ca, .002 * ca
    def charge(cle, montant):
        nonlocal reste
        if montant is not None and abs(montant) > infime:
            etages.append({"cle": cle, "entree": _n(reste, 2), "montant": _n(montant, 2)})
            reste -= montant
    op, brut, sinistres = v("Operating Income"), v("Gross Profit"), v("Net Policyholder Benefits And Claims")
    if sinistres is None and op is not None:
        if brut is not None:
            charge("cout", ca - brut)
        commercial, recherche = v("Selling General And Administration"), v("Research And Development")
        a_repartir = reste - op
        connues = sum(x for x in (commercial, recherche) if x and x > 0)
        if a_repartir > 0 and connues <= a_repartir * 1.02:
            charge("commercial", commercial if commercial and commercial > 0 else None)
            charge("recherche", recherche if recherche and recherche > 0 else None)
        charge("autres", reste - op)
        if avant is not None:
            charge("finance", reste - avant)
    elif avant is not None:                 # banques et assurances : pas de coût des ventes
        if sinistres and 0 < sinistres < ca:
            charge("sinistres", sinistres)
        charge("fonctionnement", reste - avant)
    if avant is not None:
        charge("impot", impot)
        charge("minoritaires", reste - net)
    else:
        charge("autres", reste - net)
    return {"ventes": _n(ca, 2), "etages": etages, "net": _n(net, 2)}


def argent(ticker: str) -> dict:
    """Le compte de résultat, dépense par dépense, exercice par exercice (Yahoo Finance)."""
    def calcul():
        t = yf.Ticker(ticker).income_stmt
        if t is None or t.empty:
            raise ValueError("Yahoo Finance ne donne pas le compte de résultat de cette entreprise pour le moment.")
        res = []
        for fin in sorted(t.columns)[-5:]:
            c = t[fin]
            def v(*noms):
                for n in noms:
                    if n in c.index and pd.notna(c[n]):
                        return float(c[n])
                return None
            e = _etages(v)
            if e:
                res.append({"exercice": pd.Timestamp(fin).strftime("%Y-%m-%d"), **e})
        if not res:
            raise ValueError("Pas de compte de résultat exploitable pour cette entreprise.")
        return {"source": "Yahoo Finance", "devise": _devise_comptes(ticker), "exercices": res}
    return _en_cache(f"comptes_argent_{ticker}", 6 * 3600, calcul)


if __name__ == "__main__":
    import sys
    for t in sys.argv[1:] or ["AAPL"]:
        try:
            v = valorisation(t)
            print(t, v["source"], [(m["nom"], m["actuel"], "méd", m["mediane"], "rang", m["rang"], m["annees"], "ans", m["arrete"], m["par_action"]) for m in v["multiples"]])
            a = annuels(t)
            print("  ", a["exercices"][0], a["exercices"][-1], len(a["exercices"]), {k: x[-1] for k, x in a["lignes"].items()})
        except Exception as e:
            print(t, "ERREUR", type(e).__name__, e)

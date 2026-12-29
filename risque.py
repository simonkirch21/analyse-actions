"""
RISQUE — Le poste de travail d'un risk manager
==============================================

Question : quel modèle de VaR aurait vraiment alerté à temps en 2008, 2020 et 2022 ?

On prend un portefeuille avec ses poids d'AUJOURD'HUI, on calcule ce qu'il aurait gagné ou perdu
chaque jour du passé, puis chaque modèle prévoit la VaR du lendemain avec les seules données
connues la veille. On compte ensuite les jours où la perte a dépassé la prévision.

Six modèles :
  - Historique   : quantile des 500 derniers jours
  - Normale      : moyenne et écart-type des 500 derniers jours
  - EWMA         : volatilité qui oublie vite le passé (RiskMetrics, λ = 0,94), loi normale
  - GARCH        : volatilité GARCH(1,1), chocs de Student
  - Historique filtrée : quantile historique des chocs, remis à l'échelle de la volatilité du jour
  - Valeurs extrêmes   : loi de Pareto généralisée sur la queue des chocs du GARCH (McNeil-Frey, 2000)

Contrôles : test de Kupiec (nombre de dépassements), test de Christoffersen (dépassements en
grappes), feux tricolores de Bâle, limite de VaR absolue des fonds OPCVM (20 % à 20 jours, 99 %).

Convention : VaR et ES sont des PERTES positives, en fraction de la valeur du portefeuille.
"""

import sys
import time

import numpy as np
import pandas as pd
import yfinance as yf
from scipy import stats
from scipy.optimize import minimize
from scipy.signal import lfilter
from scipy.special import gammaln, xlogy

import partie2_performance as p2
import partie3_marche as p3

FENETRE = 500             # jours d'historique utilisés par les modèles
FENETRE_GARCH = 1000      # le GARCH a besoin de plus de données pour être stable
PAS = 21                  # le GARCH et les valeurs extrêmes sont ré-estimés tous les mois
NIVEAU_VAR, NIVEAU_ES = 0.99, 0.975
LAMBDA = 0.94
LIMITE_OPCVM = 0.20       # VaR 99 % à 20 jours ouvrés : au plus 20 % de l'actif net
SANS_RISQUE = "SANS_RISQUE"
DEBUT = "2004-01-01"      # avant, Yahoo n'a pas de taux de change en euros

MODELES = {
    "historique": "Historique", "normale": "Normale", "ewma": "EWMA",
    "garch": "GARCH (Student)", "filtree": "Historique filtrée", "extremes": "Valeurs extrêmes",
}
CRISES = [("Crise financière de 2008", "2008-09-01", "2009-03-31"), ("Dette de la zone euro, 2011", "2011-07-01", "2011-12-30"),
          ("Covid, 2020", "2020-02-20", "2020-04-30"), ("Hausse des taux, 2022", "2022-01-03", "2022-10-31")]
# Fenêtres de stress : du plus haut au plus bas des marchés actions
STRESS = [("Faillite de Lehman Brothers", "2008-09-12", "2009-03-09"), ("Dette de la zone euro", "2011-07-01", "2011-09-22"),
          ("Krach du Covid", "2020-02-19", "2020-03-18"), ("Hausse des taux de 2022", "2022-01-03", "2022-10-12")]
FONDS_EXEMPLE = [
    ("ASML.AS", "ASML", 1.0), ("MC.PA", "LVMH", 1.0), ("SAN.PA", "Sanofi", 1.0), ("SU.PA", "Schneider Electric", 1.0),
    ("TTE.PA", "TotalEnergies", 1.0), ("BNP.PA", "BNP Paribas", 0.8), ("AAPL", "Apple", 0.8), ("JPM", "JPMorgan Chase", 0.7),
    ("TLT", "Obligations d'État américaines longues (ETF)", 1.5), ("GLD", "Or (ETF)", 1.2),
]


# ---------------------------------------------------------------------------
# 1. Données
# ---------------------------------------------------------------------------
def _cloture(tickers: list) -> pd.DataFrame:
    """Cours de clôture. Yahoo refuse parfois des demandes trop rapprochées : on réessaie alors."""
    for attente in (0, 4, 10):
        time.sleep(attente)
        d = yf.download(tickers, start=DEBUT, auto_adjust=True, progress=False)["Close"]
        d = d.to_frame(tickers[0]) if isinstance(d, pd.Series) else d
        if d.notna().any().sum() >= 0.8 * len(set(tickers)):
            break
    if not d.notna().any().any() and len(tickers) > 1:
        raise ValueError("Yahoo Finance limite les demandes en ce moment. Réessaie dans quelques minutes.")
    vides = [t for t in dict.fromkeys(tickers) if t not in d or d[t].notna().sum() == 0]
    for attente in (1, 3):                           # Yahoo oublie parfois quelques titres au hasard : on ne redemande que ceux-là
        if not vides or len(vides) == len(set(tickers)):
            break
        time.sleep(attente)
        plus = yf.download(vides, start=DEBUT, auto_adjust=True, progress=False)["Close"]
        plus = plus.to_frame(vides[0]) if isinstance(plus, pd.Series) else plus
        recus = [t for t in vides if t in plus and plus[t].notna().any()]
        if recus:
            d = d.drop(columns=recus, errors="ignore").join(plus[recus], how="outer")
            vides = [t for t in vides if t not in recus]
    d.index = d.index.tz_localize(None) if d.index.tz is not None else d.index
    return d


# Devise de la place, quand Yahoo ne répond pas : sans cela, un titre américain passerait pour un titre en euros
DEVISE_PLACE = {"L": "GBP", "SW": "CHF", "CO": "DKK", "ST": "SEK", "OL": "NOK", "WA": "PLN", "PR": "CZK", "BD": "HUF", "IS": "TRY", "IC": "ISK",
                "T": "JPY", "HK": "HKD", "SS": "CNY", "SZ": "CNY", "KS": "KRW", "KQ": "KRW", "TW": "TWD", "TWO": "TWD", "NS": "INR", "BO": "INR", "SI": "SGD",
                "AX": "AUD", "NZ": "NZD", "TO": "CAD", "V": "CAD", "SA": "BRL", "MX": "MXN", "JO": "ZAR", "TA": "ILS", "JK": "IDR", "KL": "MYR", "BK": "THB", "SR": "SAR"}


def _devise_place(ticker: str) -> str:
    return DEVISE_PLACE.get(ticker.rsplit(".", 1)[1], "EUR") if "." in ticker else "USD"


def _devises(tickers: list) -> dict:
    from portefeuille import infos_liste
    infos, res = infos_liste(), {}
    for t in tickers:
        dev = infos.get(t, {}).get("devise")
        if not dev:
            try:
                dev = yf.Ticker(t).fast_info.get("currency")
            except Exception:
                dev = None
        # Londres cote en pence : sans effet sur un rendement, mais le change est celui de la livre
        res[t] = {"GBp": "GBP", "GBX": "GBP", "ILA": "ILS", "ZAc": "ZAR"}.get(dev, dev) or _devise_place(t)
    return res


def charger(lignes: list, progression=print) -> dict:
    """Cours locaux, indices de référence et taux de change, sur tout l'historique disponible."""
    tickers = [l["ticker"] for l in lignes if l["ticker"] != SANS_RISQUE]
    progression("Téléchargement de 20 ans de cours…")
    dev = _devises(tickers)
    indices = {t: p3.indice_par_defaut(t) for t in tickers}
    tous = list(dict.fromkeys(tickers + list(indices.values())))
    changes = {d: f"{d}EUR=X" for d in sorted({d for d in dev.values() if d != "EUR"})}
    brut = _cloture(tous + list(changes.values()) + ["BZ=F"])    # un seul téléchargement, bien plus rapide
    px = brut.reindex(columns=tous).dropna(how="all")
    vides = [t for t in tickers if px[t].notna().sum() == 0]
    if vides:
        raise ValueError(f"Yahoo Finance n'a pas renvoyé de cours pour : {', '.join(vides)}. Vérifie le ticker, ou réessaie dans quelques minutes.")
    courts = [t for t in tickers if px[t].notna().sum() < FENETRE + 250]
    if courts:
        raise ValueError(f"Moins de trois ans de cours pour : {', '.join(courts)}. C'est trop peu pour contrôler un modèle de risque.")
    fx = pd.DataFrame({d: brut[c].ffill().reindex(px.index) for d, c in changes.items()}, index=px.index)
    sans = [d for d in changes if fx[d].isna().all()]
    if sans:
        raise ValueError(f"Taux de change introuvable pour : {', '.join(sans)}.")
    fx["EUR"] = 1.0
    return {"px": px, "fx": fx, "devises": dev, "indices": indices, "tickers": tickers, "brent": brut["BZ=F"] if "BZ=F" in brut else None}


def rendements(d: dict, poids: pd.Series) -> tuple:
    """Rendements quotidiens en euros de chaque ligne, et du portefeuille aux poids actuels."""
    t = d["tickers"]
    euros = pd.DataFrame({k: d["px"][k] * d["fx"][d["devises"][k]] for k in t}).ffill().dropna()
    r = euros.pct_change().dropna()
    r = r[(r != 0).any(axis=1)]                       # jours où toutes les places sont fermées
    if SANS_RISQUE in poids:
        r[SANS_RISQUE] = (1 + p2.TAUX_SANS_RISQUE) ** (1 / 252) - 1
    return r, (r[poids.index] * poids).sum(axis=1)


# ---------------------------------------------------------------------------
# 2. Les six modèles, prévus la veille pour le lendemain
# ---------------------------------------------------------------------------
def ajuster_garch(r: np.ndarray) -> tuple:
    """GARCH(1,1) à chocs de Student, par maximum de vraisemblance. Renvoie (ω, α, β, ν)."""
    v = r.var()
    x = r / np.sqrt(v)                                # variance 1 : optimisation plus stable

    def perte(p):
        a, b, nu = p
        if a < 0 or b < 0 or a + b >= 0.9995 or nu <= 2.05:
            return 1e10
        s2 = variance_garch(x, 1 - a - b, a, b, 1.0)[:-1]
        return -np.sum(gammaln((nu + 1) / 2) - gammaln(nu / 2) - 0.5 * np.log((nu - 2) * np.pi * s2)
                       - (nu + 1) / 2 * np.log1p(x ** 2 / (s2 * (nu - 2))))
    essais = [minimize(perte, d, method="Nelder-Mead", options={"xatol": 1e-4, "fatol": 1e-3, "maxiter": 400})
              for d in ((0.08, 0.90, 7.0), (0.15, 0.75, 5.0))]
    a, b, nu = min(essais, key=lambda e: e.fun).x
    return (1 - a - b) * v, a, b, min(nu, 60.0)


def variance_garch(r: np.ndarray, w: float, a: float, b: float, v0: float) -> np.ndarray:
    """σ²(t) = ω + α r²(t−1) + β σ²(t−1). Un élément de plus que r : le dernier est la prévision."""
    entree = np.concatenate([[v0], w + a * r ** 2])
    return lfilter([1.0], [1.0, -b], entree)


def quantile_student(p: float, nu: float) -> tuple:
    """Quantile (perte) et perte moyenne au-delà, pour une loi de Student de variance 1."""
    e, q = np.sqrt((nu - 2) / nu), stats.t.ppf(p, nu)
    return e * q, e * stats.t.pdf(q, nu) / (1 - p) * (nu + q ** 2) / (nu - 1)


def queue_pareto(pertes: np.ndarray, part: float = 0.10):
    """Loi de Pareto généralisée ajustée aux 10 % de pertes les plus fortes. Renvoie f(p) -> (VaR, ES)."""
    u = np.quantile(pertes, 1 - part)
    exces = pertes[pertes > u] - u
    xi, _, beta = stats.genpareto.fit(exces, floc=0)
    xi = float(np.clip(xi, -0.5, 0.9))
    taux = len(exces) / len(pertes)

    def f(p):
        k = (1 - p) / taux
        var = u - beta * np.log(k) if abs(xi) < 1e-6 else u + beta / xi * (k ** -xi - 1)
        return var, (var + beta - xi * u) / (1 - xi)
    return f


def _queue_glissante(x: np.ndarray, p: float) -> tuple:
    """VaR et ES historiques prévues pour chaque jour à partir des FENETRE jours précédents."""
    f = np.lib.stride_tricks.sliding_window_view(x, FENETRE)       # f[i] = x[i : i+FENETRE], prévoit i+FENETRE
    s = np.quantile(f, 1 - p, axis=1)
    es = np.array([-l[l <= q].mean() for l, q in zip(f, s)])
    return -s, es


def prevoir(r: pd.Series, progression=print) -> tuple:
    """Prévisions de VaR 99 % et d'ES 97,5 %. La ligne t n'utilise que r[:t]. La dernière ligne
    (date None) est la prévision pour la prochaine séance."""
    x, n = r.values, len(r)
    if n < FENETRE + 250:
        raise ValueError("Il faut au moins trois ans d'historique commun à toutes les lignes pour comparer les modèles.")
    T = np.arange(FENETRE, n + 1)
    var, es = {}, {}

    var["historique"], _ = _queue_glissante(x, NIVEAU_VAR)
    _, es["historique"] = _queue_glissante(x, NIVEAU_ES)

    f = np.lib.stride_tricks.sliding_window_view(x, FENETRE)
    mu, sd = f.mean(axis=1), f.std(axis=1, ddof=1)
    z99, z975 = stats.norm.ppf(NIVEAU_VAR), stats.norm.ppf(NIVEAU_ES)
    es_n = stats.norm.pdf(z975) / (1 - NIVEAU_ES)
    var["normale"], es["normale"] = z99 * sd - mu, es_n * sd - mu

    s_ewma = np.sqrt(variance_garch(x, 0.0, 1 - LAMBDA, LAMBDA, x[:60].var()))      # EWMA = GARCH sans ω
    var["ewma"], es["ewma"] = z99 * s_ewma[T], es_n * s_ewma[T]

    # Historique filtrée : chocs = rendement / volatilité prévue la veille
    chocs = x / s_ewma[:-1]
    q, _ = _queue_glissante(chocs, NIVEAU_VAR)
    _, e = _queue_glissante(chocs, NIVEAU_ES)
    var["filtree"], es["filtree"] = q * s_ewma[T], e * s_ewma[T]

    progression("Estimation du GARCH et des valeurs extrêmes, mois par mois…")
    for m in ("garch", "extremes"):
        var[m], es[m] = np.empty(len(T)), np.empty(len(T))
    param = None
    for k in range(FENETRE, n + 1, PAS):
        d, fin = max(0, k - FENETRE_GARCH), min(k + PAS, n + 1)
        passe = x[d:k]
        w, a, b, nu = param = ajuster_garch(passe)
        s = np.sqrt(variance_garch(x[d:fin - 1], w, a, b, passe.var()))              # s[i] prévoit x[d+i]
        sig = s[k - d:fin - d]
        i = slice(k - FENETRE, fin - FENETRE)
        var["garch"][i] = quantile_student(NIVEAU_VAR, nu)[0] * sig
        es["garch"][i] = quantile_student(NIVEAU_ES, nu)[1] * sig
        g = queue_pareto(-passe / s[:k - d])
        var["extremes"][i], es["extremes"][i] = g(NIVEAU_VAR)[0] * sig, g(NIVEAU_ES)[1] * sig
    dates = list(r.index[FENETRE:]) + [None]
    cols = list(MODELES)
    return (pd.DataFrame(var, index=dates)[cols], pd.DataFrame(es, index=dates)[cols],
            {"omega": param[0], "alpha": param[1], "beta": param[2], "nu": param[3]})


# ---------------------------------------------------------------------------
# 3. Contrôle des modèles (backtesting)
# ---------------------------------------------------------------------------
def kupiec(x: int, n: int, p: float) -> float:
    """p-value : le nombre de dépassements est-il compatible avec p ? (calcul en logarithmes)"""
    lr = -2 * (xlogy(n - x, 1 - p) + xlogy(x, p) - xlogy(n - x, 1 - x / n) - xlogy(x, x / n))
    return float(stats.chi2.sf(max(lr, 0), 1))


def christoffersen(e: np.ndarray) -> float:
    """p-value : un dépassement rend-il plus probable un dépassement le lendemain ?"""
    h, a = e[:-1].astype(int), e[1:].astype(int)
    n00, n01 = np.sum((h == 0) & (a == 0)), np.sum((h == 0) & (a == 1))
    n10, n11 = np.sum((h == 1) & (a == 0)), np.sum((h == 1) & (a == 1))
    if n01 + n11 == 0 or n10 + n11 == 0:
        return np.nan
    p01, p11, p = n01 / (n00 + n01), n11 / (n10 + n11), (n01 + n11) / (n00 + n01 + n10 + n11)
    h0 = xlogy(n00 + n10, 1 - p) + xlogy(n01 + n11, p)
    h1 = xlogy(n00, 1 - p01) + xlogy(n01, p01) + xlogy(n10, 1 - p11) + xlogy(n11, p11)
    return float(stats.chi2.sf(max(-2 * (h0 - h1), 0), 1))


def feu(x: int) -> str:
    """Feux tricolores de Bâle : dépassements de la VaR 99 % sur 250 jours."""
    return "vert" if x <= 4 else "orange" if x <= 9 else "rouge"


def controler(r: pd.Series, var: pd.DataFrame, es: pd.DataFrame) -> list:
    r = r.loc[var.index[0]:]
    res = []
    for m, nom in MODELES.items():
        v, e = var[m].values[:-1], es[m].values[:-1]
        dep = r.values < -v
        n, x = len(dep), int(dep.sum())
        glissant = pd.Series(dep.astype(int)).rolling(250).sum().dropna()
        pk, pc = kupiec(x, n, 1 - NIVEAU_VAR), christoffersen(dep)
        pire = r.values <= -e                                  # jours au-delà de l'ES prévue
        # Coût d'erreur (« pinball loss ») : la note de référence pour comparer des prévisions de quantile
        cout = np.mean(np.where(dep, NIVEAU_VAR, NIVEAU_VAR - 1) * (-r.values - v))
        res.append({
            "cle": m, "nom": nom, "jours": n, "depassements": x, "attendus": n * (1 - NIVEAU_VAR), "taux": x / n,
            "p_kupiec": pk, "p_christoffersen": pc, "ok_nombre": pk > 0.05, "ok_grappes": bool(np.isnan(pc) or pc > 0.05),
            "cout": float(cout) * 1e4, "var_moyenne": float(v.mean()), "jours_au_dela_es": int(pire.sum()),
            "recents": int(dep[-250:].sum()), "feu": feu(int(dep[-250:].sum())),
            "pire_annee": int(glissant.max()), "feu_pire": feu(int(glissant.max())),
            "part_rouge": float((glissant >= 10).mean()),
            "crises": [_crise(pd.Series(dep, r.index), c) for c in CRISES],
            "var_demain": float(var[m].iloc[-1]), "es_demain": float(es[m].iloc[-1]),
        })
    return res


def _crise(dep: pd.Series, c: tuple) -> dict:
    s = dep.loc[c[1]:c[2]]
    couvert = len(s) > 0 and dep.index[0] <= pd.Timestamp(c[1]) + pd.Timedelta(days=5)
    return {"nom": c[0], "depassements": int(s.sum()) if couvert else None, "attendus": len(s) * (1 - NIVEAU_VAR) if couvert else None}


def recommander(controles: list) -> dict:
    """Règle annoncée d'avance : parmi les modèles qui passent les deux tests, le plus faible coût d'erreur."""
    valides = [c for c in controles if c["ok_nombre"] and c["ok_grappes"]]
    m = min(valides or controles, key=lambda c: c["cout"])
    return {"cle": m["cle"], "nom": m["nom"], "valide": bool(valides), "nb_valides": len(valides)}


# ---------------------------------------------------------------------------
# 4. D'où vient le risque, et que se passe-t-il en cas de crise ?
# ---------------------------------------------------------------------------
def contributions(r: pd.DataFrame, poids: pd.Series, noms: dict) -> list:
    """Part de chaque ligne dans les pertes des 2,5 % de pires jours du portefeuille (décomposition d'Euler de l'ES)."""
    rp = (r[poids.index] * poids).sum(axis=1)
    pires = r[poids.index][rp <= rp.quantile(1 - NIVEAU_ES)] * poids
    part = pires.mean() / pires.mean().sum()
    return sorted([{"ticker": t, "nom": noms[t], "poids": float(poids[t]), "part_risque": float(part[t])} for t in poids.index],
                  key=lambda x: -x["part_risque"])


def betas(d: dict) -> dict:
    """Bêta de chaque ligne contre l'indice de sa place, en monnaie locale (hebdomadaire, 5 ans)."""
    h = d["px"].ffill().resample("W-FRI").last().iloc[-261:].pct_change()
    res = {}
    for t in d["tickers"]:
        c = h[[t, d["indices"][t]]].dropna().values
        res[t] = float(np.cov(c.T)[0, 1] / c[:, 1].var(ddof=1)) if len(c) > 52 else 1.0
    return res


def petrole(d: dict) -> dict:
    """Part de chaque ligne liée au Brent, en plus de son indice (hebdomadaire, 5 ans). Zéro quand le lien n'est pas net."""
    from positions import NET, regression
    if d.get("brent") is None:
        return {}
    h = d["px"].assign(BRENT=d["brent"].reindex(d["px"].index)).ffill().resample("W-FRI").last().iloc[-261:]
    r = {t: regression(h[t], h[d["indices"][t]], h["BRENT"]) for t in d["tickers"]}
    return {t: x[1] if x and abs(x[2]) >= NET else 0.0 for t, x in r.items()}


def _variation(s: pd.Series, debut: str, fin: str):
    """Variation entre deux dates, ou None si la série ne couvre pas la période."""
    s = s.dropna()
    a, b = s.loc[:debut], s.loc[:fin]
    return float(b.iloc[-1] / a.iloc[-1] - 1) if len(a) else None


def stress_historiques(d: dict, poids: pd.Series, beta: dict, noms: dict) -> list:
    """Rejoue chaque crise sur le portefeuille actuel. Une ligne qui n'était pas encore cotée est
    remplacée par bêta × son indice, et signalée."""
    res = []
    for nom, debut, fin in STRESS:
        lignes, estimes = [], []
        for t in d["tickers"]:
            local = _variation(d["px"][t], debut, fin)
            if local is None:
                ind = _variation(d["px"][d["indices"][t]], debut, fin)
                if ind is None:
                    break
                local = max(beta[t] * ind, -0.99)
                estimes.append(noms[t])
            change = _variation(d["fx"][d["devises"][t]], debut, fin) or 0.0
            lignes.append({"nom": noms[t], "variation": (1 + local) * (1 + change) - 1, "effet": poids[t] * ((1 + local) * (1 + change) - 1)})
        else:
            lignes.sort(key=lambda x: x["effet"])
            res.append({"nom": nom, "debut": debut, "fin": fin, "perte": sum(l["effet"] for l in lignes), "estimes": estimes,
                        "pire": lignes[0], "meilleur": lignes[-1], "lignes": lignes})
    return res


def stress_libre(d: dict, poids: pd.Series, beta: dict, noms: dict, marche: float, dollar: float,
                 baril: float = 0.0, gamma: dict = None) -> dict:
    """Scénario inventé : choc sur les marchés actions (transmis par le bêta), sur le dollar et sur le Brent."""
    lignes = []
    for t in d["tickers"]:
        local = max(beta[t] * marche + (gamma or {}).get(t, 0.0) * baril, -0.99)
        change = dollar if d["devises"][t] == "USD" else 0.0
        v = (1 + local) * (1 + change) - 1
        lignes.append({"nom": noms[t], "beta": beta[t], "variation": v, "effet": poids[t] * v})
    lignes.sort(key=lambda x: x["effet"])
    return {"marche": marche, "dollar": dollar, "baril": baril, "perte": sum(l["effet"] for l in lignes), "lignes": lignes}


# ---------------------------------------------------------------------------
# 5. Analyse complète
# ---------------------------------------------------------------------------
def analyser(lignes: list, progression=print) -> dict:
    lignes = [l for l in lignes if float(l.get("montant") or 0) > 0]
    if not [l for l in lignes if l["ticker"] != SANS_RISQUE]:
        raise ValueError("Ajoute au moins une action avec un montant pour mesurer le risque.")
    noms = {l["ticker"]: l.get("nom") or l["ticker"] for l in lignes}
    montants = pd.Series({l["ticker"]: float(l["montant"]) for l in lignes})
    total, poids = float(montants.sum()), montants / montants.sum()

    d = charger(lignes, progression)
    r, rp = rendements(d, poids)
    progression("Prévision de la VaR, jour après jour…")
    var, es, garch = prevoir(rp, progression)
    progression("Contrôle des modèles et tests de résistance…")
    ctrl = controler(rp, var, es)
    reco = recommander(ctrl)
    beta = betas(d)
    beta[SANS_RISQUE] = 0.0
    v1 = next(c for c in ctrl if c["cle"] == reco["cle"])["var_demain"]
    v20 = v1 * np.sqrt(20)
    # Les bourses américaines ferment après l'Europe : le risque quotidien mélangé est un peu sous-estimé
    vol_j = float(rp.iloc[-1260:].std() * np.sqrt(252))
    vol_h = float(((1 + rp).resample("W-FRI").prod() - 1).iloc[-260:].std() * np.sqrt(52))
    test = rp.loc[var.index[0]:]
    limitante = max(d["tickers"], key=lambda t: d["px"][t].first_valid_index())
    return {
        "total": total, "nb": len(lignes), "debut": str(test.index[0].date()), "fin": str(test.index[-1].date()),
        "debut_donnees": str(rp.index[0].date()), "limitante": noms[limitante], "controles": ctrl, "recommandation": reco, "garch": garch,
        "opcvm": {"var_20j": float(v20), "limite": LIMITE_OPCVM, "utilisation": float(v20 / LIMITE_OPCVM)},
        "vol_quotidienne": vol_j, "vol_hebdo": vol_h, "contributions": contributions(r, poids, noms),
        "stress": stress_historiques(d, poids, beta, noms), "scenario": stress_libre(d, poids, beta, noms, -0.20, -0.10),
        "pires_jours": [{"date": str(i.date()), "perte": float(x)} for i, x in test.nsmallest(8).items()],
        "serie": {"dates": [str(i.date()) for i in test.index], "r": [round(float(x), 5) for x in test],
                  **{m: [round(float(x), 5) for x in var[m].values[:-1]] for m in MODELES}},
        "_contexte": {"d": d, "poids": poids, "beta": beta, "petrole": petrole(d), "noms": noms, "r": r, "rp": rp, "montants": montants},
    }


# ---------------------------------------------------------------------------
# 6. Mesures détaillées (pour les documents PDF)
# ---------------------------------------------------------------------------
CLASSES_PRIIPS = [0.005, 0.05, 0.12, 0.20, 0.30, 0.80]        # bornes de volatilité annuelle des classes 1 à 7
PART_VOLUME = 0.20           # on suppose vendre au plus 20 % des échanges quotidiens, pour ne pas faire baisser le cours


def _episodes(valeur: pd.Series, n: int = 5) -> list:
    """Les plus fortes baisses, du plus haut au retour à ce niveau (sans chevauchement)."""
    haut = valeur.cummax()
    groupe = (valeur >= haut).cumsum()
    res = []
    for _, v in valeur.groupby(groupe):
        if len(v) < 2:
            continue
        creux = v.idxmin()
        suite = valeur.loc[v.index[-1]:].iloc[1:]
        res.append({"debut": v.index[0], "creux": creux, "retour": suite.index[0] if len(suite) else None,
                    "perte": float(v.min() / v.iloc[0] - 1), "jours_baisse": (creux - v.index[0]).days,
                    "jours_total": (suite.index[0] - v.index[0]).days if len(suite) else None})
    return sorted(res, key=lambda e: e["perte"])[:n]


def _hors_diagonale(c: pd.DataFrame) -> float:
    m = c.values
    return float(m[np.triu_indices(len(m), 1)].mean())


def approfondir(a: dict) -> dict:
    """Complète le résultat de analyser() : distribution, horizons, volatilité, épisodes de baisse,
    corrélations en crise, part propre à l'entreprise, liquidité, grille de scénarios."""
    x = a["_contexte"]
    d, poids, beta, noms, r, rp = (x[k] for k in ("d", "poids", "beta", "noms", "r", "rp"))
    titres, seul = d["tickers"], len(d["tickers"]) == 1
    v1 = next(c for c in a["controles"] if c["cle"] == a["recommandation"]["cle"])["var_demain"]

    # Horizons : règle de la racine du temps, et pertes vraiment observées sur h jours
    cumul = np.log1p(rp).cumsum()
    horizons = []
    for h in (1, 5, 10, 20, 60):
        rh = np.expm1(cumul.diff(h).dropna())
        horizons.append({"jours": h, "racine": float(v1 * np.sqrt(h)), "observee": float(-rh.quantile(0.01)), "pire": float(-rh.min())})
    seuils = []
    for n in (0.95, 0.975, 0.99, 0.995):
        q = rp.quantile(1 - n)
        seuils.append({"niveau": n, "var": float(-q), "es": float(-rp[rp <= q].mean())})

    sd = rp.std()
    extremes = int((rp.abs() > 4 * sd).sum())
    forme = {"rendement": float((1 + rp).prod() ** (252 / len(rp)) - 1), "vol": float(sd * np.sqrt(252)), "skew": float(stats.skew(rp)),
             "kurt": float(stats.kurtosis(rp)), "extremes": extremes, "extremes_normale": float(len(rp) * 2 * stats.norm.sf(4)),
             "jours": len(rp), "pire": float(rp.min()), "pire_date": rp.idxmin(), "meilleur": float(rp.max())}
    vol = pd.Series(np.sqrt(variance_garch(rp.values, 0.0, 1 - LAMBDA, LAMBDA, rp.values[:60].var()))[1:] * np.sqrt(252), rp.index)
    persistance = a["garch"]["alpha"] + a["garch"]["beta"]
    vol_info = {"actuelle": float(vol.iloc[-1]), "mediane": float(vol.median()), "max": float(vol.max()), "max_date": vol.idxmax(),
                "rang": float((vol <= vol.iloc[-1]).mean()), "demi_vie": float(np.log(0.5) / np.log(persistance)) if 0 < persistance < 1 else None}
    classe = 1 + sum(forme["vol"] >= b for b in CLASSES_PRIIPS)

    # Part du risque qui vient du marché (indice mondial) et part propre, sur des rendements hebdomadaires
    hebdo = lambda q: ((1 + q).resample("W-FRI").prod() - 1)
    monde = _cloture(["URTH", "USDEUR=X"]).ffill().dropna()
    m = hebdo((monde["URTH"] * monde["USDEUR=X"]).pct_change().dropna())
    c = pd.concat([hebdo(rp), m], axis=1, join="inner").dropna().iloc[-260:]
    marche = {"beta": float(c.cov().iloc[0, 1] / c.iloc[:, 1].var()), "r2": float(c.corr().iloc[0, 1] ** 2)}

    corr = None
    if not seul:
        h = pd.DataFrame({t: hebdo(r[t]) for t in titres}).dropna()
        en_crise = pd.Series(False, h.index)
        for _, debut, fin in CRISES:
            en_crise |= (h.index >= debut) & (h.index <= fin)
        corr = {"normale": h[~en_crise].corr(), "crise": h[en_crise].corr() if en_crise.sum() >= 20 else None}
        corr["moy_normale"] = _hors_diagonale(corr["normale"])
        corr["moy_crise"] = _hors_diagonale(corr["crise"]) if corr["crise"] is not None else None

    # Liquidité : jours nécessaires pour tout vendre sans dépasser 20 % des volumes habituels
    vol_ech = yf.download(titres, period="4mo", auto_adjust=False, progress=False)
    liquidite = []
    for t in titres:
        try:
            v = (vol_ech["Volume"][t] * vol_ech["Close"][t]).dropna().iloc[-60:].median()
            v *= d["fx"][d["devises"][t]].iloc[-1] * (0.01 if t.endswith(".L") else 1)      # Londres cote en pence
            montant = float(x["montants"][t])
            liquidite.append({"nom": noms[t], "montant": montant, "volume": float(v), "jours": float(montant / (PART_VOLUME * v)) if v else None})
        except (KeyError, IndexError):
            continue
    liquidite.sort(key=lambda l: -(l["jours"] or 0))

    marches = [-0.5, -0.4, -0.3, -0.2, -0.1, 0.1]
    if seul:                 # une action : choc de marché et choc propre à l'entreprise
        autres = [0.0, -0.1, -0.2, -0.3]
        b = beta[titres[0]] * poids[titres[0]]
        grille = [[max((1 + max(b * k, -0.99)) * (1 + e) - 1, -1) for e in autres] for k in marches]
    else:
        autres = [-0.2, -0.1, 0.0, 0.1]
        grille = [[stress_libre(d, poids, beta, noms, k, e)["perte"] for e in autres] for k in marches]
    valeur = (1 + rp).cumprod()
    return {"seul": seul, "horizons": horizons, "seuils": seuils, "forme": forme, "vol": vol, "vol_info": vol_info, "classe": classe, "marche": marche,
            "corr": corr, "liquidite": liquidite, "grille": {"marches": marches, "autres": autres, "valeurs": grille},
            "episodes": _episodes(valeur), "valeur": valeur, "repli": valeur / valeur.cummax() - 1}


def fonds_exemple(total: float = 10e6) -> list:
    s = sum(p for _, _, p in FONDS_EXEMPLE)
    return [{"ticker": t, "nom": n, "montant": round(total * p / s)} for t, n, p in FONDS_EXEMPLE]


if __name__ == "__main__":
    lignes = [{"ticker": a.split(":")[0], "montant": a.split(":")[1]} for a in sys.argv[1:]] or fonds_exemple()
    a = analyser(lignes)
    print(f"\n{a['nb']} lignes, {a['total']:,.0f} €, testé du {a['debut']} au {a['fin']} (historique limité par {a['limitante']})\n")
    print(f"{'Modèle':22s} {'dép.':>5s} {'att.':>5s} {'Kupiec':>7s} {'Christ.':>7s} {'coût':>6s} {'VaR moy':>8s} {'pire an':>8s}  crises")
    for c in a["controles"]:
        print(f"{c['nom']:22s} {c['depassements']:5d} {c['attendus']:5.0f} {c['p_kupiec']:7.3f} {c['p_christoffersen']:7.3f} {c['cout']:6.3f} "
              f"{c['var_moyenne']:8.2%} {c['pire_annee']:5d} {c['feu_pire'][:3]}  {[k['depassements'] for k in c['crises']]}")
    print("\nRecommandé :", a["recommandation"], "| VaR 20 j :", f"{a['opcvm']['var_20j']:.1%}", "| vol jour/hebdo", round(a["vol_quotidienne"], 3), round(a["vol_hebdo"], 3))
    for s in a["stress"]:
        print(f"  {s['nom']:30s} {s['perte']:+.1%}  pire : {s['pire']['nom']} {s['pire']['variation']:+.0%}  estimés : {s['estimes']}")
    print("  scénario libre", f"{a['scenario']['perte']:+.1%}")
    print("Contributions :", [(c["nom"], f"{c['poids']:.0%}→{c['part_risque']:.0%}") for c in a["contributions"]])

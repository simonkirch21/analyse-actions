"""
PORTEFEUILLE OPTIMAL — Construire un portefeuille selon un profil, un capital, un nombre d'actions et des marchés
================================================================================================================

  1. TRI      : dans la base de l'app (S&P 500, marchés réglementés d'Euronext, grands indices européens), on garde les entreprises des marchés
                choisis, assez grandes pour s'échanger facilement, puis les ~40 qui collent le mieux au profil.
  2. RISQUE   : 5 ans de cours en euros, rendements hebdomadaires, covariances « rétrécies » vers une corrélation
                moyenne (Ledoit et Wolf, 2004) : les corrélations mesurées sur le passé sont trop bruitées pour être crues telles quelles.
  3. CALCUL   : optimisation de Markowitz sans vente à découvert, avec un poids maximal par action et par secteur.
                On retire les actions les moins utiles jusqu'au nombre demandé.
  4. ACHAT    : conversion en nombre d'actions entières pour le capital donné.

Les trois profils changent ce que l'on maximise :
  calme      la variance la plus faible possible ;
  dividende  le rendement du dividende, moins une pénalité de risque ;
  risque     le rendement attendu, avec une faible pénalité de risque.

Le rendement attendu vient du bêta (MEDAF : taux sans risque + bêta × prime de marché), pas des hausses passées, qui
prédisent très mal l'avenir. C'est un outil pédagogique : le résultat décrit le passé, il ne conseille aucun achat.
"""

import math
import re
import time

import numpy as np
import pandas as pd
import yfinance as yf
from scipy.optimize import minimize

import base_fondamentale
import chemins
from portefeuille import REFERENCE, RF, infos_liste

PRIME = 0.05                # prime de risque du marché, hypothèse
SEMAINES = 52
NB_CANDIDATS = 40
SECTEUR_MAX = 0.40
PLACES = {"fr": {"Paris"}, "us": {"S&P 500"}, "nl": {"Amsterdam"}, "be": {"Bruxelles"}, "it": {"Milan"},
          "pt": {"Lisbonne"}, "ie": {"Dublin"}, "no": {"Oslo"}}
PLACES["euronext"] = set().union(*(v for k, v in PLACES.items() if k != "us"))
PLACES.update({"de": {"Francfort (DAX)"}, "gb": {"Londres (FTSE 100)"}, "es": {"Madrid (IBEX 35)"}, "ch": {"Zurich (SMI)"}, "se": {"Stockholm (OMXS30)"}})
FONDS = {"ALW.L", "FCIT.L", "PSH.L", "PCT.L", "SMT.L"}      # fonds cotés à Londres : ce ne sont pas des entreprises
PROFILS = {"risque": "Profil risque", "dividende": "Profil dividende", "calme": "Profil calme"}
FICHIER = chemins.DONNEES / "data" / "optimal_prix.pkl"


# ---------------------------------------------------------------------------
# 1. Tri des entreprises
# ---------------------------------------------------------------------------
def _nom_simple(nom: str) -> str:
    n = re.sub(r"\b(class [a-c]|inc|corp|plc|sa|nv|se|spa|asa|the|group|groupe|holdings?|company|co|ltd|ag|ab|series [a-c])\b", " ", (nom or "").lower())
    return re.sub(r"[^a-z0-9]", "", n)[:9]


def _rang(actions: list, cle, croissant: bool = True) -> dict:
    """Rang entre 0 et 1 (1 = le meilleur pour le critère) ; donnée absente = 0,3."""
    connus = sorted((a for a in actions if cle(a) is not None), key=cle, reverse=not croissant)
    n = max(1, len(connus) - 1)
    r = {a["ticker"]: i / n for i, a in enumerate(connus)}
    return {a["ticker"]: r.get(a["ticker"], 0.3) for a in actions}


def candidats(base: list, profil: str, marches: list, nombre: int) -> list:
    places = set().union(*(PLACES[m] for m in marches))
    tous = [a for a in base if a["place"] in places and a.get("capi_eur") and a["ticker"] not in FONDS]

    def tient(a, taille):
        if a["capi_eur"] < taille:
            return False
        if profil == "dividende":        # au-delà de 9 %, le marché s'attend en général à une coupe du dividende
            return a.get("rdt_div") and 0.02 <= a["rdt_div"] <= 0.09 and (a.get("marge_nette") or 0) > 0 and (a.get("var_1an") or 0) > -0.40
        if profil == "risque":
            return a.get("beta") is not None and 1.0 <= a["beta"] <= 2.6 and (a.get("marge_nette") or 0) > 0
        return a.get("beta") is not None and (a.get("marge_nette") or 0) > 0
    choix = []
    for taille in (5e9, 2e9, 5e8, 1e8):  # les petites places ont peu de grandes entreprises : on descend si besoin
        choix = [a for a in tous if tient(a, taille)]
        if len(choix) >= 2 * nombre + 10:
            break
    taille = _rang(choix, lambda a: a["capi_eur"])
    if profil == "dividende":
        r, d = _rang(choix, lambda a: a["rdt_div"]), _rang(choix, lambda a: a.get("levier"), False)
        note = lambda t: 0.55 * r[t] + 0.20 * d[t] + 0.25 * taille[t]
    elif profil == "risque":
        b, c, e = _rang(choix, lambda a: a["beta"]), _rang(choix, lambda a: a.get("croissance_ca")), _rang(choix, lambda a: a.get("roe"))
        note = lambda t: 0.35 * b[t] + 0.25 * c[t] + 0.20 * e[t] + 0.20 * taille[t]
    else:
        b = _rang(choix, lambda a: a["beta"], False)
        note = lambda t: 0.65 * b[t] + 0.35 * taille[t]
    garde, noms, secteurs = [], set(), {}
    for a in sorted(choix, key=lambda a: -note(a["ticker"])):
        s = a.get("secteur") or "Non renseigné"
        if _nom_simple(a["nom"]) in noms or secteurs.get(s, 0) >= NB_CANDIDATS // 4:    # une entreprise cotée deux fois ne compte qu'une fois
            continue
        noms.add(_nom_simple(a["nom"]))
        secteurs[s] = secteurs.get(s, 0) + 1
        garde.append(a)
        if len(garde) >= max(NB_CANDIDATS, 2 * nombre):
            break
    return garde


# ---------------------------------------------------------------------------
# 2. Cours et risque
# ---------------------------------------------------------------------------
def _telecharger(tickers: list) -> tuple:
    d = yf.download(tickers, period="5y", auto_adjust=True, actions=True, progress=False)
    return d["Close"], (d["Dividends"] if "Dividends" in d else pd.DataFrame())


def _donnees(tickers: list, progression=print) -> tuple:
    """Cours (devise d'origine) et dividendes, gardés un jour sur le disque pour ne pas redemander les mêmes."""
    try:
        m = pd.read_pickle(FICHIER)
    except Exception:
        m = {}
    frais = {t for t, v in m.items() if time.time() - v["date"] < 20 * 3600}
    manque = [t for t in tickers if t not in frais]
    if manque:
        progression(f"Téléchargement de 5 ans de cours pour {len([t for t in manque if '=X' not in t])} actions…")
        try:
            cours, div = _telecharger(manque)
        except Exception:
            cours, div = pd.DataFrame(), pd.DataFrame()
        for t in manque:
            if t in cours and cours[t].count() > 100:
                m[t] = {"date": time.time(), "cours": cours[t].dropna(), "div": div[t][div[t] > 0] if t in div else pd.Series(dtype=float)}
        try:
            FICHIER.parent.mkdir(exist_ok=True)
            pd.to_pickle({t: v for t, v in m.items() if time.time() - v["date"] < 15 * 86400}, FICHIER)
        except OSError:
            pass
    return {t: m[t]["cours"] for t in tickers if t in m}, {t: m[t]["div"] for t in tickers if t in m}


def dividende_regulier(cours: pd.Series, div: pd.Series) -> float:
    """Dividende annuel ÷ cours, prudent : la médiane des trois dernières années, pour ignorer un versement exceptionnel."""
    if div is None or div.empty:
        return 0.0
    fin = cours.index[-1]
    ans = [float(div[(div.index > fin - pd.DateOffset(years=k + 1)) & (div.index <= fin - pd.DateOffset(years=k))].sum()) for k in range(3)]
    return min(float(np.median(ans)), ans[0] * 1.05 if ans[0] else 0.0) / float(cours.iloc[-1])


def covariance(r: pd.DataFrame) -> np.ndarray:
    """Covariance annuelle, corrélations rétrécies vers leur moyenne (intensité de Ledoit et Wolf, 2004)."""
    x = (r - r.mean()).to_numpy()
    t, n = x.shape
    s = x.T @ x / t
    e = np.sqrt(np.diag(s))
    c = s / np.outer(e, e)
    moy = (c.sum() - n) / (n * (n - 1)) if n > 1 else 0.0
    f = moy * np.outer(e, e)
    np.fill_diagonal(f, np.diag(s))
    y = x ** 2
    pi_ = y.T @ y / t - s ** 2
    th = (x ** 3).T @ x / t - np.diag(s)[:, None] * s
    np.fill_diagonal(th, 0)
    rho = np.trace(pi_) + moy * (np.outer(1 / e, e) * th).sum()
    g = ((s - f) ** 2).sum()
    k = min(1.0, max(0.0, (pi_.sum() - rho) / g / t)) if g > 0 else 0.0
    return (k * f + (1 - k) * s) * SEMAINES


# ---------------------------------------------------------------------------
# 3. Optimisation
# ---------------------------------------------------------------------------
def _objectif(profil: str, mu, div) -> tuple:
    """Ce que le profil cherche à gagner, et le prix qu'il accorde au risque."""
    return {"calme": (np.zeros(len(mu)), 1.0), "dividende": (np.asarray(div), 0.8), "risque": (np.asarray(mu), 0.7)}[profil]


def poids_optimaux(profil: str, mu, div, cov, secteurs: list, mini: float, maxi: float) -> np.ndarray:
    n = len(mu)
    gain, aversion = _objectif(profil, mu, div)
    f = lambda w: aversion * (w @ cov @ w) / 2 - gain @ w
    jac = lambda w: aversion * (cov @ w) - gain
    contraintes = [{"type": "eq", "fun": lambda w: w.sum() - 1, "jac": lambda w: np.ones(n)}]
    groupes = [np.array([x == s for x in secteurs], float) for s in sorted(set(secteurs))]
    if sum(min(SECTEUR_MAX, g.sum() * maxi) for g in groupes) >= 1.0 + 1e-6 and all(g.sum() * mini <= SECTEUR_MAX for g in groupes):
        contraintes += [{"type": "ineq", "fun": lambda w, g=g: SECTEUR_MAX - g @ w, "jac": lambda w, g=g: -g} for g in groupes if g.sum() * maxi > SECTEUR_MAX]
    res = minimize(f, np.full(n, 1 / n), jac=jac, bounds=[(mini, maxi)] * n, constraints=contraintes, method="SLSQP", options={"maxiter": 300, "ftol": 1e-10})
    if not np.isfinite(res.x).all() or abs(res.x.sum() - 1) > 1e-3:
        return np.full(n, 1 / n)
    return np.clip(res.x, 0, None) / np.clip(res.x, 0, None).sum()


def choisir(profil: str, mu, div, cov, secteurs: list, nombre: int) -> tuple:
    """Retire peu à peu les actions les moins utiles, puis essaie d'échanger chaque action gardée contre une autre
    tant que le portefeuille s'améliore. Renvoie (indices, poids)."""
    ici = np.arange(len(mu))
    maxi = min(1.0, max(2.0 / nombre, 1 / nombre + 0.02)) if nombre > 2 else 0.7
    sous = lambda i: (mu[i], div[i], cov[np.ix_(i, i)], [secteurs[k] for k in i])
    while len(ici) > nombre:
        w = poids_optimaux(profil, *sous(ici), 0.0, maxi)
        # à poids nul, on retire d'abord ce qui apporte le moins : la pire dérivée de l'objectif
        g, a = _objectif(profil, mu[ici], div[ici])
        pente = a * (cov[np.ix_(ici, ici)] @ w) - g
        ordre = np.lexsort((-pente, np.round(w, 4)))
        ici = np.sort(ici[ordre[max(1, min(len(ici) - nombre, len(ici) // 5)):]])
    mini = min(0.4 / nombre, 0.05)
    gain, a = _objectif(profil, mu, div)

    def essai(i):
        w = poids_optimaux(profil, *sous(i), mini, maxi)
        return a * (w @ cov[np.ix_(i, i)] @ w) / 2 - gain[i] @ w, w
    note, w = essai(ici)
    fin, mieux = time.time() + 6, True
    while mieux and time.time() < fin:
        mieux = False
        pente = a * (cov[:, ici] @ w) - gain                 # les plus prometteuses d'abord
        for entre in [j for j in np.argsort(pente) if j not in ici]:
            for k in np.argsort(w):
                if time.time() > fin:
                    break
                autre = np.sort(np.append(np.delete(ici, k), entre))
                n2, w2 = essai(autre)
                if n2 < note - 1e-7:
                    ici, note, w, mieux = autre, n2, w2, True
                    break
            if mieux:
                break
    return ici, w


def repartir(poids, prix, capital: float, entieres: bool) -> np.ndarray:
    """Nombre d'actions à acheter. Entières : on arrondit en dessous, puis on complète la ligne la plus en retard."""
    poids, prix = np.asarray(poids, float), np.asarray(prix, float)
    if not entieres:
        return np.floor(poids * capital / prix * 1e4) / 1e4
    q = np.maximum(1, np.floor(poids * capital / prix))
    while (q * prix).sum() > capital:                      # une action de chaque coûte trop : on allège la ligne la plus au-dessus de sa cible
        ecart = np.where(q > 1, q * prix - poids * capital, -np.inf)
        if not np.isfinite(ecart).any():
            raise ValueError("Ce capital ne suffit pas pour acheter au moins une action de chaque. Baisse le nombre d'actions, ou accepte les fractions.")
        q[int(np.argmax(ecart))] -= 1
    for _ in range(100000):
        reste = capital - (q * prix).sum()
        gain = np.where(prix <= reste, np.abs(q * prix - poids * capital) - np.abs((q + 1) * prix - poids * capital), -np.inf)
        if gain.max() <= 0:
            break
        q[int(np.argmax(gain))] += 1
    return q


# ---------------------------------------------------------------------------
# 4. Le portefeuille
# ---------------------------------------------------------------------------
def _mesures(valeur: pd.Series) -> dict:
    r = valeur.pct_change().dropna()
    return {"vol": float(r.std() * math.sqrt(SEMAINES)), "pire": float((valeur / valeur.cummax() - 1).min())}


def valider(d: dict) -> dict:
    profil = d.get("profil")
    if profil not in PROFILS:
        raise ValueError("Choisis un profil.")
    try:
        capital, nombre = float(d.get("capital")), int(d.get("nombre"))
    except (TypeError, ValueError):
        raise ValueError("Indique un capital et un nombre d'actions.")
    if not 100 <= capital <= 10_000_000:
        raise ValueError("Le capital doit être compris entre 100 € et 10 millions d'euros.")
    if not 3 <= nombre <= 25:
        raise ValueError("Choisis entre 3 et 25 actions.")
    marches = [m for m in PLACES if m in (d.get("marches") or [])]
    if not marches:
        raise ValueError("Choisis au moins un marché.")
    return {"profil": profil, "capital": capital, "nombre": nombre, "marches": marches, "entieres": d.get("entieres") is not False}


def calculer(profil: str, capital: float, nombre: int, marches: list, entieres: bool = True, progression=print) -> dict:
    progression("Tri des entreprises…")
    base = base_fondamentale.charger(europe=True)
    presentes = {a["place"] for a in base or []}
    if any(not PLACES[m] & presentes for m in marches):     # base absente, ou d'avant l'ajout d'un marché
        e = base_fondamentale.etat
        raise ValueError(f"L'app prépare sa base d'entreprises ({e['faits']} sur {e['total'] or '1 500'}). Réessaie dans deux minutes.")
    cand = candidats(base, profil, marches, nombre)
    if len(cand) < nombre:
        s = "s" if len(cand) > 1 else ""
        raise ValueError((f"Seulement {len(cand)} entreprise{s} correspond{'ent' if s else ''}" if cand else "Aucune entreprise ne correspond")
                         + " à ce profil sur ces marchés. Ajoute un marché ou baisse le nombre d'actions.")
    infos = infos_liste()
    devise = {a["ticker"]: a.get("cotation") or infos.get(a["ticker"], {}).get("devise") or "EUR" for a in cand}
    pence = {t for t, dev in devise.items() if dev == "GBp"}                  # la plupart des actions de Londres
    devise.update({t: "GBP" for t in pence})
    changes = [f"{x}EUR=X" for x in sorted(set(devise.values()) | {"USD"}) if x != "EUR"]
    cours, divs = _donnees([a["ticker"] for a in cand] + changes + [REFERENCE], progression)

    progression("Mesure du risque de chaque action…")
    def en_euros(t, dev):
        s = cours[t].copy()
        s.index = pd.DatetimeIndex(s.index).tz_localize(None)
        if t in pence:
            s = s / 100
        if dev == "EUR":
            return s
        if f"{dev}EUR=X" not in cours:
            return None
        fx = cours[f"{dev}EUR=X"].copy()
        fx.index = pd.DatetimeIndex(fx.index).tz_localize(None)
        return s * fx.reindex(s.index.union(fx.index)).ffill().reindex(s.index)
    hebdo, prix, rdt, cheres = {}, {}, {}, []
    for a in cand:
        t = a["ticker"]
        s = en_euros(t, devise[t]) if t in cours else None
        s = s.dropna() if s is not None else None
        if s is None or len(s) < 1000:                      # il faut près de 4 ans de recul
            continue
        h = s.resample("W-FRI").last().ffill()
        r = h.pct_change().dropna()
        if (r == 0).mean() > 0.10 or r.abs().max() > 0.9:    # action qui ne s'échange presque pas, ou donnée fausse
            continue
        d = dividende_regulier(cours[t], divs.get(t))
        if profil == "dividende" and not 0.015 <= d <= 0.09:
            continue
        hebdo[t], prix[t], rdt[t] = h, float(s.iloc[-1]), d
    if entieres:                                            # une seule action ne doit pas dépasser une part égale du capital
        cheres = [t for t in hebdo if prix[t] > capital / nombre]
        if len(hebdo) - len(cheres) >= nombre:
            hebdo = {t: h for t, h in hebdo.items() if t not in cheres}
        elif capital < nombre * 60 or sum(sorted(prix[t] for t in hebdo)[:nombre]) > capital * 0.9:
            raise ValueError("Ce capital est trop petit pour autant d'actions entières. Baisse le nombre d'actions, augmente le capital ou accepte les fractions.")
        else:
            hebdo = {t: hebdo[t] for t in sorted(hebdo, key=lambda t: prix[t])[:nombre]}
            cheres = [t for t in cheres if t not in hebdo]
    if len(hebdo) < nombre:
        if sum(a["ticker"] in cours for a in cand) < 0.7 * len(cand):
            raise ValueError("Yahoo Finance n'a pas donné tous les cours. Réessaie dans quelques minutes.")
        raise ValueError(f"Seulement {len(hebdo)} entreprise{'s' if len(hebdo) > 1 else ''} de ces marchés {'ont' if len(hebdo) > 1 else 'a'} assez d'échanges et d'historique pour ce profil. "
                         "Ajoute un marché ou baisse le nombre d'actions.")
    fiches = {a["ticker"]: a for a in cand}
    T = [t for t in fiches if t in hebdo]
    P = pd.DataFrame({t: hebdo[t] for t in T}).ffill().dropna()
    if len(P) < 130:
        raise ValueError("Historique commun trop court pour mesurer le risque.")

    progression(f"Recherche de la meilleure combinaison de {nombre} actions…")
    cov = covariance(P.pct_change().dropna())
    beta = np.array([min(2.5, max(0.2, fiches[t].get("beta") if fiches[t].get("beta") is not None else 1.0)) for t in T])
    beta = 0.67 * beta + 0.33                               # correction de Blume : un bêta mesuré revient vers 1
    mu, div = RF + beta * PRIME, np.array([rdt[t] for t in T])
    ici, w = choisir(profil, mu, div, cov, [fiches[t].get("secteur") or "Non renseigné" for t in T], nombre)

    progression("Répartition du capital…")
    noms = [T[i] for i in ici]
    q = repartir(w, [prix[t] for t in noms], capital, entieres)
    montant = q * np.array([prix[t] for t in noms])
    investi = float(montant.sum())
    reel = montant / investi
    sous = cov[np.ix_(ici, ici)]
    vol = float(np.sqrt(reel @ sous @ reel))
    part_risque = reel * (sous @ reel) / vol ** 2
    lignes = [{"ticker": t, "nom": fiches[t]["nom"], "place": fiches[t]["place"], "secteur": fiches[t].get("secteur") or "Non renseigné",
               "quantite": float(q[k]), "prix": prix[t], "montant": float(montant[k]), "poids": float(reel[k]), "cible": float(w[k]),
               "risque": float(part_risque[k]), "beta": fiches[t].get("beta"), "rdt_div": rdt[t]} for k, t in enumerate(noms)]
    lignes.sort(key=lambda l: -l["montant"])

    # Ce qu'auraient subi ces poids, remis à niveau chaque semaine, face au marché mondial et à des parts égales
    R = P[noms].pct_change().dropna()
    passe = {"portefeuille": _mesures((1 + R @ reel).cumprod())}
    if REFERENCE in cours:
        m = en_euros(REFERENCE, "USD")
        if m is not None:
            passe["monde"] = _mesures(m.resample("W-FRI").last().ffill().reindex(P.index).ffill().dropna())
    attendu = float(reel @ mu[ici])
    par_secteur = {}
    for l in lignes:
        par_secteur[l["secteur"]] = par_secteur.get(l["secteur"], 0) + l["poids"]
    return {"profil": profil, "nom_profil": PROFILS[profil], "capital": capital, "nombre": nombre, "marches": marches, "entieres": entieres,
            "investi": investi, "reste": capital - investi, "lignes": lignes, "secteurs": sorted(par_secteur.items(), key=lambda x: -x[1]),
            "vol": vol, "rendement_attendu": attendu, "fourchette": [attendu - 1.645 * vol, attendu + 1.645 * vol],
            "dividendes": float(sum(l["montant"] * l["rdt_div"] for l in lignes)), "passe": passe, "debut": P.index[0].strftime("%Y-%m-%d"),
            "etudiees": len(T), "trop_cheres": len(cheres), "date": max(cours[t].index[-1] for t in noms).strftime("%Y-%m-%d"), "taux": RF, "prime": PRIME}


if __name__ == "__main__":
    import sys
    p, c, n, m = (sys.argv[1:] + ["calme", "5000", "8", "fr"][len(sys.argv) - 1:])[:4]
    r = calculer(**valider({"profil": p, "capital": c, "nombre": n, "marches": m.split(",")}))
    for l in r["lignes"]:
        print(f"{l['ticker']:9s} {l['nom'][:26]:26s} {l['secteur'][:18]:18s} {l['quantite']:6.0f} x {l['prix']:8.2f} = {l['montant']:8.0f} € {l['poids']:6.1%} (cible {l['cible']:.1%}) div {l['rdt_div']:.1%}")
    print("reste", round(r["reste"], 2), "vol", round(r["vol"], 3), "div", round(r["dividendes"]), r["passe"], r["secteurs"][:3])

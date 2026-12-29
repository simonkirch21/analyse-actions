"""
Les flux que surveille la vigie, en plus des Bourses :
  - les détroits : passages de bateaux par jour dans 28 détroits et canaux, comparés à leur moyenne, et le Brent en regard.
    Source : FMI et université d'Oxford, PortWatch. L'historique vient de la copie publique de DataHub (le serveur du FMI est
    souvent saturé), les jours les plus récents viennent du FMI quand il répond. Les chiffres ont une à deux semaines de retard.
  - les avions en vol, vus par le réseau de récepteurs OpenSky (usage non commercial), et leur compte par compagnie cotée.
"""

import io
import threading
import time

import numpy as np
import pandas as pd
import requests
import yfinance as yf

import chemins
from marche import _en_cache

AGENT = {"User-Agent": "analyse-actions/1.0"}
MIROIR = "https://datahub.io/core/shipping-chokepoints/_r/-/data/daily.csv"
FMI = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query"
FICHIER = chemins.DONNEES / "data" / "detroits.pkl"
COLONNES = ["date", "chokepoint_id", "chokepoint", "tanker_ships", "total_ships", "container_ships", "dry_bulk_ships", "general_cargo_ships", "roro_ships"]
PERIME = 3 * 86400                  # la copie locale est reprise tous les trois jours
NORMALE = ("2023-01-01", "2025-12-31")
_verrou = threading.Lock()

# numéro PortWatch : nom, longitude, latitude, ce qui y passe
DETROITS = {
    1: ("Canal de Suez", 32.44, 30.59, "Le raccourci entre l'Asie et l'Europe. La moyenne 2023-2025 est déjà abaissée par les attaques en mer Rouge."),
    2: ("Canal de Panama", -79.77, 9.12, "Le passage entre l'Atlantique et le Pacifique. La sécheresse peut le limiter."),
    3: ("Bosphore", 29.09, 41.16, "La sortie de la mer Noire : céréales et pétrole."),
    4: ("Bab el-Mandeb", 43.35, 12.79, "L'entrée de la mer Rouge, donc de la route de Suez. La moyenne 2023-2025 est déjà abaissée par les attaques."),
    5: ("Détroit de Malacca", 101.0, 2.9, "La route du pétrole et des conteneurs vers la Chine et le Japon."),
    6: ("Détroit d'Ormuz", 56.4, 26.45, "La seule sortie par la mer du golfe Persique : pétrole et gaz."),
    7: ("Cap de Bonne-Espérance", 18.5, -35.5, "Le détour quand la mer Rouge est évitée."),
    8: ("Gibraltar", -5.6, 35.95, "La porte de la Méditerranée."),
    9: ("Pas de Calais", 1.4, 51.0, "L'un des passages les plus fréquentés, vers les ports du nord de l'Europe."),
    10: ("Øresund", 12.7, 56.0, "L'entrée de la mer Baltique."),
}
NOMS = {"Suez Canal": 1, "Panama Canal": 2, "Bosporus Strait": 3, "Bab el-Mandeb Strait": 4, "Malacca Strait": 5, "Strait of Hormuz": 6,
        "Cape of Good Hope": 7, "Gibraltar Strait": 8, "Dover Strait": 9, "Oresund Strait": 10}
AUTRES = {"Taiwan Strait": "Détroit de Taïwan", "Korea Strait": "Détroit de Corée", "Tsugaru Strait": "Détroit de Tsugaru",
          "Luzon Strait": "Détroit de Luçon", "Lombok Strait": "Détroit de Lombok", "Ombai Strait": "Détroit d'Ombai",
          "Bohai Strait": "Détroit de Bohai", "Torres Strait": "Détroit de Torres", "Sunda Strait": "Détroit de la Sonde",
          "Makassar Strait": "Détroit de Macassar", "Magellan Strait": "Détroit de Magellan", "Yucatan Channel": "Canal du Yucatán",
          "Windward Passage": "Passage du Vent", "Mona Passage": "Canal de la Mona", "Balabac Strait": "Détroit de Balabac",
          "Bering Strait": "Détroit de Béring", "Mindoro Strait": "Détroit de Mindoro", "Kerch Strait": "Détroit de Kertch"}
MAJEURS = [6, 4, 1, 5, 3, 7, 2, 8, 9]


def _miroir() -> pd.DataFrame:
    r = requests.get(MIROIR, headers=AGENT, timeout=40)
    r.raise_for_status()
    d = pd.read_csv(io.BytesIO(r.content), usecols=COLONNES, parse_dates=["date"])[COLONNES]
    d.columns = ["date", "id", "nom", "petroliers", "total", "conteneurs", "vrac", "divers", "rouliers"]
    if len(d) < 50000 or d["nom"].nunique() < 25:
        raise ValueError("Copie des détroits incomplète.")
    return d


def _recents(fin: pd.Timestamp) -> pd.DataFrame | None:
    """Jours parus depuis la copie. Le FMI répond souvent « trop de demandes » : on s'en passe alors."""
    try:
        r = requests.get(FMI, headers=AGENT, timeout=8, params={"where": f"date > DATE '{fin:%Y-%m-%d}'", "outFields": "date,portid,portname,n_tanker,n_total",
                                                               "returnGeometry": "false", "resultRecordCount": 1000, "f": "json"}).json()
        l = [x["attributes"] for x in r["features"]]
        if not l:
            return None
        d = pd.DataFrame(l)
        brut = d["date"]
        d["date"] = (pd.to_datetime(brut, unit="ms") if pd.api.types.is_numeric_dtype(brut) else pd.to_datetime(brut)).dt.normalize()
        d["id"] = d["portid"].astype(str).str.extract(r"(\d+)")[0].astype(int)
        d = d.rename(columns={"portname": "nom", "n_tanker": "petroliers", "n_total": "total"})[["date", "id", "nom", "petroliers", "total"]]
        return d[d["date"] > fin]
    except Exception:                                # noqa: BLE001
        return None


def _donnees() -> pd.DataFrame:
    with _verrou:
        d = None
        if FICHIER.exists():
            try:
                d = pd.read_pickle(FICHIER)
                d = d if "vrac" in d else None              # copie d'une version précédente de l'app
            except Exception:                        # noqa: BLE001
                d = None
        if d is None or time.time() - FICHIER.stat().st_mtime > PERIME:
            try:
                neuf = _miroir()
                FICHIER.parent.mkdir(parents=True, exist_ok=True)
                neuf.to_pickle(FICHIER)
                d = neuf
            except Exception:                        # noqa: BLE001
                if d is None:
                    raise ValueError("Passages des détroits indisponibles (connexion internet ?).")
    plus = _recents(d["date"].max())
    if plus is not None and len(plus):
        complet = plus.groupby("date")["id"].nunique()          # un jour à moitié publié fausserait la moyenne
        d = pd.concat([d, plus[plus["date"].isin(complet[complet >= 25].index)]], ignore_index=True)
    return d


def _brent(debut: str) -> pd.Series:
    d = yf.download("BZ=F", start=debut, auto_adjust=True, progress=False)["Close"]
    return (d.iloc[:, 0] if isinstance(d, pd.DataFrame) else d).dropna()


def _calcul_detroits() -> dict:
    d = _donnees()
    fin = d["date"].max()
    debut = d["date"].min()
    semaines = pd.date_range(end=fin, periods=(fin - debut).days // 7, freq="7D")
    lieux = []
    for ident, g in d.groupby("id"):
        g = g.set_index("date").sort_index()
        g = g[~g.index.duplicated()]
        total, petro = g["total"], g["petroliers"]
        mobile, mobile_p = total.rolling(7).mean(), petro.rolling(7).mean()
        nom_en = g["nom"].iloc[0]
        connu = DETROITS.get(NOMS.get(nom_en))
        pos = (connu[1], connu[2]) if connu else None
        normale, normale_p = total.loc[NORMALE[0]:NORMALE[1]].mean(), petro.loc[NORMALE[0]:NORMALE[1]].mean()
        an, an_p = total.iloc[-365:].mean(), petro.iloc[-365:].mean()
        lieux.append({"id": int(ident), "nom": connu[0] if connu else AUTRES.get(nom_en, nom_en), "role": connu[3] if connu else "",
                      "majeur": MAJEURS.index(NOMS[nom_en]) if connu and NOMS[nom_en] in MAJEURS else None, "pos": pos, "nom_en": nom_en,
                      "mix": sorted(((c, float(g[c].iloc[-365:].sum() / max(1, total.iloc[-365:].sum()))) for c in ("petroliers", "conteneurs", "vrac", "divers", "rouliers")), key=lambda x: -x[1]),
                      "jour": int(total.iloc[-1]), "sept": mobile.iloc[-1], "an": an, "normale": normale,
                      "petro": mobile_p.iloc[-1], "petro_an": an_p, "petro_normale": normale_p,
                      "serie": [round(float(v), 1) for v in mobile.reindex(semaines)], "serie_p": [round(float(v), 1) for v in mobile_p.reindex(semaines)]})
    for l in lieux:
        if l["pos"] is None:
            l["pos"] = POSITIONS.get(l["nom_en"])
            brent = b = None
    try:
        b = _brent("2018-12-20")
        rend = b.pct_change().dropna()
        brent = {"serie": [None if pd.isna(v) else round(float(v), 1) for v in b.reindex(b.index.union(semaines)).ffill().reindex(semaines)],
                 "dernier": b.iloc[-1], "date": f"{b.index[-1]:%d/%m}", "un_an": b.iloc[-1] / b[b.index <= b.index[-1] - pd.DateOffset(years=1)].iloc[-1] - 1,
                 "haut": b.iloc[-252:].max(), "haut_date": f"{b.iloc[-252:].idxmax():%Y-%m-%d}",
                 "vol": rend.iloc[-30:].std() * 252 ** .5, "vol_normale": rend.loc[NORMALE[0]:NORMALE[1]].std() * 252 ** .5}
    except Exception:                                # noqa: BLE001
        pass                                         # sans le Brent, les détroits restent lisibles
    return {"fin": f"{fin:%Y-%m-%d}", "semaines": [f"{s:%Y-%m-%d}" for s in semaines], "lieux": [l for l in lieux if l["pos"]], "brent": brent, "alertes": _alertes(d, b)}


POSITIONS = {"Taiwan Strait": (119.5, 24.6), "Korea Strait": (129.4, 34.5), "Tsugaru Strait": (140.6, 41.4), "Luzon Strait": (121.0, 20.2),
             "Lombok Strait": (115.8, -8.6), "Ombai Strait": (125.0, -8.6), "Bohai Strait": (120.9, 38.4), "Torres Strait": (142.2, -10.4),
             "Sunda Strait": (105.6, -6.0), "Makassar Strait": (118.2, -1.5), "Magellan Strait": (-70.9, -53.5), "Yucatan Channel": (-85.8, 21.8),
             "Windward Passage": (-74.0, 20.0), "Mona Passage": (-67.9, 18.4), "Balabac Strait": (117.1, 7.6), "Bering Strait": (-168.9, 65.8),
             "Mindoro Strait": (120.4, 12.4), "Kerch Strait": (36.6, 45.2)}


def _alertes(d: pd.DataFrame, brent: pd.Series | None) -> list:
    """Ce qui vient de changer, et non ce qui dure. Un détroit : la semaine s'écarte des huit précédentes d'au moins 25 %, et cinq fois plus que d'habitude.
    Le Brent : une des trois dernières séances est de celles qui n'arrivent qu'une fois sur cent."""
    res, fin = [], d["date"].max()
    for ident, g in d.groupby("id"):
        nom = g["nom"].iloc[0]
        if NOMS.get(nom) not in MAJEURS and nom not in ("Taiwan Strait", "Korea Strait"):
            continue
        t = g.drop_duplicates("date").set_index("date")["total"].sort_index().asfreq("D")
        semaine, avant = t.rolling(7).mean(), t.rolling(56).mean().shift(7)
        e = np.log((semaine + 1) / (avant + 1)).dropna().iloc[::-7].iloc[::-1]
        passe = e.iloc[:-1]
        if len(passe) < 104 or avant.iloc[-1] < 10:
            continue
        mad = (passe - passe.median()).abs().median() * 1.4826
        if abs(e.iloc[-1] - passe.median()) >= 5 * mad and abs(e.iloc[-1]) >= np.log(1.25):
            v = semaine.iloc[-1] / avant.iloc[-1] - 1
            n = DETROITS[NOMS[nom]][0] if nom in NOMS else AUTRES[nom]
            res.append({"cle": f"{ident}-{fin:%Y-%m-%d}", "id": int(ident), "date": f"{fin:%Y-%m-%d}", "variation": v,
                        "texte": f"{n} : trafic en {'hausse' if v > 0 else 'baisse'} de {abs(v) * 100:.0f} % sur une semaine, face aux huit précédentes"})
    if brent is not None:
        import vigie
        z = vigie.ecarts(brent)
        for j, l in (z.iloc[-3:] if len(z) else z).iterrows():
            if l.rarete <= .01:
                res.append({"cle": f"brent-{j:%Y-%m-%d}", "id": None, "date": f"{j:%Y-%m-%d}", "variation": float(l.r),
                            "texte": f"Pétrole : le Brent {'gagne' if l.r > 0 else 'perd'} {abs(l.r) * 100:.1f} % en une séance, un mouvement rare".replace(".", ",")})
    return res


def alertes() -> list:
    return detroits()["alertes"]


def detroits() -> dict:
    return _en_cache("detroits", 3600, _calcul_detroits)


# ---------- Avions
# groupe coté : ticker, place, indicatifs radio de ses compagnies (les filiales comptent avec le groupe)
COMPAGNIES = [
    ("American Airlines", "AAL", "États-Unis", "AAL ENY JIA PDT"), ("Delta Air Lines", "DAL", "États-Unis", "DAL EDV"), ("United Airlines", "UAL", "États-Unis", "UAL"),
    ("Southwest", "LUV", "États-Unis", "SWA"), ("SkyWest", "SKYW", "États-Unis", "SKW"), ("Alaska Air", "ALK", "États-Unis", "ASA QXE HAL"), ("JetBlue", "JBLU", "États-Unis", "JBU"),
    ("Air Canada", "AC.TO", "Toronto", "ACA ROU JZA"), ("LATAM", "LTM", "États-Unis", "LAN TAM LPE"), ("Ryanair", "RYA.IR", "Dublin", "RYR RUK MAY LDA"), ("easyJet", "EZJ.L", "Londres", "EZY EJU EZS"),
    ("Lufthansa", "LHA.DE", "Francfort", "DLH CLH SWR AUA BEL EWG DLA"), ("Air France-KLM", "AF.PA", "Paris", "AFR KLM TRA TVF"), ("IAG", "IAG.L", "Londres", "BAW IBE IBS VLG EIN CFE SHT"),
    ("Wizz Air", "WIZZ.L", "Londres", "WZZ WUK WMT"), ("Norwegian", "NAS.OL", "Oslo", "NOZ NSZ"), ("Turkish Airlines", "THYAO.IS", "Istanbul", "THY TKJ"),
    ("Singapore Airlines", "C6L.SI", "Singapour", "SIA TGW"), ("ANA", "9202.T", "Tokyo", "ANA AKX"), ("Japan Airlines", "9201.T", "Tokyo", "JAL JTA"),
    ("IndiGo", "INDIGO.NS", "Inde", "IGO"), ("Qantas", "QAN.AX", "Sydney", "QFA JST QLK"), ("FedEx", "FDX", "États-Unis", "FDX"), ("UPS", "UPS", "États-Unis", "UPS")]
_GROUPE = {c: i for i, x in enumerate(COMPAGNIES) for c in x[3].split()}
PAYS = dict(p.split(":") for p in (
    "United States:États-Unis|Canada:Canada|United Kingdom:Royaume-Uni|Ireland:Irlande|Malta:Malte|Turkey:Turquie|"
    "Spain:Espagne|India:Inde|Germany:Allemagne|United Arab Emirates:Émirats arabes unis|Brazil:Brésil|France:France|"
    "China:Chine|Mexico:Mexique|Austria:Autriche|Kingdom of the Netherlands:Pays-Bas|Poland:Pologne|Qatar:Qatar|"
    "Sweden:Suède|Switzerland:Suisse|Hungary:Hongrie|Greece:Grèce|Japan:Japon|Portugal:Portugal|"
    "Chile:Chili|Australia:Australie|Norway:Norvège|Republic of Korea:Corée du Sud|Singapore:Singapour|Saudi Arabia:Arabie saoudite|"
    "Egypt:Égypte|Morocco:Maroc|Malaysia:Malaisie|Israel:Israël|Belgium:Belgique|Finland:Finlande|"
    "Taiwan:Taïwan|Thailand:Thaïlande|Panama:Panama|New Zealand:Nouvelle-Zélande|Denmark:Danemark|Italy:Italie|"
    "South Africa:Afrique du Sud|Argentina:Argentine|Latvia:Lettonie|Luxembourg:Luxembourg|Philippines:Philippines|Romania:Roumanie|"
    "Russian Federation:Russie|Bulgaria:Bulgarie|Serbia:Serbie|Kuwait:Koweït|Colombia:Colombie|Jordan:Jordanie|"
    "Czech Republic:Tchéquie|Viet Nam:Viêt Nam|Bahrain:Bahreïn|Oman:Oman|Iceland:Islande|Indonesia:Indonésie|"
    "Peru:Pérou|Ethiopia:Éthiopie|Lithuania:Lituanie|Croatia:Croatie|Algeria:Algérie|Tunisia:Tunisie").split("|"))
OPENSKY = "https://opensky-network.org/api/states/all"
_avions = {"d": None, "le": 0.0, "pause": 0.0}


def avions() -> dict:
    """Tous les avions en vol. Sans compte, OpenSky accorde une centaine de relevés par jour : un toutes les trois minutes au plus."""
    with _verrou_avions:
        if _avions["d"] and time.time() - _avions["le"] < 175:
            return _avions["d"]
        if time.time() < _avions["pause"]:
            return _repli("Le quota gratuit d'OpenSky est atteint, réessaie plus tard.")
        try:
            r = requests.get(OPENSKY, headers=AGENT, timeout=20)
        except requests.RequestException:
            return _repli("Avions indisponibles (connexion internet ?).")
        if r.status_code == 429:
            _avions["pause"] = time.time() + min(7200, int(r.headers.get("X-Rate-Limit-Retry-After-Seconds") or 1800))
            return _repli("Le quota gratuit d'OpenSky est atteint, réessaie plus tard.")
        if not r.ok:
            return _repli("OpenSky ne répond pas pour le moment.")
        j = r.json()
        # longitude, latitude, altitude (m), vitesse (m/s), cap (degrés), indicatif, pays, compagnie, montée (m/s)
        vols, comptes = [], [0] * len(COMPAGNIES)
        for s in j.get("states") or []:
            if s[8] or s[5] is None or s[6] is None or j["time"] - (s[3] or 0) > 120:      # au sol, sans position ou perdu de vue
                continue
            indicatif = (s[1] or "").strip()
            g = _GROUPE.get(indicatif[:3], -1) if indicatif[3:4].isdigit() else -1
            if g >= 0:
                comptes[g] += 1
            vols.append([round(s[5], 3), round(s[6], 3), round(s[7] or s[13] or 0), round(s[9] or 0), round(s[10] or 0), indicatif, PAYS.get(s[2], ""), g, round(s[11] or 0, 1)])
        _avions.update(le=time.time(), d={"heure": j["time"], "vols": vols, "ancien": False,
                                          "compagnies": [{"nom": x[0], "ticker": x[1], "place": x[2], "n": n} for x, n in zip(COMPAGNIES, comptes)]})
        return _avions["d"]


_verrou_avions = threading.Lock()


def _repli(message: str) -> dict:
    if _avions["d"] and time.time() - _avions["le"] < 1800:      # un relevé de moins d'une demi-heure vaut mieux que rien, à condition de le dire
        return {**_avions["d"], "ancien": True}
    raise ValueError(message)

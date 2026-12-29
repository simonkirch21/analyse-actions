"""
Les grandes places financières, pour le globe de l'accueil : variation de l'indice, horaires d'ouverture et liens entre
places. Deux places sont reliées quand leurs indices montent et baissent ensemble (corrélation des rendements
hebdomadaires sur deux ans : à la semaine, le décalage horaire entre l'Asie, l'Europe et l'Amérique ne compte plus).
"""

import datetime as dt
import threading
import time
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import yfinance as yf

import chemins

LIEN = 0.55                 # corrélation à partir de laquelle deux places sont reliées
CINQ, GOLFE = (0, 1, 2, 3, 4), (6, 0, 1, 2, 3)      # jours de bourse (lundi = 0)

# code Yahoo, indice, ville, pays, longitude, latitude, fuseau, séances, jours
PLACES = [
    ("^GSPC", "S&P 500", "New York", "États-Unis", -74.0, 40.7, "America/New_York", [("09:30", "16:00")], CINQ),
    ("^GSPTSE", "S&P/TSX", "Toronto", "Canada", -79.4, 43.7, "America/Toronto", [("09:30", "16:00")], CINQ),
    ("^MXX", "IPC", "Mexico", "Mexique", -99.1, 19.4, "America/Mexico_City", [("08:30", "15:00")], CINQ),
    ("^BVSP", "Ibovespa", "São Paulo", "Brésil", -46.6, -23.5, "America/Sao_Paulo", [("10:00", "17:00")], CINQ),
    ("^FCHI", "CAC 40", "Paris", "France", 2.35, 48.86, "Europe/Paris", [("09:00", "17:30")], CINQ),
    ("^FTSE", "FTSE 100", "Londres", "Royaume-Uni", -0.1, 51.5, "Europe/London", [("08:00", "16:30")], CINQ),
    ("^GDAXI", "DAX", "Francfort", "Allemagne", 8.7, 50.1, "Europe/Berlin", [("09:00", "17:30")], CINQ),
    ("^SSMI", "SMI", "Zurich", "Suisse", 8.5, 47.4, "Europe/Zurich", [("09:00", "17:30")], CINQ),
    ("^AEX", "AEX", "Amsterdam", "Pays-Bas", 4.9, 52.4, "Europe/Amsterdam", [("09:00", "17:30")], CINQ),
    ("FTSEMIB.MI", "FTSE MIB", "Milan", "Italie", 9.2, 45.5, "Europe/Rome", [("09:00", "17:30")], CINQ),
    ("^IBEX", "IBEX 35", "Madrid", "Espagne", -3.7, 40.4, "Europe/Madrid", [("09:00", "17:30")], CINQ),
    ("^OMX", "OMX 30", "Stockholm", "Suède", 18.1, 59.3, "Europe/Stockholm", [("09:00", "17:30")], CINQ),
    ("XU100.IS", "BIST 100", "Istanbul", "Turquie", 29.0, 41.0, "Europe/Istanbul", [("10:00", "18:00")], CINQ),
    ("^TASI.SR", "TASI", "Riyad", "Arabie saoudite", 46.7, 24.7, "Asia/Riyadh", [("10:00", "15:00")], GOLFE),
    ("^BSESN", "Sensex", "Bombay", "Inde", 72.9, 19.1, "Asia/Kolkata", [("09:15", "15:30")], CINQ),
    ("^STI", "Straits Times", "Singapour", "Singapour", 103.8, 1.35, "Asia/Singapore", [("09:00", "12:00"), ("13:00", "17:00")], CINQ),
    ("^HSI", "Hang Seng", "Hong Kong", "Chine", 114.2, 22.3, "Asia/Hong_Kong", [("09:30", "12:00"), ("13:00", "16:00")], CINQ),
    ("000001.SS", "SSE Composite", "Shanghai", "Chine", 121.5, 31.2, "Asia/Shanghai", [("09:30", "11:30"), ("13:00", "15:00")], CINQ),
    ("^TWII", "TAIEX", "Taipei", "Taïwan", 121.6, 25.0, "Asia/Taipei", [("09:00", "13:30")], CINQ),
    ("^KS11", "KOSPI", "Séoul", "Corée du Sud", 127.0, 37.6, "Asia/Seoul", [("09:00", "15:30")], CINQ),
    ("^N225", "Nikkei 225", "Tokyo", "Japon", 139.7, 35.7, "Asia/Tokyo", [("09:00", "11:30"), ("12:30", "15:30")], CINQ),
    ("^AXJO", "S&P/ASX 200", "Sydney", "Australie", 151.2, -33.9, "Australia/Sydney", [("10:00", "16:00")], CINQ),
]

HOULE = ["^N225", "^HSI", "^GDAXI", "^FCHI", "^FTSE", "^GSPC"]       # places dessinées dans le bulletin, d'est en ouest

_cache, _verrou = {}, threading.Lock()


def etat(fuseau: str, seances: list, jours: tuple, maintenant: dt.datetime = None) -> dict:
    """Ouvert ou fermé d'après les horaires habituels, et minutes avant le prochain changement (jours fériés non pris en compte)."""
    ici = (maintenant or dt.datetime.now(dt.timezone.utc)).astimezone(ZoneInfo(fuseau))
    heure = lambda j, h: dt.datetime.combine(j, dt.time.fromisoformat(h), ZoneInfo(fuseau))
    for k in range(8):
        jour = ici.date() + dt.timedelta(days=k)
        if jour.weekday() not in jours:
            continue
        for debut, fin in seances:
            a, b = heure(jour, debut), heure(jour, fin)
            if a <= ici < b:
                return {"ouvert": True, "minutes": int((b - ici).total_seconds() // 60), "heure": ici.strftime("%H:%M")}
            if ici < a:
                return {"ouvert": False, "minutes": int((a - ici).total_seconds() // 60), "heure": ici.strftime("%H:%M")}
    return {"ouvert": False, "minutes": None, "heure": ici.strftime("%H:%M")}


def _cours() -> pd.DataFrame:
    with _verrou:
        v = _cache.get("cours")
        if v and time.time() - v[0] < 300:
            return v[1]
    codes, garde = [p[0] for p in PLACES], chemins.DONNEES / "data" / "places.pkl"
    try:
        d = yf.download(codes, period="2y", auto_adjust=True, progress=False)["Close"]
    except Exception:
        d = pd.DataFrame()
    pleines = [c for c in codes if c in d and d[c].count() > 60]      # Yahoo Finance rend parfois un tableau vide, ou à trous
    if len(pleines) < len(codes):      # on complète avec le dernier relevé gardé sur le disque
        try:
            v = pd.read_pickle(garde)
        except Exception:
            v = pd.DataFrame()
        manque = [c for c in codes if c not in pleines and c in v]
        d = pd.concat([d[pleines], v[manque]], axis=1).sort_index() if pleines else v
    if d.empty or not any(c in d for c in HOULE):
        raise ValueError("Cours des places indisponibles.")
    if pleines:
        try:
            garde.parent.mkdir(exist_ok=True)
            d.to_pickle(garde)
        except OSError:
            pass
    with _verrou:
        _cache["cours"] = (time.time() - (0 if len(pleines) > len(codes) // 2 else 240), d)      # relevé ancien : nouvel essai dans une minute
    return d


def liens(d: pd.DataFrame) -> list:
    h = d.resample("W-FRI").last().pct_change(fill_method=None)
    c = h.corr(min_periods=60)
    codes = [p[0] for p in PLACES if p[0] in c]
    res = []
    for i, a in enumerate(codes):
        for b in codes[i + 1:]:
            if np.isfinite(c.loc[a, b]) and c.loc[a, b] >= LIEN:
                res.append({"a": a, "b": b, "c": round(float(c.loc[a, b]), 2)})
    return sorted(res, key=lambda x: x["c"])


def houle(d: pd.DataFrame) -> dict:
    """Volatilité sur 20 séances, ramenée à un an, pour chaque place : une valeur par semaine."""
    v = {}
    for p in PLACES:
        s = d[p[0]].dropna() if p[0] in d else pd.Series(dtype=float)
        if len(s) > 60:
            v[p[0]] = (s.pct_change().rolling(20).std() * np.sqrt(252)).dropna()
    return v


def tableau() -> dict:
    d = _cours()
    h = houle(d)
    places = []
    for code, indice, ville, pays, lon, lat, fuseau, seances, jours in PLACES:
        s = d[code].dropna() if code in d else pd.Series(dtype=float)
        if len(s) < 2:
            continue
        places.append({"code": code, "indice": indice, "ville": ville, "pays": pays, "lon": lon, "lat": lat,
                       "dernier": float(s.iloc[-1]), "var": float(s.iloc[-1] / s.iloc[-2] - 1), "date": s.index[-1].strftime("%d/%m"),
                       "vol": round(float(h[code].iloc[-1]), 4) if code in h else None,
                       "horaires": " et ".join(f"{a} à {b}" for a, b in seances), **etat(fuseau, seances, jours)})
    connus = {p["code"] for p in places}
    semaines = pd.DataFrame({c: h[c] for c in HOULE if c in h}).ffill().resample("W-FRI").last().dropna()
    return {"places": places, "liens": [l for l in liens(d) if l["a"] in connus and l["b"] in connus], "seuil": LIEN,
            "houle": {"dates": [x.strftime("%Y-%m-%d") for x in semaines.index], "series": {c: [round(float(x), 4) for x in semaines[c]] for c in semaines}}}


if __name__ == "__main__":
    t = tableau()
    for p in t["places"]:
        print(p["ville"], p["indice"], round(p["var"] * 100, 2), "ouvert" if p["ouvert"] else "fermé", p["minutes"], p["date"])
    print(len(t["liens"]), "liens", t["liens"][-3:])

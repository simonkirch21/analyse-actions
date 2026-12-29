"""Logos des entreprises, fonds et cryptomonnaies.

Le logo est demandé une seule fois à un service public (Parqet, puis Financial Modeling Prep) avec le code de l'actif, et rien d'autre ;
il est ensuite gardé sur l'ordinateur. Les logos restent la propriété des entreprises : ils ne sont ni dans le dépôt, ni redistribués.
"""
import re
import threading
import time
from urllib.parse import quote

import requests

import chemins

DOSSIER = chemins.DONNEES / "logos"
SOURCES = ("https://assets.parqet.com/logos/symbol/{}?format=png", "https://financialmodelingprep.com/image-stock/{}.png")
ABSENT = 14 * 86400            # un logo introuvable n'est redemandé que deux semaines plus tard
_verrous, _garde, _places = {}, threading.Lock(), threading.Semaphore(6)


def _telecharger(ticker: str):
    """Image PNG, ou None si aucun service ne connaît cet actif. OSError si le réseau manque."""
    panne = None
    for source in SOURCES:
        try:
            r = requests.get(source.format(quote(ticker, safe="")), headers={"User-Agent": "analyse-actions/1.0"}, timeout=8)
            if r.status_code == 200 and r.content[:8] == b"\x89PNG\r\n\x1a\n" and len(r.content) < 400_000:
                return r.content
            if r.status_code not in (200, 400, 403, 404):
                panne = f"réponse {r.status_code}"
        except requests.RequestException as e:
            panne = e
    if panne:
        raise OSError(str(panne))
    return None


def logo(ticker: str):
    ticker = ticker.upper()
    if ticker.startswith("^") or "=" in ticker or ticker.startswith("."):      # indices, devises, matières premières : pas de logo
        return None
    f = DOSSIER / (re.sub(r"[^A-Z0-9.\-]", "_", ticker) + ".png")
    with _garde:
        v = _verrous.setdefault(ticker, threading.Lock())
    with v:
        if f.exists() and (f.stat().st_size or time.time() - f.stat().st_mtime < ABSENT):
            return f.read_bytes() or None
        with _places:
            try:
                d = _telecharger(ticker)
            except OSError:
                return None
        DOSSIER.mkdir(parents=True, exist_ok=True)
        f.write_bytes(d or b"")
        return d

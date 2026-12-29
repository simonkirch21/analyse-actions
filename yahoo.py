"""
Quand Yahoo Finance limite les demandes, yfinance garde le message de refus à la place de son code d'accès : tout échoue
ensuite jusqu'au redémarrage. Ici, on oublie ce faux code et on laisse Yahoo tranquille une minute avant de redemander.
Il suffit d'importer ce module.
"""

import threading
import time

from yfinance.data import YfData
from yfinance.exceptions import YFRateLimitError

PAUSE = 60
_etat = {"refus": 0.0}
_verrou = threading.Lock()
_origine = YfData._get_cookie_and_crumb


def _valide(code) -> bool:
    return bool(code) and " " not in code and "<" not in code and "{" not in code and len(code) < 40


def bloque() -> bool:
    return time.time() - _etat["refus"] < PAUSE


def _acces(self, *args, **kwargs):
    if getattr(self, "_crumb", None) is not None and not _valide(self._crumb):
        self._crumb = None
    if self._crumb is None and bloque():
        raise YFRateLimitError()
    try:
        code, strategie = _origine(self, *args, **kwargs)
    except YFRateLimitError:
        code, strategie = None, None
    if not _valide(code):
        with _verrou:
            _etat["refus"] = time.time()
        self._crumb = None
        raise YFRateLimitError()
    return code, strategie


if YfData._get_cookie_and_crumb is not _acces:
    YfData._get_cookie_and_crumb = _acces

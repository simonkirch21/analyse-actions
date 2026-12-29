"""
PUSH — Les notifications de Vigie, avec son nom et son logo
===========================================================

L'iPhone n'accepte les notifications d'une page web que si elle vient d'une adresse https et qu'elle est posée sur
l'écran d'accueil. Une petite page publique (docs/notifications) sert à donner cette autorisation, une seule fois.
Elle fabrique un « code de liaison » : l'adresse d'envoi que l'iPhone a reçue d'Apple, et ses clés de chiffrement.

Ensuite, le Mac écrit directement au service de notifications d'Apple. Chaque message est chiffré pour le téléphone
(norme RFC 8291) et signé avec une clé propre à ce Mac (RFC 8292) : ni la page ni Apple ne peuvent le lire.
"""

import base64
import json
import os
import re
import threading
import time
from urllib.parse import urlsplit

import requests

import chemins

FICHIER = chemins.UTILISATEUR / "push.json"
PAGE = "https://simonkirch21.github.io/analyse-actions/notifications/"
CONTACT = "https://simonkirch21.github.io/analyse-actions/"          # la norme demande une adresse : celle du site, déjà publique
SERVICES = ("web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com")      # seuls destinataires permis
_verrou = threading.RLock()


class Injoignable(requests.RequestException):
    """Aucun téléphone n'a pu être servi."""


def _b64(o: bytes) -> str:
    return base64.urlsafe_b64encode(o).rstrip(b"=").decode()


def _octets(t: str) -> bytes:
    return base64.urlsafe_b64decode(t + "=" * (-len(t) % 4))


def _lire() -> dict:
    try:
        d = json.loads(FICHIER.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _ecrire(d: dict) -> None:
    chemins.UTILISATEUR.mkdir(parents=True, exist_ok=True)
    prov = FICHIER.with_suffix(f".{os.getpid()}.tmp")
    prov.touch(mode=0o600)
    prov.write_text(json.dumps(d), encoding="utf-8")
    os.replace(prov, FICHIER)


# ---------------------------------------------------------------------------
# Clés et chiffrement
# ---------------------------------------------------------------------------
def _privee(brut: str):
    from cryptography.hazmat.primitives.asymmetric import ec
    return ec.derive_private_key(int.from_bytes(_octets(brut), "big"), ec.SECP256R1())


def _point(privee) -> bytes:
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    return privee.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def _cle():
    """Clé de signature de ce Mac, créée à la première demande."""
    from cryptography.hazmat.primitives.asymmetric import ec
    with _verrou:
        d = _lire()
        if not d.get("cle"):
            n = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
            d["cle"] = _b64(n.to_bytes(32, "big"))
            _ecrire(d)
        return _privee(d["cle"])


def chiffrer(texte: bytes, p256dh: str, auth: str, sel: bytes = None, ephemere=None) -> bytes:
    """Chiffre un message pour un téléphone (RFC 8291, aes128gcm). « sel » et « ephemere » ne servent qu'aux essais."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    hkdf = lambda sel_, info, n, cle: HKDF(algorithm=hashes.SHA256(), length=n, salt=sel_, info=info).derive(cle)
    sel, ephemere = sel or os.urandom(16), ephemere or ec.generate_private_key(ec.SECP256R1())
    telephone, ici = _octets(p256dh), _point(ephemere)
    partage = ephemere.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), telephone))
    ikm = hkdf(_octets(auth), b"WebPush: info\0" + telephone + ici, 32, partage)
    cle, nonce = hkdf(sel, b"Content-Encoding: aes128gcm\0", 16, ikm), hkdf(sel, b"Content-Encoding: nonce\0", 12, ikm)
    return sel + (4096).to_bytes(4, "big") + bytes([len(ici)]) + ici + AESGCM(cle).encrypt(nonce, texte + b"\x02", None)


def _signature(adresse: str, privee) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    u = urlsplit(adresse)
    corps = ".".join(_b64(json.dumps(x, separators=(",", ":")).encode()) for x in ({"typ": "JWT", "alg": "ES256"}, {"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": CONTACT}))
    r, s = decode_dss_signature(privee.sign(corps.encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={corps}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={_b64(_point(privee))}"


# ---------------------------------------------------------------------------
# Téléphones reliés
# ---------------------------------------------------------------------------
def abonnes() -> list:
    return _lire().get("appareils", [])


def seul() -> bool:
    d = _lire()
    return bool(d.get("seul") and d.get("appareils"))


def etat() -> dict:
    try:
        publique = _b64(_point(_cle()))
    except ImportError:
        return {"possible": False}
    import mobile
    d, lien = _lire(), PAGE + "?c=" + publique
    return {"possible": True, "relies": len(d.get("appareils", [])), "seul": seul(), "perdu": bool(d.get("perdu")), "cle": publique, "page": lien, "qr": mobile._qr(lien)}


def _decoder(code: str) -> dict:
    """Vérifie un code de liaison. On n'écrit qu'aux services de notifications connus."""
    from cryptography.hazmat.primitives.asymmetric import ec
    try:
        d = json.loads(_octets(re.sub(r"\s", "", str(code))[:4000]))
        u = urlsplit(d["e"])
        hote = u.hostname or ""
        bon = u.scheme == "https" and u.port in (None, 443) and not u.username and any(hote == s or hote.endswith("." + s) for s in SERVICES)
        if not bon or len(_octets(d["a"])) != 16:
            raise ValueError
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _octets(d["p"]))
        return {k: str(d[k]) for k in "epa"}
    except (ValueError, KeyError, TypeError):
        raise ValueError("Ce code n'est pas complet. Touche « Copier le code » dans Vigie alertes, puis colle-le ici.") from None


def relier(code: str) -> dict:
    a = _decoder(code)
    try:
        statut = _poster(a, "Vigie", "C'est relié : les alertes arriveront ici, avec le logo de Vigie.", False, "", _cle())
    except requests.RequestException:
        raise ValueError("Le service de notifications ne répond pas. Vérifie la connexion de ton Mac et réessaie.") from None
    if statut >= 300:
        raise ValueError("Ce code n'est plus valable. Rouvre Vigie alertes sur l'iPhone, copie le nouveau code et recommence.")
    with _verrou:
        d = _lire()
        d["appareils"] = ([x for x in d.get("appareils", []) if x["e"] != a["e"]] + [a])[-5:]
        d.pop("perdu", None)
        _ecrire(d)
    return etat()


def regler(d: dict) -> dict:
    if d.get("code"):
        return relier(d["code"])
    with _verrou:
        r = _lire()
        if "seul" in d:
            r["seul"] = bool(d["seul"])
        if d.get("oublier"):
            r.update(appareils=[], seul=False)
            r.pop("perdu", None)
        _ecrire(r)
    return etat()


# ---------------------------------------------------------------------------
# Envoi
# ---------------------------------------------------------------------------
def _poster(a: dict, titre: str, texte: str, silencieux: bool, lien: str, privee) -> int:
    corps = texte.encode()[:2500].decode(errors="ignore")             # un message chiffré ne doit pas dépasser 4 Ko
    message = json.dumps({"titre": titre[:120], "texte": corps, "lien": lien[:600] if lien.startswith("https://") else "", "silencieux": silencieux}, ensure_ascii=False).encode()
    r = requests.post(a["e"], data=chiffrer(message, a["p"], a["a"]), timeout=15, allow_redirects=False,
                      headers={"Authorization": _signature(a["e"], privee), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
                               "TTL": "86400", "Urgency": "low" if silencieux else "high", "User-Agent": "analyse-actions/1.0"})
    return r.status_code


def envoyer(titre: str, texte: str, silencieux: bool = False, lien: str = "") -> None:
    """Envoie à tous les téléphones reliés. Lève Injoignable si aucun n'a pu être servi."""
    servis, perdus = 0, []
    try:
        privee = _cle()
    except ImportError:
        raise Injoignable("composant de chiffrement absent") from None
    for a in abonnes():
        try:
            statut = _poster(a, titre, texte, silencieux, lien, privee)
        except (requests.RequestException, ValueError):
            continue
        if statut in (404, 410):                     # l'iPhone a retiré l'autorisation, ou l'icône a été supprimée
            perdus.append(a["e"])
        elif statut < 300:
            servis += 1
    if perdus:
        with _verrou:
            d = _lire()
            d["appareils"] = [x for x in d.get("appareils", []) if x["e"] not in perdus]
            d["perdu"] = not d["appareils"]
            _ecrire(d)
    if not servis:
        raise Injoignable("aucun téléphone servi")

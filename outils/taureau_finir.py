"""
Le taureau de Vigie, étape 3 : les fichiers lus par l'app (interface/taureau.bin et ses trois images).
Lancement : .venv/bin/python outils/taureau_finir.py <dossier de travail>
"""
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

from taureau import OS

ICI, OU = Path(__file__).resolve().parent.parent / "interface", Path(sys.argv[1])
MIROIR = np.array([OS.index({"ag": "ad", "pg": "pd", "ad": "ag", "pd": "pg", "og": "od", "od": "og"}.get(o[:2], o[:2]) + o[2:]) for o in OS])


def ecrire(nom, P, U, T, W):
    """moitié gauche + son reflet. U : place dans l'image ; +2 en u pour le reflet, dont les détails sont retournés"""
    u, i = np.unique(T, return_inverse=True); n = len(P); i = i.reshape(-1, 3)
    P2 = P[u] * [1, 1, -1]; U2 = U[u] + [2, 0]; W2 = np.zeros_like(W[u]); W2[:, MIROIR] = W[u]
    P, U, W, T = np.vstack([P, P2]), np.vstack([U, U2]), np.vstack([W, W2]), np.vstack([T, (i + n)[:, ::-1]])
    I = np.argsort(-W, 1)[:, :4]; p = np.take_along_axis(W, I, 1); p[p < .04] = 0; p = np.round(p / p.sum(1, keepdims=True) * 255); p[:, 0] += 255 - p.sum(1)
    N = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); [np.add.at(N, T[:, k], f) for k in range(3)]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    assert len(P) < 65536 and np.abs(P).max() * 10000 < 32767, (len(P), np.abs(P).max())
    with open(ICI / nom, "wb") as s:
        s.write(struct.pack("<II", len(P), T.size)); s.write(np.round(P * 10000).astype("<i2").tobytes()); s.write(T.astype("<u2").tobytes())
        s.write(np.round(N * 127).astype("i1").tobytes()); s.write(I.astype("u1").tobytes()); s.write(p.astype("u1").tobytes())
        s.write(b"\0" * (s.tell() % 2)); s.write(np.round(U * 20000).astype("<u2").tobytes())
    print(nom, len(P), "points", len(T), "triangles", (ICI / nom).stat().st_size // 1024, "Ko")


def leger(Pw, W):
    d = np.load(OU / "leger.npz"); P, b, uv = d["P"], d["boucles"], d["uv"]
    cle, prem, inv = np.unique(np.c_[b, np.round(uv * 20000)].astype(np.int64), axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
    T = []
    for de, n in zip(d["debut"], d["nombre"]):
        for k in range(1, n - 1):
            T.append(inv[[de, de + k, de + k + 1]])
    P, U = P[b[prem]], uv[prem]; T = np.array(T)
    dist, k = cKDTree(Pw).query(P, 3); q = 1 / (dist + 1e-5); w = (W[k] * q[..., None]).sum(1) / q.sum(1, keepdims=True)
    return P, U, T, w


def images(nom, lots, taille):
    """rassemble les lots et étale les couleurs hors des pièces, pour éviter les liserés"""
    M = {}
    for quoi in ("NORMAL", "COULEUR", "RUGOSITE", "AO"):
        v = np.zeros((taille, taille, 4), np.float32)
        for l in lots:
            a = np.load(OU / f"cuit-{l}-{quoi}.npy").astype(np.float32); v = np.where(a[..., 3:] > .5, a, v)
        M[quoi] = v
    plein = M["NORMAL"][..., 3] > .5; plein &= np.abs(M["NORMAL"][..., :3] * 2 - 1).sum(2) > .5
    i = distance_transform_edt(~plein, return_distances=False, return_indices=True); print(nom, f"{plein.mean():.0%} de l'image utilisée")
    v = {k: a[tuple(i)][..., :3] for k, a in M.items()}
    n = v["NORMAL"] * 2 - 1; n = np.stack([n[..., 0], n[..., 2], -n[..., 1]], -1); n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    c = np.clip(v["COULEUR"], 0, 1); c = np.where(c < .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055); r = np.stack([v["RUGOSITE"][..., 0], v["AO"][..., 0], 0 * c[..., 0]], -1)
    for suf, a, q, t_ in (("sens", n * .5 + .5, 80, taille), ("couleur", c, 86, taille), ("matiere", r, 84, taille // 2)):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)[::-1])
        if t_ != taille:
            im = im.resize((t_, t_), Image.LANCZOS)
        im.save(ICI / f"{nom}-{suf}.jpg", quality=q, subsampling=0 if suf != "couleur" else 2, optimize=True, progressive=True); print("  ", f"{nom}-{suf}.jpg", (ICI / f"{nom}-{suf}.jpg").stat().st_size // 1024, "Ko")


if __name__ == "__main__":
    d = np.load(OU / "moyen.npz"); P, U, T, W = leger(d["P"], d["W"]); ecrire("taureau.bin", P, U, T, W); images("taureau", ("peau", "pieces"), 2048)

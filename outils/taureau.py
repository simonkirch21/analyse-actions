"""
Sculpte le taureau de la page « Portefeuille optimal » et l'enregistre dans interface/taureau.bin.
La forme est une somme de volumes simples (muscles, os, cornes) fondus entre eux, puis maillée ; chaque point suit un
ou plusieurs os pour que l'animal puisse courir. À relancer seulement si l'on modifie la sculpture :
    .venv/bin/python outils/taureau.py
x vers l'avant, y vers le haut, z vers la gauche de l'animal ; environ 1,5 de haut.
"""
import struct
import sys
from pathlib import Path

import numpy as np

PAS = 0.019
OS = ["tronc", "bassin", "cou", "tete", "ag1", "ag2", "ag3", "ag4", "ad1", "ad2", "ad3", "ad4", "pg1", "pg2", "pg3", "pg4", "pd1", "pd2", "pd3", "pd4", "q1", "q2", "q3"]


def ell(c, r, rot=0.0):
    c, r = np.array(c, np.float32), np.array(r, np.float32)
    co, si = np.float32(np.cos(rot)), np.float32(np.sin(rot))
    def f(x, y, z):
        u, v, w = x - c[0], y - c[1], z - c[2]
        u, v = u * co + v * si, -u * si + v * co
        k0 = np.sqrt((u / r[0]) ** 2 + (v / r[1]) ** 2 + (w / r[2]) ** 2)
        k1 = np.sqrt((u / r[0] ** 2) ** 2 + (v / r[1] ** 2) ** 2 + (w / r[2] ** 2) ** 2)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    return f, c, float(max(r))


def cone(a, b, r1, r2, plat=1.0):
    a, b = np.array(a, np.float32), np.array(b, np.float32)
    d = b - a
    def f(x, y, z):
        h = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d @ d), 0, 1)
        return np.sqrt((x - a[0] - d[0] * h) ** 2 + (y - a[1] - d[1] * h) ** 2 + ((z - a[2] - d[2] * h) / plat) ** 2) - (r1 + (r2 - r1) * h)
    return f, (a + b) / 2, float(np.linalg.norm(d) / 2 + max(r1, r2))


def volumes():
    """(os, forme, fondu) : le fondu dit sur quelle distance le volume se raccorde aux précédents."""
    V = []
    a = lambda os, forme, k: V.append((os, forme, k))
    a("tronc", ell((-.10, 1.03, 0), (.80, .385, .335)), .05)
    a("tronc", ell((-.06, .875, 0), (.56, .255, .26), .10), .12)
    a("tronc", ell((.46, 1.03, 0), (.42, .46, .335)), .12)
    a("tronc", ell((.42, 1.40, 0), (.40, .19, .16), -.08), .14)
    a("tronc", cone((.10, 1.41, 0), (-.72, 1.37, 0), .075, .085), .10)
    a("tronc", ell((.74, .78, 0), (.21, .25, .145)), .10)
    a("bassin", ell((-.80, 1.12, 0), (.34, .32, .29)), .12)
    a("bassin", cone((-.95, 1.33, 0), (-1.09, 1.24, 0), .10, .06), .08)
    a("cou", cone((.55, 1.22, 0), (1.03, 1.14, 0), .36, .225, .82), .10)
    a("cou", ell((.80, 1.36, 0), (.32, .13, .15), -.16), .10)
    a("cou", cone((.78, .82, 0), (1.10, .90, 0), .115, .055, .55), .10)
    # tête : crâne large, front bombé, chanfrein droit, mufle carré
    a("tete", ell((1.20, 1.10, 0), (.165, .175, .150)), .09)
    a("tete", cone((1.24, 1.08, 0), (1.53, .84, 0), .128, .086), .05)
    a("tete", ell((1.565, .805, 0), (.085, .092, .112), -.6), .04)
    a("tete", cone((1.19, .96, 0), (1.49, .74, 0), .078, .052, 1.15), .05)
    a("tete", ell((1.17, 1.245, 0), (.10, .065, .135)), .05)
    for s in (1, -1):
        a("bassin", ell((-.62, 1.30, .165 * s), (.13, .07, .07), -.25), .17)
        a("tete", ell((1.285, 1.125, .108 * s), (.062, .036, .040), -.6), .03)
        a("tete", ell((1.318, 1.068, .118 * s), (.022, .020, .020)), .006)
        a("tete", ell((1.22, .99, .098 * s), (.095, .075, .045), -.5), .05)
        P = [(1.17, 1.215, .105), (1.165, 1.245, .235), (1.215, 1.315, .345), (1.325, 1.405, .375), (1.445, 1.465, .335)]
        R = [.062, .056, .044, .030, .013]
        for i in range(4):
            p, q = [(x, y, z * s) for x, y, z in P[i:i + 2]]
            a("tete", cone(p, q, R[i], R[i + 1]), .012 if i == 0 else .02)
        a("tete", cone((1.10, 1.135, .13 * s), (1.045, 1.12, .235 * s), .030, .046), .02)
        a("tete", cone((1.045, 1.12, .235 * s), (1.00, 1.085, .345 * s), .046, .014), .02)
        # avant
        n = "ag" if s > 0 else "ad"
        z = .20 * s
        a(n + "1", ell((.50, 1.09, .205 * s), (.21, .36, .135), .16), .045)
        a(n + "1", ell((.40, .86, .215 * s), (.19, .155, .115), .5), .04)
        a(n + "2", cone((.47, .82, z), (.535, .50, z), .125, .066), .05)
        a(n + "2", ell((.545, .465, z), (.066, .078, .064)), .03)
        a(n + "3", cone((.55, .43, z), (.54, .20, z), .050, .043), .03)
        a(n + "3", ell((.535, .175, z), (.060, .055, .058)), .025)
        a(n + "4", cone((.545, .16, z), (.585, .09, z), .046, .052), .02)
        a(n + "4", cone((.590, .055, z), (.625, .030, z), .078, .064, .95), .010)
        # arrière
        n = "pg" if s > 0 else "pd"
        a(n + "1", ell((-.80, .98, .185 * s), (.255, .37, .150), -.22), .045)
        a(n + "1", ell((-.58, .86, .200 * s), (.155, .20, .105), .3), .05)
        a(n + "2", cone((-.68, .76, z), (-.905, .50, z), .140, .064), .06)
        a(n + "2", cone((-.90, .74, z), (-.985, .50, z), .055, .034), .04)
        a(n + "3", ell((-.945, .465, z), (.070, .080, .056), .2), .03)
        a(n + "3", cone((-.945, .43, z), (-.905, .20, z), .052, .044), .03)
        a(n + "3", ell((-.905, .175, z), (.060, .055, .058)), .025)
        a(n + "4", cone((-.895, .16, z), (-.855, .09, z), .046, .052), .02)
        a(n + "4", cone((-.850, .055, z), (-.815, .030, z), .078, .064, .95), .010)
    a("q1", cone((-1.07, 1.27, 0), (-1.21, 1.08, 0), .050, .032), .04)
    a("q2", cone((-1.21, 1.08, 0), (-1.245, .82, 0), .032, .026), .02)
    a("q3", cone((-1.245, .82, 0), (-1.235, .62, 0), .026, .026), .02)
    a("q3", ell((-1.23, .50, 0), (.052, .15, .048), -.08), .02)
    return V


def fondre(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def champ(x, y, z, os_aussi=False):
    d, D = None, {}
    for os, (f, c, r), k in volumes():
        v = f(x, y, z)
        d = v if d is None else fondre(d, v, k)
        if os_aussi:
            D[os] = np.minimum(D.get(os, 9), v)
    for s in (1, -1):                                   # naseaux creusés, sabots fendus et posés à plat
        n = ell((1.640, .815, .052 * s), (.026, .020, .022), .4)[0](x, y, z)
        d = -fondre(-d, n, .015)
    for cx in (.66, -.78):
        for s in (1, -1):
            f = np.maximum(np.maximum(np.abs(z - .20 * s) - .008, np.abs(x - cx) - .055), y - .10)
            d = np.maximum(d, -f)
    d = np.maximum(d, .004 - y)
    if not os_aussi:
        # poil frisé du front et de l'encolure, plis de peau : relief très léger, comme sur un bronze
        zone = np.clip(1 - np.sqrt((x - 1.16) ** 2 + (y - 1.25) ** 2 + z ** 2) / .20, 0, 1)
        d = d - zone * .012 * np.sin(x * 62 + 3 * np.sin(z * 40)) * np.sin(z * 58 + 2 * np.sin(y * 50))
        cou = np.clip(1 - np.abs(x - .92) / .16, 0, 1) * np.clip((1.16 - y) / .2, 0, 1)
        d = d - cou * .008 * np.sin((x * 1.0 + y * .35) * 60)
        cotes = np.clip(1 - np.abs(x + .16) / .34, 0, 1) * np.clip(1 - np.abs(y - 1.0) / .26, 0, 1)
        d = d - cotes * .006 * np.sin((x + (y - 1) * .25) * 46)
    return (d, D) if os_aussi else d


def mailler():
    ax = [np.arange(a, b, PAS, np.float32) for a, b in ((-1.36, 1.74), (-.03, 1.66), (-.46, .46))]
    X, Y, Z = np.meshgrid(*ax, indexing="ij", sparse=True)
    d = np.broadcast_to(champ(X, Y, Z), [len(k) for k in ax]).astype(np.float32)
    plein = d < 0
    coins = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    n = np.array(d.shape) - 1
    part = lambda t, c: t[c[0]:c[0] + n[0], c[1]:c[1] + n[1], c[2]:c[2] + n[2]]
    nb = sum(part(plein, c).astype(np.int8) for c in coins)
    actif = (nb > 0) & (nb < 8)
    C = np.argwhere(actif)
    num = np.full(actif.shape, -1, np.int32)
    num[tuple(C.T)] = np.arange(len(C))
    val = np.stack([d[C[:, 0] + c[0], C[:, 1] + c[1], C[:, 2] + c[2]] for c in coins], 1)
    pos, cpt = np.zeros((len(C), 3)), np.zeros(len(C))
    for i in range(8):
        for j in range(i + 1, 8):
            A, B = np.array(coins[i]), np.array(coins[j])
            if np.abs(A - B).sum() != 1:
                continue
            m = (val[:, i] < 0) != (val[:, j] < 0)
            t = val[m, i] / (val[m, i] - val[m, j])
            pos[m] += A + (B - A) * t[:, None]
            cpt[m] += 1
    P = (C + pos / cpt[:, None]) * PAS + [k[0] for k in ax]
    F = []
    for a in range(3):                                  # une face par arête traversée
        u, v = (a + 1) % 3, (a + 2) % 3
        s0 = [slice(1, k) for k in n]; s0[a] = slice(0, n[a]); s1 = list(s0); s1[a] = slice(1, n[a] + 1)
        p0, p1 = plein[tuple(s0)], plein[tuple(s1)]
        E = np.argwhere(p0 != p1)
        sens = p0[tuple(E.T)]
        E = E + [0 if i == a else 1 for i in range(3)]
        def cel(du, dv):
            q = E.copy(); q[:, u] -= du; q[:, v] -= dv
            return num[tuple(q.T)]
        q = np.stack([cel(1, 1), cel(0, 1), cel(0, 0), cel(1, 0)], 1)
        q[~sens] = q[~sens][:, ::-1]
        F.append(q)
    F = np.concatenate(F)
    assert F.min() >= 0
    return P, np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])


def habiller(P):
    x, y, z = P.T.astype(np.float32)
    e = .004
    N = np.stack([champ(x + e, y, z) - champ(x - e, y, z), champ(x, y + e, z) - champ(x, y - e, z), champ(x, y, z + e) - champ(x, y, z - e)], 1)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    _, D = champ(x, y, z, True)
    W = np.stack([D[o] for o in OS], 1)
    W = np.exp(-(W - W.min(1, keepdims=True)) / .042)
    # un membre ne tire jamais sur celui d'en face, ni la tête sur les pattes
    I = np.argsort(-W, 1)[:, :4]
    p = np.take_along_axis(W, I, 1)
    p[p < .04] = 0
    p = np.round(p / p.sum(1, keepdims=True) * 255)
    p[:, 0] += 255 - p.sum(1)
    return N, I, p


if __name__ == "__main__":
    P, F = mailler()
    N, I, W = habiller(P)
    # le plus gros morceau seulement : pas de miettes
    print(len(P), "points", len(F), "triangles", P.min(0).round(2), P.max(0).round(2))
    assert len(P) < 65536
    sortie = Path(__file__).resolve().parent.parent / "interface" / "taureau.bin"
    with open(sortie, "wb") as f:
        f.write(struct.pack("<II", len(P), len(F) * 3))
        f.write(np.round(P * 16000).astype("<i2").tobytes())
        f.write(F.astype("<u2").tobytes())
        f.write(np.round(N * 127).astype("i1").tobytes())
        f.write(I.astype("u1").tobytes())
        f.write(W.astype("u1").tobytes())
    print(sortie.stat().st_size // 1024, "Ko")
    if len(sys.argv) > 1:                               # aperçu : trois vues ombrées
        from PIL import Image
        im = np.zeros((560, 1560, 3))
        for v, a in enumerate((0, -.75, -1.35)):
            c, s = np.cos(a), np.sin(a)
            R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
            T, prof = P @ R.T, np.full((560, 520), -9.0)
            n = N @ R.T
            l = np.clip(n @ np.array([-.55, .65, .52]), 0, 1) * .85 + .12 + .25 * np.clip(n @ np.array([.8, .1, .3]), 0, 1) ** 3
            G = T[F].mean(1); lf = l[F].mean(1)
            for pts, lu in ((T, l), (G, lf), ((T[F[:, 0]] + T[F[:, 1]]) / 2, (l[F[:, 0]] + l[F[:, 1]]) / 2), ((T[F[:, 1]] + T[F[:, 2]]) / 2, (l[F[:, 1]] + l[F[:, 2]]) / 2)):
                px, py = (260 + pts[:, 0] * 160).astype(int), (520 - pts[:, 1] * 300 * .533 * 1.0 - 60).astype(int)
                for dx in (0, 1):
                    for dy in (0, 1):
                        o = np.argsort(pts[:, 2]); X, Y = px[o] + dx, py[o] + dy
                        ok = (X >= 0) & (X < 520) & (Y >= 0) & (Y < 560); X, Y, zz, ll = X[ok], Y[ok], pts[o, 2][ok], lu[o][ok]
                        m = zz > prof[Y, X] - .004; X, Y, zz, ll = X[m], Y[m], zz[m], ll[m]
                        prof[Y, X] = zz; im[Y, X + 520 * v] = ll[:, None] * [255, 200, 120]
        Image.fromarray(np.clip(im, 0, 255).astype("u1")).crop((0, 180, 1560, 500)).resize((1560 * 1, 320)).save(sys.argv[1])

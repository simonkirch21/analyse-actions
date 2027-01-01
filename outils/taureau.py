"""
Le taureau de Vigie, étape 1 : l'anatomie, le poil et la patine, calculés avec numpy. L'étape 2 (taureau_cuire.py) se fait dans Blender, l'étape 3
(taureau_finir.py) écrit les fichiers de l'app. On ne sculpte qu'une moitié (z >= 0) : l'autre est son reflet.
    .venv/bin/python outils/taureau.py <dossier de travail>
    Blender -b --factory-startup -P outils/taureau_cuire.py -- <dossier de travail>
    .venv/bin/python outils/taureau_finir.py <dossier de travail>
Repère : x vers l'avant, y vers le haut, z vers la gauche de l'animal ; 1,5 au garrot. Les os et leurs pivots sont ceux de interface/taureau.js.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree

PAS = .0085
OS = ["tronc", "bassin", "cou", "tete", "ag1", "ag2", "ag3", "ag4", "ad1", "ad2", "ad3", "ad4", "pg1", "pg2", "pg3", "pg4", "pd1", "pd2", "pd3", "pd4", "q1", "q2", "q3", "og", "od"]
N_ = {n: i for i, n in enumerate(OS)}
TETE, PENCHE, TT = np.array([1.175, 1.235]), -.84, 1.12        # place, inclinaison et taille de la tête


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


def fondre(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def t(u, v, w=0.0):
    """un point de la tête : u vers le mufle, v vers le front, w vers la gauche"""
    c, s = np.cos(PENCHE), np.sin(PENCHE)
    u, v, w = u * TT, v * TT, w * TT
    return (TETE[0] + u * c - v * s, TETE[1] + u * s + v * c, w)


def te(u, v, w, r, rot=0.0):
    return ell(t(u, v, w), [k * TT for k in r], PENCHE + rot)


def tc(a, b, r1, r2, plat=1.0):
    return cone(t(*a), t(*b), r1 * TT, r2 * TT, plat)


def ell3(c, r, X, Y):
    """ellipsoïde orienté : r le long de X, de Y et de leur perpendiculaire"""
    c, r = np.array(c, np.float32), np.array(r, np.float32)
    X = np.array(X, float); X /= np.linalg.norm(X); Y = np.array(Y, float); Y -= X * (X @ Y); Y /= np.linalg.norm(Y); M = np.array([X, Y, np.cross(X, Y)], np.float32)
    def f(x, y, z):
        p = [x - c[0], y - c[1], z - c[2]]; q = [(M[i, 0] * p[0] + M[i, 1] * p[1] + M[i, 2] * p[2]) for i in range(3)]
        k0 = np.sqrt(sum((q[i] / r[i]) ** 2 for i in range(3))); k1 = np.sqrt(sum((q[i] / r[i] ** 2) ** 2 for i in range(3)))
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    return f, c, float(max(r))


CORNE = [np.array(t(-.100, .092, .105)) + d for d in ([0, 0, 0], [-.012, .012, .115], [.045, .035, .245], [.165, .105, .330], [.300, .235, .325])]
OREILLE = np.array(t(-.085, .010, .118)), np.array([-.16, -.10, .98])          # attache et direction
OEIL, R_OEIL = np.array(t(.062, .030, .100)), .0262 * TT
ZA, ZP = .190, .195                                                            # écart des pattes avant et arrière


def volumes():
    V = []
    a = lambda os, forme, k: V.append((os, forme, k))
    # --- tronc : cage profonde, ventre qui remonte, reins plats
    a("tronc", ell((.16, 1.065, 0), (.60, .400, .315), .03), .05)
    a("tronc", ell((.40, .995, 0), (.39, .410, .315), .10), .10)
    a("tronc", ell((-.20, 1.040, 0), (.50, .325, .310), -.07), .12)
    a("tronc", cone((.30, 1.38, .07), (-.62, 1.335, .075), .095, .080), .10)          # longs muscles du dos
    a("tronc", cone((.20, 1.445, 0), (-.72, 1.385, 0), .038, .034), .06)               # épine dorsale
    a("tronc", ell((.66, .845, 0), (.20, .215, .165), .35), .10)                       # poitrail
    a("tronc", cone((.60, .640, 0), (.10, .645, 0), .055, .050), .09)                  # sternum
    a("tronc", cone((-.18, .705, 0), (-.42, .760, 0), .036, .030), .06)                # fourreau
    a("bassin", ell((-.70, 1.165, 0), (.34, .255, .235), .04), .12)
    a("bassin", cone((-.50, 1.355, .165), (-.60, 1.350, .150), .050, .050), .07)       # pointe de la hanche
    a("bassin", cone((-.62, 1.365, .055), (-1.00, 1.300, .045), .085, .065), .08)      # croupe
    a("bassin", ell((-1.02, 1.205, .105), (.060, .075, .055)), .07)                    # pointe de la fesse
    # --- encolure : énorme, avec sa bosse
    a("cou", cone((.50, 1.210, 0), (1.04, 1.215, 0), .345, .225, .78), .12)
    a("cou", ell((.60, 1.480, 0), (.36, .150, .150), -.02), .12)
    a("cou", ell((.90, 1.405, 0), (.25, .120, .135), -.22), .09)
    a("cou", cone((.56, 1.13, .17), (1.04, 1.21, .125), .115, .085), .08)
    a("cou", cone((.70, .92, .10), (1.05, 1.08, .085), .085, .060), .07)
    a("cou", cone((.72, .735, 0), (.96, .860, 0), .070, .040, .50), .09)               # fanon
    a("cou", cone((.96, .860, 0), (1.14, .985, 0), .040, .030, .55), .06)
    # --- tête : front large, chanfrein droit, mufle carré
    a("tete", te(-.010, .000, 0, (.155, .125, .118)), .07)
    a("tete", te(-.085, .078, 0, (.085, .052, .118)), .05)
    a("tete", tc((.05, .020, 0), (.330, -.004, 0), .100, .078, .98), .05)
    a("tete", tc((.03, .098, 0), (.31, .062, 0), .032, .020, 1.6), .04)                 # os du nez
    a("tete", te(.372, -.020, 0, (.070, .086, .108), -.16), .035)
    a("tete", te(.380, .022, .060, (.046, .040, .042), -.5), .050)                      # aile du naseau
    a("tete", tc((.03, -.104, 0), (.315, -.094, 0), .076, .052, 1.12), .045)            # mâchoire
    a("tete", te(.345, -.104, 0, (.050, .034, .062), .1), .020)                         # menton
    a("tete", te(.005, -.072, .078, (.118, .098, .050), -.25), .030)                    # muscle de la joue
    a("tete", te(.045, .068, .094, (.060, .024, .026), -.12), .022)                     # arcade
    a("tete", te(.062, .028, .088, (.050, .042, .030)), .025)                           # globe
    a("tete", tc((.090, -.008, .104), (.215, -.030, .082), .018, .012), .016)           # pommette
    a("tete", tc((.17, -.048, .076), (.345, -.056, .084), .019, .018), .018)            # lèvre du haut
    a("tete", tc((-.100, .078, .050), (-.100, .094, .112), .058, .053), .035)           # base des cornes
    o, d = OREILLE
    a("og", cone(o - d * .03, o + d * .07, .034, .030), .025)
    a("og", ell3(o + d * .145, (.110, .052, .020), d, (-.25, .95, .10)), .020)
    # --- avant : omoplate, bras, coude, avant-bras, genou, canon, boulet
    z = ZA
    a("tronc", ell3((.475, 1.215, .235), (.270, .150, .086), (-.40, .78, -.10), (.8, .4, 0)), .075)
    a("ag1", cone((.685, 1.000, .205), (.475, .810, .215), .120, .105), .07)
    a("ag1", ell((.445, .965, .258), (.190, .180, .092), .6), .035)                      # triceps
    a("ag1", ell((.665, .985, .245), (.088, .135, .075), -.2), .032)                     # pointe de l'épaule
    a("ag2", cone((.470, .785, z + .005), (.520, .470, z), .136, .068), .04)
    a("ag2", ell((.525, .690, z + .038), (.066, .150, .060), .10), .022)                # extenseurs
    a("ag2", cone((.395, .815, z), (.440, .740, z), .042, .034), .035)                  # coude
    a("ag3", ell((.528, .432, z), (.066, .076, .064)), .03)
    a("ag3", cone((.530, .400, z), (.525, .195, z), .051, .045), .025)
    a("ag3", cone((.490, .405, z), (.484, .195, z), .022, .021), .016)                  # tendon
    a("ag3", ell((.518, .172, z), (.055, .052, .056)), .022)
    # --- arrière : cuisse, grasset, jambe, jarret, canon
    z = ZP
    a("pg1", ell3((-.730, 1.045, .175), (.345, .270, .150), (.32, -.95, .05), (1, .3, 0)), .05)
    a("pg1", ell3((-.890, .985, .165), (.310, .130, .125), (.28, -.95, .05), (1, .3, 0)), .03)
    a("pg1", cone((-.560, 1.210, .165), (-.445, .850, .205), .125, .090), .06)
    a("pg1", ell((-.440, .810, .205), (.085, .095, .070), .2), .04)
    a("pg2", cone((-.500, .800, z), (-.840, .545, z), .145, .066), .04)
    a("pg2", ell3((-.660, .730, z + .030), (.180, .072, .062), (-.80, -.60, 0), (.6, -.8, 0)), .022)
    a("pg2", cone((-.800, .860, z - .01), (-.925, .600, z), .052, .024), .035)           # corde du jarret
    a("pg3", ell((-.875, .505, z), (.072, .088, .058), -.2), .03)
    a("pg3", cone((-.925, .570, z), (-.915, .480, z), .034, .030), .022)
    a("pg3", cone((-.868, .455, z), (-.835, .200, z), .054, .047), .025)
    a("pg3", cone((-.908, .445, z), (-.876, .200, z), .022, .021), .016)
    a("pg3", ell((-.838, .172, z), (.055, .052, .056)), .022)
    # --- paturons et sabots : deux onglons, deux ergots
    for cx, m, zz in ((.518, "a", ZA), (-.838, "p", ZP)):
        for e in (1, -1):
            a(m + "g3", cone((cx - .040, .150, zz + e * .026), (cx - .066, .128, zz + e * .030), .020, .013), .010)
            a(m + "g4", cone((cx + .004, .160, zz + e * .022), (cx + .036, .092, zz + e * .030), .037, .036), .016)
            a(m + "g4", ell((cx + .040, .088, zz + e * .031), (.050, .018, .035), -.45), .012)     # couronne
    # --- queue et son toupet
    a("q1", cone((-.99, 1.345, 0), (-1.105, 1.240, 0), .058, .040), .06)
    a("q1", cone((-1.105, 1.240, 0), (-1.150, 1.030, 0), .040, .031), .02)
    a("q2", cone((-1.150, 1.030, 0), (-1.155, .800, 0), .031, .025), .02)
    a("q3", cone((-1.155, .800, 0), (-1.150, .700, 0), .025, .028), .02)
    a("q3", ell((-1.150, .590, 0), (.046, .150, .046), .03), .03)
    return V


VOL = volumes()
SABOTS = [((cx, zz + e * .032, e), o) for cx, zz, o in ((.518, ZA, "ag4"), (-.838, ZP, "pg4")) for e in (1, -1)]


def sabot(x, y, z, cx, cz, e):
    """un onglon : tronc de cône penché vers l'avant, plat dessous, un peu arqué vers l'autre"""
    u = x - cx - .050 + (y - .02) * .42; h = np.clip(y / .085, 0, 1); r1, r2 = .084 - .020 * h, .034 - .004 * h
    u = np.where(u > 0, u / 1.0, u / .86); w = z - cz - e * .010 * np.clip(u / .08, -1, 1) ** 2 * -1
    k = np.sqrt((u / r1) ** 2 + (w / r2) ** 2); d = (k - 1) * r2
    d = np.maximum(d, e * -(z - cz) - .0285)                          # face interne plate
    return np.maximum(d, np.maximum(y - .090 + .25 * u, .004 - y))


def champ(x, y, z, vol, os_aussi=False):
    d, D = np.full(np.broadcast(x, y, z).shape, 9.0, np.float32), {}
    for os, (f, c, r), k in vol:
        v = f(x, y, z)
        d = fondre(d, v, k)
        if c[2] > .02 and c[2] - r < .25:                     # le jumeau de l'autre côté, là où il se raccorde
            d = fondre(d, f(x, y, -z), k)
        if os_aussi:
            D[os] = np.minimum(D.get(os, 9), v)
    creuser = lambda d, forme, k: -fondre(-d, forme[0](x, y, z), k)
    if np.min(y) < .14:
        for (cx, cz, e), o in SABOTS:
            if np.max(x) > cx - .1 and np.min(x) < cx + .2:
                v = sabot(x, y, z, cx, cz, e); d = fondre(d, v, .006)
                if os_aussi:
                    D[o] = np.minimum(D.get(o, 9), v)
    if os_aussi:
        return d, D
    if np.max(x) > .95 and np.max(y) > .6:
        d = creuser(d, te(.062, .032, .116, (.040, .030, .028)), .014)                 # orbite
        d = np.minimum(d, 1)
        for a, b, r in (((.016, .030, .108), (.058, .060, .110), .0110), ((.058, .060, .110), (.112, .030, .100), .0100), ((.018, .026, .108), (.062, .002, .110), .0085), ((.062, .002, .110), (.110, .026, .100), .0080)):
            d = fondre(d, tc(a, b, r, r)[0](x, y, z), .009)                             # paupières
        d = creuser(d, ell3(t(.426, .026, .070), [k * TT for k in (.034, .019, .018)], (*np.subtract(t(.3, 0, 0), t(0, .10, 0))[:2], .30), (0, 0, 1)), .010)              # naseau
        d = creuser(d, tc((.424, .010, .092), (.396, .000, .108), .012, .008), .010)
        d = creuser(d, tc((.430, -.080, 0), (.402, -.078, .062), .008, .008), .006)       # bouche
        d = creuser(d, tc((.402, -.078, .062), (.195, -.070, .104), .010, .008), .006)
        o, k = OREILLE; d = creuser(d, ell3(o + k * .145 + [.024, .0, .0], (.082, .034, .020), k, (-.25, .95, .10)), .010)
    if np.min(x) < -.8 and np.max(y) > .9:
        d = creuser(d, ell((-1.085, 1.13, 0), (.030, .10, .020)), .05)                   # sillon entre les fesses
    return np.maximum(d, .004 - y)


def mailler():
    ax = [np.arange(-1.50, 1.86, PAS, np.float32), np.arange(-.02, 1.76, PAS, np.float32), (np.arange(-1, int(.62 / PAS)) + .5).astype(np.float32) * PAS]
    dim = [len(k) for k in ax]
    d = np.full(dim, 9, np.float32)
    B = 26
    for i in range(0, dim[0], B):
        for j in range(0, dim[1], B):
            for k in range(0, dim[2], B):
                q = [ax[0][i:i + B], ax[1][j:j + B], ax[2][k:k + B]]
                c = np.array([(u[0] + u[-1]) / 2 for u in q]); r = np.linalg.norm([(u[-1] - u[0]) / 2 for u in q])
                L = [v for v in VOL if min(np.linalg.norm(c - v[1][1]), np.linalg.norm(c * [1, 1, -1] - v[1][1])) < r + v[1][2] + v[2] + .02]
                if L:
                    d[i:i + B, j:j + B, k:k + B] = champ(q[0][:, None, None], q[1][None, :, None], q[2][None, None, :], L)
    plein = d < 0
    n = np.array(dim) - 1
    coins = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    nb = sum(plein[c[0]:c[0] + n[0], c[1]:c[1] + n[1], c[2]:c[2] + n[2]].astype(np.int8) for c in coins)
    actif = (nb > 0) & (nb < 8)
    C = np.argwhere(actif)
    num = np.full(actif.shape, -1, np.int32); num[tuple(C.T)] = np.arange(len(C))
    val = np.stack([d[C[:, 0] + c[0], C[:, 1] + c[1], C[:, 2] + c[2]] for c in coins], 1)
    pos, cpt = np.zeros((len(C), 3)), np.zeros(len(C))
    for i in range(8):
        for j in range(i + 1, 8):
            A, Bc = np.array(coins[i]), np.array(coins[j])
            if np.abs(A - Bc).sum() == 1:
                m = (val[:, i] < 0) != (val[:, j] < 0)
                k = val[m, i] / (val[m, i] - val[m, j])
                pos[m] += A + (Bc - A) * k[:, None]; cpt[m] += 1
    P = (C + pos / cpt[:, None]) * PAS + [k[0] for k in ax]
    P[C[:, 2] == 0, 2] = 0                                    # la couture, dans le plan de symétrie
    F = []
    for a in range(3):
        u, v = (a + 1) % 3, (a + 2) % 3
        s0 = [slice(1, k) for k in n]; s0[a] = slice(0, n[a]); s1 = list(s0); s1[a] = slice(1, n[a] + 1)
        p0, p1 = plein[tuple(s0)], plein[tuple(s1)]
        E = np.argwhere(p0 != p1); sens = p0[tuple(E.T)]
        E = E + [0 if i == a else 1 for i in range(3)]
        def cel(du, dv):
            q = E.copy(); q[:, u] -= du; q[:, v] -= dv
            return num[tuple(q.T)]
        q = np.stack([cel(1, 1), cel(0, 1), cel(0, 0), cel(1, 0)], 1)
        q[~sens] = q[~sens][:, ::-1]
        F.append(q)
    return P, np.concatenate(F)


def normales(P, F):
    a = np.cross(P[F[:, 2]] - P[F[:, 0]], P[F[:, 3 if F.shape[1] == 4 else 1]] - P[F[:, 1 if F.shape[1] == 4 else 0]])
    if F.shape[1] == 3:
        a = -a
    N = np.zeros_like(P)
    for k in range(F.shape[1]):
        np.add.at(N, F[:, k], a)
    N[P[:, 2] == 0, 2] = 0
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def lisser(P, F, n, k=.5):
    i = np.concatenate([F[:, j] for j in range(4)]); j = np.concatenate([F[:, (j + 1) % 4] for j in range(4)])
    A = coo_matrix((np.ones(len(i) * 2), (np.r_[i, j], np.r_[j, i])), shape=(len(P),) * 2).tocsr(); A.data[:] = 1
    A = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    c = P[:, 2] == 0
    for _ in range(n):
        for s in (k, -k * 1.04):                              # Taubin : lisse sans dégonfler
            P = P + s * (A @ P - P); P[c, 2] = 0
    return P


def diviser(P, F):
    """chaque carré en quatre, avec un lissage des nouveaux points"""
    e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]]), 1)
    u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel()
    m, f = len(F), P[F].mean(1)
    n0, n1 = len(P), len(P) + len(u)
    a, b, c, d = (inv[i * m:(i + 1) * m] + n0 for i in range(4))
    g = np.arange(m) + n1
    Q = np.concatenate([np.stack([F[:, 0], a, g, d], 1), np.stack([a, F[:, 1], b, g], 1), np.stack([g, b, F[:, 2], c], 1), np.stack([d, g, c, F[:, 3]], 1)])
    return np.vstack([P, P[u].mean(1), f]), Q


def bruit(P, f, graine=0):
    """bruit doux, de -1 à 1"""
    g = np.random.default_rng(graine); T = g.random((32, 32, 32)); q = P * f + 100; i = np.floor(q).astype(int); w = q - i; w = w * w * (3 - 2 * w); r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                r = r + T[(i[:, 0] + a) % 32, (i[:, 1] + b) % 32, (i[:, 2] + c) % 32] * np.where(a, w[:, 0], 1 - w[:, 0]) * np.where(b, w[:, 1], 1 - w[:, 1]) * np.where(c, w[:, 2], 1 - w[:, 2])
    return r * 2 - 1


def courbe(P, n):
    P = np.asarray(P, float); Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); u = np.linspace(0, len(P) - 1 - 1e-9, n); i, f = u.astype(int), (u % 1)[:, None]
    a, b, c, d = Q[i], Q[i + 1], Q[i + 2], Q[i + 3]
    return .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)


def lame(P, R, plat, axe_, n, m, anneaux=0.0, tours=0):
    """tube effilé : points, carrés, avancée de la base (0) à la pointe (1), relief. plat < 1 : une lame"""
    C = courbe(P, n); f = np.linspace(0, 1, n); r = np.interp(f * (len(R) - 1), range(len(R)), R)
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    k = np.asarray(axe_, float); B = k - (T @ k)[:, None] * T; B /= np.linalg.norm(B, axis=1, keepdims=True); L = np.cross(B, T)
    a = np.linspace(0, 2 * np.pi, m, endpoint=False); co, si = np.cos(a), np.sin(a)
    rel = np.zeros((n, m))
    if anneaux:
        q = (f[:, None] * tours + .10 * np.sin(a)[None] + .06 * np.sin(3 * a + f[:, None] * 9)) % 1
        rel = anneaux * (np.minimum(q * 1.4, (1 - q) * 3.4) - .4) * np.clip((1 - f[:, None]) * 2.2, 0, 1) + anneaux * .35 * np.sin(a * 11 + 2 * np.sin(f[:, None] * 7))[...] * (f[:, None] > .1)
    e = r[:, None] * (1 + rel)
    V = C[:, None] + (e * co)[..., None] * L[:, None] + (e * si * plat)[..., None] * B[:, None]
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing="ij"); j2 = (j + 1) % m
    F = np.stack([i * m + j, i * m + j2, (i + 1) * m + j2, (i + 1) * m + j], -1).reshape(-1, 4)
    return V.reshape(-1, 3), F, np.repeat(f, m), rel.ravel()


def poids_os(P):
    x, y, z = P.T.astype(np.float32)
    _, D = champ(x, y, z, VOL, True)
    W = np.stack([D.get(o, np.full(len(P), 9.0)) for o in OS], 1)
    w = np.exp(-(W - W.min(1, keepdims=True)) / .046)
    w[w < .02] = 0
    return w / w.sum(1, keepdims=True)


# ------------------------------------------------------------ Le poil : des mèches qui suivent le corps
def sens(P, N, W):
    """dans quel sens le poil se couche : vers l'arrière et le bas, le long des membres ; en boucles sur le front et la bosse"""
    bas, arr = (0, -1, 0), (-1, -.45, 0)
    d = {"tronc": (-1, -.55, 0), "bassin": (-.8, -.9, 0), "cou": (-.85, -.60, 0), "tete": (-.75, .66, 0), "og": (-.1, 0, 1), "q1": bas, "q2": bas, "q3": bas}
    f = W @ np.array([d.get(o, (-.25, -1, 0)) for o in OS], float)
    a = 2.6 * bruit(P, 3.2, 31) + 1.0 * bruit(P, 7, 32); B = boucles(P, W)[:, None]
    g = np.stack([bruit(P, 24, 33 + i) for i in range(3)], 1)
    f = f + .25 * np.cross(N, f) * a[:, None] * .5; f = f * (1 - .85 * B) + g * 2.2 * B
    f -= (f * N).sum(1, keepdims=True) * N
    return f / np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-6)


def boucles(P, W):
    """1 là où le poil frise : le front entre les cornes, un peu sur la bosse"""
    x, y, z = P.T; c = np.array(t(-.035, .085)); q = np.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z * .9) ** 2) / TT
    b = np.clip((.150 - q) / .045, 0, 1) * (W[:, N_["tete"]] + W[:, N_["cou"]])
    return np.clip(b + .55 * np.clip((y - 1.50) / .08, 0, 1) * np.clip((x - .45) / .2, 0, 1) * W[:, N_["cou"]], 0, 1)


def peigner(P, f, grain, doublages, pas=.0042, graine=50):
    """un bruit fin étiré le long du poil : chaque point prend la moyenne de ceux qui le suivent"""
    suiv = cKDTree(P).query(P + f * pas, workers=4)[1]; v = bruit(P, grain, graine) + .6 * bruit(P, grain * 1.9, graine + 1)
    for _ in range(doublages):
        v = (v + v[suiv]) / 2; suiv = suiv[suiv]
    return v / v.std()


VEINES = [  # (os où elle court, points, épaisseur)
    ([(.16, .80, .31), (.02, .775, .30), (-.14, .80, .28), (-.30, .85, .28)], .0060),
    ([(.56, .76, .27), (.585, .66, .26), (.565, .55, .25), (.575, .45, .25)], .0060),
    ([(-.52, .76, .28), (-.66, .68, .27), (-.80, .57, .25), (-.85, .44, .25)], .0060),
    ([t(.10, -.03, .10), t(.16, -.045, .09), t(.23, -.03, .08), t(.31, .0, .07)], .0045),
    ([t(.16, -.045, .09), t(.20, -.075, .08), t(.26, -.09, .07)], .0038),
]


def relief(P, N, W):
    """la peau : mèches, plis du cou, côtes, veines. Renvoie la hauteur et ce qui sert à la patine"""
    x, y, z = P.T; w = lambda *n: W[:, [N_[k] for k in n]].sum(1); pas = lambda u, a, b: (lambda k: k * k * (3 - 2 * k))(np.clip((u - a) / (b - a), 0, 1))
    co, si = np.cos(PENCHE), np.sin(PENCHE); U = ((x - TETE[0]) * co + (y - TETE[1]) * si) / TT; V_ = (-(x - TETE[0]) * si + (y - TETE[1]) * co) / TT; te_ = w("tete")
    mufle = te_ * pas(U, .345, .385) * np.clip((V_ + .080) / .02, 0, 1); corne = np.zeros(len(P))
    sab = np.maximum(w("ag4"), w("pg4")) * pas(-y, -.100, -.084)
    yeux = np.exp(-(np.linalg.norm(P - OEIL, axis=1) / .045) ** 2)
    nu = np.clip(mufle + sab + yeux, 0, 1); B = boucles(P, W) * (1 - nu); toupet = w("q3") * pas(-y, -.74, -.68)
    f = sens(P, N, W); m = peigner(P, f, 150, 3); m2 = peigner(P, f, 80, 4, graine=60); fr = peigner(P, f, 85, 3, graine=70)
    h = (.00085 * m + .00042 * m2) * (1 - nu) * (1 - B) * (1 - toupet) * (1 - .45 * te_) + .0044 * fr * B + .0060 * peigner(P, f, 48, 5, graine=80) * toupet
    # plis : ils font le tour du cou, serrés vers la tête, et sous la gorge
    s = (x - .62) * .96 + (1.25 - y) * .30; cou = w("cou") * pas(s, .02, .14) * (1 - pas(y, 1.32, 1.50)) * pas(z + .0, .03, .10)
    q = s * 88 + 3.2 * bruit(P, 4.5, 11) + 1.2 * bruit(P, 11, 12); pli = np.sqrt(np.sin(q / 2) ** 2 + .05) - .66; amp = np.clip(.5 + .9 * bruit(P, 5.5, 13), 0, 1)
    fan = (w("cou") + w("tronc")) * pas(x, .62, .80) * (1 - pas(y, .92, 1.02)) * (1 - te_); q2 = (x * .8 - y * .35) * 92 + 3 * bruit(P, 6, 14)
    h += .0135 * pli * amp * cou + .0125 * (np.abs(np.sin(q2 / 2)) - .6) * fan
    # aisselle, grasset, arrière du coude : petits plis
    for c, r, d in (((.33, .86, .27), .15, (1, -.6)), ((-.33, .92, .27), .16, (1, .7)), ((-.98, 1.02, .16), .12, (.5, -1))):
        k = np.exp(-(((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / r ** 2)); h += .0050 * (np.abs(np.sin((x * d[0] + y * d[1]) * 48 + 2 * bruit(P, 7, 15))) - .6) * k
    cote = np.clip(1 - np.abs(x - .02) / .34, 0, 1) ** .6 * pas(y, .78, .92) * (1 - pas(y, 1.18, 1.32)) * np.clip((z - .20) / .06, 0, 1) * w("tronc"); h += .0045 * np.sin((x + .28 * y) * 56) * cote
    vein = np.zeros(len(P))
    for pts, e in VEINES:
        c = courbe(pts, 90); d = cKDTree(c[:, :2]).query(P[:, :2])[0]; v = e * np.exp(-(d / (e * 1.25)) ** 2) * (np.abs(z - np.mean([p[2] for p in pts])) < .17) * (1 - te_ if pts[0][0] < 1.1 else te_); vein = np.maximum(vein, v)
    h += vein * .42 + .0012 * bruit(P, 34, 16) + .0035 * bruit(P, 9, 17) * (1 - te_)
    g = .0005 * (np.clip(np.abs(bruit(P, 120, 18)) * 3, 0, 1) - .5) * mufle; h += g                         # mufle grenu
    h += sab * (.0002 * np.sin(y * 260 + 4 * bruit(P, 12, 19)) + .0012 * bruit(P * [1, .25, 1], 120, 20))     # anneaux des sabots
    creux = np.clip(.5 + (.13 * m2 + .12 * m) * (1 - B) + .30 * fr * B + 42 * (.0105 * pli * amp * cou) + 30 * (.0080 * (np.abs(np.sin(q2 / 2)) - .6) * fan), 0, 1)
    return h, dict(creux=creux, mufle=mufle, sab=sab, B=B, vein=np.clip(vein / .006, 0, 1), toupet=toupet)


# ------------------------------------------------------------ La patine : bronze brun dans les creux, doré là où la main le polit
BRUN, BRONZE, DORE = np.array([.030, .017, .010]), np.array([.185, .092, .036]), np.array([.780, .480, .190])


def sillons(P, N, r=.030):
    """1 dans les sillons larges entre les muscles : la surface voisine y est plus haute que le point"""
    d, k = cKDTree(P[::6]).query(P, 24, distance_upper_bound=r, workers=4); k = np.minimum(k, len(P[::6]) - 1); v = np.where(np.isfinite(d)[..., None], P[::6][k] - P[:, None], 0).sum(1) / np.maximum(np.isfinite(d).sum(1), 1)[:, None]
    return np.clip((v * N).sum(1) / .0032, 0, 1)


def bosse(P, N, r=.075):
    """1 sur le dessus des muscles et des os, là où le bronze se polit ; 0 dans les plats et les creux"""
    Q = P[::25]; d, k = cKDTree(Q).query(P, 30, distance_upper_bound=r, workers=4); ok = np.isfinite(d); k = np.minimum(k, len(Q) - 1)
    v = np.where(ok[..., None], Q[k] - P[:, None], 0).sum(1) / np.maximum(ok.sum(1), 1)[:, None]; return np.clip(-(v * N).sum(1) / .012 - .35, 0, 1)


def patiner(P, N, W, i):
    x, y, z = P.T; n = .6 * bruit(P, 4, 41) + .4 * bruit(P, 11, 42); saillie = np.clip(.16 + .46 * N[:, 1] + .34 * n + .40 * bosse(P, N), 0, 1)
    a = np.clip(-.12 + 1.25 * i["creux"] + .30 * n, 0, 1)[:, None]; c = BRUN * (1 - a) + BRONZE * a
    k = np.clip(saillie * (.35 + .65 * i["creux"]) * .85 + .45 * i["vein"] + .55 * i["mufle"] + .15 * i["sab"], 0, 1)[:, None]; c = c * (1 - k) + DORE * k
    creuse = np.clip(sillons(P, N), 0, 1)[:, None]; c = c * (1 - .80 * creuse)
    trou = np.zeros(len(P)); q = P * [1, 1, 1]
    for pts, l in (([t(.426, .026, .070), t(.418, .012, .084)], .024), ([t(.430, -.080, 0), t(.402, -.078, .062), t(.195, -.070, .104)], .011), ([OEIL], .036)):
        d = cKDTree(courbe(pts, 60) if len(pts) > 1 else np.array(pts)).query(q)[0]; trou = np.maximum(trou, np.exp(-(d / l) ** 4))
    c = c * (1 - .93 * trou[:, None]) + BRUN * .25 * trou[:, None]
    bas = np.clip((.55 - y) / .5, 0, 1)[:, None]; c = c * (1 - .30 * bas)
    return np.clip(c * (1 + .10 * bruit(P, 70, 43))[:, None], 0, 1), np.clip(.46 - .16 * k[:, 0] + .10 * (1 - i["creux"]) + .05 * n - .08 * i["mufle"], .2, .8)


PEAU, CORNE_, OEIL_ = 0, 1, 2


def ecrire(ou):
    P, F = mailler(); P = lisser(P, F, 4); print("forme", len(P), "points", P.min(0).round(2), P.max(0).round(2), flush=True)
    W = poids_os(P); np.savez(ou / "base.npz", P=P, F=F)
    Q, G = P, F
    for _ in range(2):
        Q, G = diviser(Q, G); Q = lisser(Q, G, 1)
    Q[np.abs(Q[:, 2]) < 1e-9, 2] = 0; M = normales(Q, G); d, k = cKDTree(P).query(Q, 4, workers=4); q = 1 / (d + 1e-5); q /= q.sum(1, keepdims=True); w = (W[k] * q[..., None]).sum(1)
    h, i = relief(Q, M, w); c, r = patiner(Q, M, w, i); fin = Q + M * h[:, None]; print("peau", len(fin), flush=True)
    bas = dict(P=[P], F=[F], W=[W], s=[np.zeros(len(F), np.int8)]); haut = dict(P=[fin], F=[G], C=[c], R=[r]); nb, nh = len(P), len(fin)
    def piece(b, hq, col, ru, sorte):
        nonlocal nb, nh
        w = np.zeros((len(b[0]), len(OS))); w[:, N_["tete"]] = 1; bas["P"].append(b[0]); bas["F"].append(b[1] + nb); bas["W"].append(w); bas["s"].append(np.full(len(b[1]), sorte, np.int8)); nb += len(b[0])
        haut["P"].append(hq[0]); haut["F"].append(hq[1] + nh); haut["C"].append(np.clip(col, 0, 1)); haut["R"].append(ru); nh += len(hq[0])
    arg = (CORNE, [.062, .056, .046, .030, .0045], 1.0, (0, 1, .2)); v, f, a, e = lame(*arg, 420, 80, .020, 13); u = a[:, None]; g = bruit(v * [1, 1, 1], 55, 5)[:, None]
    col = (BRONZE * .55 * (1 - u) + DORE * u) * (1 + .12 * g + 7 * e[:, None]); col = np.where(u > .80, col * 1.12, col); piece(lame(*arg, 22, 16)[:2], (v, f), col, .36 - .14 * a, CORNE_)
    def bille(n, m):
        a, b = np.meshgrid(np.linspace(.02, np.pi - .02, n), np.linspace(0, 2 * np.pi, m, endpoint=False), indexing="ij"); v = OEIL + R_OEIL * np.stack([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)], -1)
        i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing="ij"); j2 = (j + 1) % m; return v.reshape(-1, 3), np.stack([i * m + j, (i + 1) * m + j, (i + 1) * m + j2, i * m + j2], -1).reshape(-1, 4)[:, ::-1]
    v, f = bille(60, 90); piece(bille(12, 16), (v, f), np.array([.030, .011, .005]) + np.zeros((len(v), 1)), np.full(len(v), .06), OEIL_)
    np.savez(ou / "moyen.npz", nb_corps=len(P), **{k: np.concatenate(v) for k, v in bas.items()}); np.savez(ou / "fin.npz", nb_corps=len(fin), **{k: np.concatenate(v).astype(np.float32 if k != "F" else np.int32) for k, v in haut.items()}); print("total", nh)


if __name__ == "__main__":
    ou = Path(sys.argv[1]); ou.mkdir(parents=True, exist_ok=True); ecrire(ou)

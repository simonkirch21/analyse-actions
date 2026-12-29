"""
Compose la musique d'ambiance de Vigie (interface/musique.m4a), entièrement synthétisée ici : aucun droit à payer.
Tout est calculé « en rond » (ce qui dépasse la fin revient au début, réverbération comprise), donc la boucle n'a pas de couture.
Le fichier contient une seconde de plus de chaque côté : musique.js boucle à l'intérieur. Lancement : .venv/bin/python outils/musique.py
"""
import pathlib
import subprocess
import tempfile

import numpy as np
from scipy.io import wavfile

SR, BOUCLE, MARGE = 44100, 128, 1
N = SR * BOUCLE
r = np.random.default_rng(21)
sec, envoi = np.zeros((N, 2)), np.zeros((N, 2))


def temps(d): return np.arange(int(SR * d)) / SR
def note(m): return 440 * 2 ** ((m - 69) / 12)


def poser(t, s, g, pan=0.0, rev=.5):
    if s.ndim == 1:
        s = np.stack([s * np.cos((pan + 1) * np.pi / 4), s * np.sin((pan + 1) * np.pi / 4)], 1) * 1.414
    i = (int(t * SR) + np.arange(len(s))) % N
    sec[i] += s * g
    envoi[i] += s * g * rev


def rond(s, coupe, genre="bas", pente=2):
    """Filtre appliqué sur la boucle entière, sans début ni fin."""
    f = np.fft.rfftfreq(len(s), 1 / SR); q = (f / coupe) ** (2 * pente)
    h = 1 / np.sqrt(1 + q) if genre == "bas" else np.sqrt(q / (1 + q))
    return np.fft.irfft(np.fft.rfft(s, axis=0) * h[:, None], len(s), axis=0)


def nappe(m, d):
    """Son tenu, doux : quelques harmoniques légèrement désaccordées qui respirent."""
    t = temps(d); s = np.zeros((len(t), 2))
    for det in (-.07, -.02, .03, .08):
        f = note(m + det); p = r.uniform(0, 6.28, 6)
        o = sum(np.sin(2 * np.pi * f * h * t + p[h - 1]) / h ** 1.9 for h in range(1, 7) if f * h < 9000)
        s[:, 0] += o * (.5 + det * 4); s[:, 1] += o * (.5 - det * 4)
    e = np.sin(np.clip(t / 2.6, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((d - t) / 3.0, 0, 1) * np.pi / 2) ** 2
    return s * (e * (1 + .10 * np.sin(2 * np.pi * .13 * t + p[0])))[:, None] / 4


def corde(m, d=3.2):
    """Note pincée, feutrée comme un piano à sourdine."""
    t = temps(d); f = note(m)
    return sum(np.sin(2 * np.pi * f * h * (1 + .00025 * h * h) * t) / h ** 1.7 * np.exp(-t * (1.1 + .75 * h)) for h in range(1, 7)) * np.minimum(1, t / .012) * np.minimum(1, (d - t) / .2)


def cloche(m, d=5.0):
    t = temps(d); f = note(m)
    return sum(a * np.sin(2 * np.pi * f * h * t) * np.exp(-t * k) for h, a, k in ((1, 1, .9), (2.005, .32, 1.6), (3.01, .10, 2.8))) * np.minimum(1, t / .02) * np.minimum(1, (d - t) / .3)


# Même suite d'accords que la vidéo de présentation, puis deux variations ; un accord toutes les huit secondes
A = {"rem": (38, [57, 62, 65, 69]), "sib": (34, [58, 62, 65, 69]), "fa": (41, [57, 60, 65, 67]), "do": (36, [55, 60, 64, 67]), "solm": (31, [58, 62, 65, 70]), "lam": (33, [57, 60, 64, 67])}
SUITE = ["rem", "sib", "fa", "do", "rem", "sib", "fa", "do", "solm", "rem", "sib", "lam", "solm", "sib", "fa", "do"]
MOTIFS = [[0, 2, 1, 3], [1, 3, 2, 0], [0, 1, 3, 2], [2, 1, 3, 1]]
for i, nom in enumerate(SUITE):
    t0, (grave, notes) = i * 8.0, A[nom]
    poser(t0 - 1, nappe(grave, 10.5), .34, 0, .15); poser(t0 - 1, nappe(grave + 12, 10.5), .16, 0, .4)
    for m in notes: poser(t0 - 1.2, nappe(m, 10.8), .135, 0, .7)
    dense = .55 if i in (0, 1, 8, 9) else .95      # des passages plus clairsemés pour que l'oreille se repose
    for k in range(8):
        if r.random() < dense: poser(t0 + k + r.uniform(-.02, .02), corde(notes[MOTIFS[i % 4][k % 4]] + (12 if k in (3, 6) else 0)), .17 * r.uniform(.7, 1.05), .5 * np.sin(i * 1.7 + k), .9)
    if i % 2: poser(t0 + r.choice([2.5, 4.5, 5.5]), cloche(notes[r.integers(1, 4)] + 24), .032, r.uniform(-.7, .7), 1.4)

# la mer, très loin derrière
t = np.arange(N) / SR; vagues = rond(rond(r.standard_normal((N, 2)), 650), 120, "haut")
sec += vagues * (.030 * (.35 + .65 * np.sin(np.pi * 14 * t / BOUCLE) ** 2))[:, None]

d = int(SR * 5.5); imp = r.standard_normal((d, 2)) * np.exp(-np.arange(d) / SR * 1.25)[:, None] * np.minimum(1, np.arange(d) / (SR * .03))[:, None]
q = np.zeros((N, 2)); q[:d] = imp; q = rond(rond(q, 3200), 180, "haut"); q /= np.sqrt((q ** 2).sum(0))
rev = np.fft.irfft(np.fft.rfft(envoi, axis=0) * np.fft.rfft(q, axis=0), N, axis=0)
mix = rond(rond(sec + rev * .60, 7000), 32, "haut"); mix *= .105 / np.sqrt((mix ** 2).mean()); mix = np.tanh(mix * 1.1) / 1.1

print("couture : saut %.5f, saut ordinaire %.5f" % (np.abs(mix[0] - mix[-1]).max(), np.abs(np.diff(mix, axis=0)).max()))
n8 = [20 * np.log10(np.sqrt((mix[k * 8 * SR:(k + 1) * 8 * SR] ** 2).mean())) for k in range(16)]; print("niveaux", " ".join("%.0f" % v for v in n8), "crête %.2f" % np.abs(mix).max())
m = MARGE * SR; plein = np.concatenate([mix[-m:], mix, mix[:m]])
with tempfile.TemporaryDirectory() as td:
    w = pathlib.Path(td) / "m.wav"; wavfile.write(w, SR, (np.clip(plein, -1, 1) * 32767).astype(np.int16))
    subprocess.run(["afconvert", str(w), str(pathlib.Path(__file__).resolve().parent.parent / "interface" / "musique.m4a"), "-f", "m4af", "-d", "aac", "-b", "128000", "-q", "127"], check=True)

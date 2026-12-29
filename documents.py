"""
DOCUMENTS — Deux rapports PDF de 8 pages, prêts à être remis
============================================================

  - Analyse complète d'une action : synthèse, entreprise, solidité, valorisation, puis quatre pages de risque
  - Fiche risque détaillée : une action, le portefeuille ou le fonds d'exemple

Chaque page est une fonction qui renvoie une liste d'éléments. Elle est ajustée pour tenir exactement
sur une page : le document fait 8 pages (7 pour une banque ou une assurance, sans page « solidité »). Les titres énoncent le résultat, pas le sujet.
Deux thèmes : sombre (comme l'application) et clair (pour l'impression), graphiques compris.
"""

import io
import re
from datetime import date
from pathlib import Path

import matplotlib
import numpy as np
import pandas as pd
from matplotlib.dates import DateFormatter
from matplotlib.figure import Figure
from matplotlib.ticker import MaxNLocator
from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import BaseDocTemplate, Frame, Image, KeepInFrame, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle
from scipy import stats

import chemins
import risque
from note_analyse import _f, md, nb, pc

LARGEUR, HAUTEUR = A4
MARGE = 44
L = LARGEUR - 2 * MARGE                    # largeur utile
H = HAUTEUR - 56 - 50                      # hauteur utile (en-tête et pied de page déduits)
THEMES = {
    "sombre": {"fond": "#060B0E", "carte": "#0B1418", "texte": "#E9EDE6", "doux": "#9DB2B8", "bord": "#1C2C33", "or": "#DCC68A",
               "bleu": "#5B9BE0", "vert": "#46B881", "rouge": "#EE6A5F", "orange": "#D98A3D"},
    "clair": {"fond": "#FFFFFF", "carte": "#EDF3F4", "texte": "#12303D", "doux": "#4B6670", "bord": "#BFD0D4", "or": "#8A6A1E",
              "bleu": "#2B5EB5", "vert": "#12805A", "rouge": "#C23B2E", "orange": "#B4621A"},
}
MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


# ---------------------------------------------------------------------------
# 1. Mise en forme
# ---------------------------------------------------------------------------
def P(x, d=1, signe=False):
    x = _f(x)
    return pc(0.0 if x is not None and round(x * 100, d) == 0 else x, d, signe and x is not None and round(x * 100, d) != 0)


def N(x, d=1):
    x = _f(x)
    return nb(0.0 if x is not None and round(x, d) == 0 else x, d)


def jour(d) -> str:
    d = pd.Timestamp(d)
    return f"{d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]} {d.year}"


def euros(x) -> str:
    return nb(_f(x), 0) + " €"


def _typo(t) -> str:
    """Espaces insécables dans les nombres et devant les unités, vrai signe moins, apostrophe unique."""
    t = str(t).replace("’", "'")
    t = re.sub(r"(?<=\d) (?=\d{3}(?!\d)|%|€|M€|Md|EUR|USD|milliards|séances?\b|ans?\b)", "\u00a0", t)
    return re.sub(r"(?<=[\s(])-(?=\d)", "−", t)


def _polices():
    if "Doc" in pdfmetrics.getRegisteredFontNames():
        return
    for nom, f in (("Doc", "vigie-texte"), ("Doc-B", "vigie-texte-gras"), ("Titre-B", "vigie-titre")):
        pdfmetrics.registerFont(TTFont(nom, str(chemins.INTERFACE / "tiers" / f"{f}.ttf")))
    chemins.police_graphiques()
    pdfmetrics.registerFontFamily("Doc", normal="Doc", bold="Doc-B", italic="Doc", boldItalic="Doc-B")


class Mise:
    """Styles et blocs réutilisables pour un thème."""

    def __init__(self, theme: str):
        _polices()
        self.c = c = THEMES[theme]
        s = lambda nom, **k: ParagraphStyle(nom, **{"fontName": "Doc", "fontSize": 8.6, "leading": 12.6, "textColor": HexColor(c["texte"]), **k})
        self.s = {"t": s("t", spaceAfter=5), "h1": s("h1", fontName="Titre-B", fontSize=16.5, leading=21, spaceAfter=7),
                  "h2": s("h2", fontName="Titre-B", fontSize=10.8, leading=14, spaceBefore=9, spaceAfter=4, textColor=HexColor(c["or"])),
                  "n": s("n", fontSize=7, leading=9.6, textColor=HexColor(c["doux"]), spaceAfter=4), "th": s("th", fontSize=7, leading=9, textColor=HexColor(c["doux"])),
                  "td": s("td", fontSize=7.8, leading=10), "k": s("k", fontName="Titre-B", fontSize=14.5, leading=18), "k2": s("k2", fontName="Titre-B", fontSize=9.8, leading=13), "kl": s("kl", fontSize=6.8, leading=9, textColor=HexColor(c["doux"])),
                  "geant": s("geant", fontName="Titre-B", fontSize=25, leading=30, spaceAfter=2), "li": s("li", leftIndent=10, bulletIndent=0, spaceAfter=3)}
        self.s["thr"], self.s["tdr"] = (ParagraphStyle(k + "r", parent=self.s[k], alignment=TA_RIGHT) for k in ("th", "td"))

    def t(self, texte, style="t"):
        return Paragraph(_typo(texte), self.s[style])

    def liste(self, elements):
        return [Paragraph(_typo(x), self.s["li"], bulletText="–") for x in elements]

    def couleur(self, texte, nom):
        return f'<font color="{self.c[nom]}">{texte}</font>'

    def tableau(self, lignes, largeurs=None, total=False, aligne=1):
        """Première ligne = en-têtes. Les colonnes à partir de « aligne » sont alignées à droite."""
        corps = [[self.t(x, ("th" if i == 0 else "td") + ("r" if j >= aligne else "")) for j, x in enumerate(l)] for i, l in enumerate(lignes)]
        larg = [L * w / sum(largeurs) for w in largeurs] if largeurs else [L / len(lignes[0])] * len(lignes[0])
        st = [("LINEBELOW", (0, 0), (-1, -1), 0.4, HexColor(self.c["bord"])), ("LINEBELOW", (0, 0), (-1, 0), 0.8, HexColor(self.c["or"])),
              ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.6), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
              ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4)]
        if total:
            st.append(("BACKGROUND", (0, -1), (-1, -1), HexColor(self.c["carte"])))
        return Table(corps, colWidths=larg, style=TableStyle(st), spaceAfter=6)

    def tuiles(self, donnees):
        """[(libellé, valeur, précision, couleur)]"""
        n = len(donnees)
        cel = [[self.t(l, "kl"), Paragraph(_typo(self.couleur(v, c) if c else v), self.s["k" if len(v) <= 12 else "k2"]), self.t(p, "kl")] for l, v, p, c in donnees]
        return Table([cel], colWidths=[L / n] * n, spaceAfter=8, style=TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), HexColor(self.c["carte"])), ("LINEABOVE", (0, 0), (-1, 0), 1.2, HexColor(self.c["or"])),
            ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEAFTER", (0, 0), (-2, -1), 0.5, HexColor(self.c["bord"])),
            ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 5)]))

    def encadre(self, elements):
        return Table([[elements if isinstance(elements, list) else [elements]]], colWidths=[L], spaceAfter=7, style=TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), HexColor(self.c["carte"])), ("LINEBEFORE", (0, 0), (0, -1), 2.5, HexColor(self.c["or"])),
            ("LEFTPADDING", (0, 0), (-1, -1), 11), ("RIGHTPADDING", (0, 0), (-1, -1), 9), ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))

    # --- Graphiques
    def figure(self, hauteur, n=1, ratios=None, cote=False):
        """n graphiques empilés (ou côte à côte) sur toute la largeur utile. hauteur en points."""
        f = Figure(figsize=(L / 72, hauteur / 72), facecolor=self.c["fond"], layout="constrained")
        g = f.subplots(1, n, squeeze=False, width_ratios=ratios)[0] if cote else f.subplots(n, 1, squeeze=False, sharex=True, height_ratios=ratios)[:, 0]
        for a in g:
            a.set_facecolor(self.c["fond"])
            a.tick_params(colors=self.c["doux"], labelsize=6.8, length=0)
            for b in a.spines.values():
                b.set_visible(False)
            a.grid(axis="y", color=self.c["bord"], lw=0.5)
            a.set_axisbelow(True)
            a.margins(x=0.01)
            a.yaxis.set_major_locator(MaxNLocator(6, steps=[1, 2, 5, 10]))
        return f, list(g)

    def titre_axe(self, a, texte):
        a.set_title(texte, loc="left", fontsize=7.8, color=self.c["texte"], pad=6)

    def legende(self, a, **k):
        leg = a.legend(fontsize=6.6, frameon=False, labelcolor=self.c["texte"], **k)
        return leg

    def pourcents(self, axe, d=0):
        axe.set_major_formatter(lambda v, _: f"{v * 100:.{d}f} %".replace(".", ",").replace("-", "−"))

    def image(self, f):
        b = io.BytesIO()
        f.savefig(b, dpi=190, facecolor=self.c["fond"])
        b.seek(0)
        w, h = f.get_size_inches() * 72
        return Image(b, width=w, height=h)


class _Numerote(canvas.Canvas):
    """Écrit « page x / y » une fois le nombre de pages connu."""

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._pages = []

    def showPage(self):
        self._pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        for i, p in enumerate(self._pages, 1):
            self.__dict__.update(p)
            self.setFont("Doc", 6.8)
            self.setFillColor(HexColor(self._couleur_pied))
            self.drawRightString(LARGEUR - MARGE, 26, f"{i} / {len(self._pages)}")
            super().showPage()
        super().save()


def assembler(pages: list, m: Mise, titre: str, sujet: str) -> bytes:
    def fond(c, _):
        c._couleur_pied = m.c["doux"]
        c.setFillColor(HexColor(m.c["fond"]))
        c.rect(0, 0, LARGEUR, HAUTEUR, stroke=0, fill=1)
        c.setFont("Doc", 6.8)
        c.setFillColor(HexColor(m.c["doux"]))
        c.drawString(MARGE, HAUTEUR - 34, titre.upper())
        c.drawRightString(LARGEUR - MARGE, HAUTEUR - 34, sujet)
        pas, haut = (LARGEUR - 2 * MARGE) / 24, HAUTEUR - 43           # cadre gradué, comme au bord d'une carte marine
        c.setStrokeColor(HexColor(m.c["or"]))
        c.setLineWidth(0.5)
        c.rect(MARGE, haut, 24 * pas, 2.6, stroke=1, fill=0)
        c.setFillColor(HexColor(m.c["or"]))
        for i in range(0, 24, 2):
            c.rect(MARGE + i * pas, haut, pas, 2.6, stroke=0, fill=1)
        c.setFillColor(HexColor(m.c["doux"]))
        c.drawString(MARGE, 26, f"Vigie, {jour(date.today())}. Document pédagogique, ce n'est pas un conseil en investissement.")
    histoire = []
    for i, p in enumerate(pages):
        histoire += ([PageBreak()] if i else []) + [KeepInFrame(L, H - 2, p, mode="shrink", hAlign="LEFT", vAlign="TOP")]
    b = io.BytesIO()
    d = BaseDocTemplate(b, pagesize=A4, title=f"{titre} : {sujet}", author="Analyse Actions")
    d.addPageTemplates(PageTemplate(frames=[Frame(MARGE, 50, L, H, 0, 0, 0, 0)], onPage=fond))
    d.build(histoire, canvasmaker=_Numerote)
    return b.getvalue()


# ---------------------------------------------------------------------------
# 2. Graphiques de risque
# ---------------------------------------------------------------------------
def g_distribution(m, rp, var99, h=180):
    f, (a, b) = m.figure(h, 2, cote=True)
    x, bornes = rp.values, np.linspace(-6, 6, 61) * rp.std()
    a.hist(np.clip(x, bornes[0], bornes[-1]), bins=bornes, density=True, color=m.c["doux"], alpha=0.6)
    z = np.linspace(bornes[0], bornes[-1], 300)
    a.plot(z, stats.norm.pdf(z, x.mean(), x.std()), color=m.c["bleu"], lw=1.4, label="Courbe en cloche")
    a.axvline(-var99, color=m.c["rouge"], lw=1.2, label="VaR 99 % observée")
    a.set_yticks([])
    m.pourcents(a.xaxis)
    a.xaxis.set_major_locator(MaxNLocator(6, steps=[1, 2, 5, 10]))
    m.titre_axe(a, "Rendements quotidiens")
    a.set_ylim(0, a.get_ylim()[1] * 1.22)
    m.legende(a, loc="upper right", ncols=2)
    k = np.arange(2, 7)
    s = x.std()
    obs, att = [np.sum(x < -i * s) for i in k], [len(x) * stats.norm.sf(i) for i in k]
    b.bar(k - 0.2, obs, 0.36, color=m.c["or"], label="Observées")
    b.bar(k + 0.2, np.maximum(att, 0.05), 0.36, color=m.c["bleu"], label="Prévues par la courbe en cloche")
    b.set_yscale("log")
    b.set_ylim(0.05, max(obs + att) * 4)
    for i, o, t in zip(k, obs, att):
        b.text(i - 0.2, max(o, 0.05) * 1.15, str(o), ha="center", fontsize=6.4, color=m.c["texte"])
        b.text(i + 0.2, max(t, 0.05) * 1.15, N(t, 0) if t >= 1 else "< 1", ha="center", fontsize=6.4, color=m.c["texte"])
    b.set_xticks(k, [f"{i} σ" for i in k])
    b.yaxis.set_major_formatter(lambda v, _: f"{v:g}".replace(".", ","))
    m.titre_axe(b, "Séances de baisse au-delà de chaque seuil")
    m.legende(b, loc="upper right")
    return m.image(f)


def g_limites(m, R, debut=None, fin=None, h=190, titre=""):
    S, cle = R["serie"], R["recommandation"]["cle"]
    i = pd.to_datetime(S["dates"])
    r, hist, mod = (pd.Series(S[k], i).loc[debut:fin] for k in ("r", "historique", cle if cle != "historique" else "garch"))
    nom = risque.MODELES[cle if cle != "historique" else "garch"]
    f, (a,) = m.figure(h)
    if len(r) < 400:
        a.bar(r.index, r, width=0.9, color=m.c["doux"], alpha=0.6)
    else:
        a.vlines(r.index, np.minimum(r, 0), np.maximum(r, 0), color=m.c["doux"], lw=0.35, alpha=0.8)
    dit = lambda n: f"{n} dépassement{'s' if n > 1 else ''}"
    a.plot(hist.index, -hist, color=m.c["bleu"], lw=1.3, label=f"Limite historique ({dit(int((r < -hist).sum()))})")
    a.plot(mod.index, -mod, color=m.c["or"], lw=1.3, label=f"Limite {nom} ({dit(int((r < -mod).sum()))})")
    dep = r[r < -mod]
    a.scatter(dep.index, dep, s=11, color=m.c["rouge"], zorder=4, label=f"Perte au-delà de la limite {nom}")
    m.pourcents(a.yaxis)
    if len(r) < 1000:
        a.xaxis.set_major_formatter(DateFormatter("%m/%Y"))
    if titre:
        m.titre_axe(a, titre)
    f.legend(loc="outside lower left", ncols=3, fontsize=6.6, frameon=False, labelcolor=m.c["texte"])
    return m.image(f)


def g_volatilite(m, E, h=170):
    v, i = E["vol"], E["vol_info"]
    f, (a,) = m.figure(h)
    a.plot(v.index, v, color=m.c["or"], lw=1.1)
    a.axhline(i["mediane"], color=m.c["bleu"], lw=1, ls="--")
    a.annotate(f"médiane {P(i['mediane'], 0)}", (v.index[0], i["mediane"]), xytext=(2, 4), textcoords="offset points", fontsize=6.6, color=m.c["texte"])
    a.annotate(f"{jour(i['max_date'])} : {P(i['max'], 0)}", (i["max_date"], i["max"]), xytext=(6, -4), textcoords="offset points", fontsize=6.6, color=m.c["texte"])
    a.set_ylim(0)
    m.pourcents(a.yaxis)
    m.titre_axe(a, "Volatilité annualisée, estimée chaque jour (EWMA)")
    return m.image(f)


def g_replis(m, E, h=130):
    f, (a,) = m.figure(h)
    d = E["repli"]
    a.fill_between(d.index, d, 0, color=m.c["rouge"], alpha=0.35, lw=0)
    a.plot(d.index, d, color=m.c["rouge"], lw=0.8)
    m.pourcents(a.yaxis)
    m.titre_axe(a, "Distance au dernier plus haut")
    return m.image(f)


def _barres(m, noms, valeurs, h, titre, couleurs=None, d=0):
    f, (a,) = m.figure(h)
    a.grid(False)
    y = np.arange(len(noms))[::-1]
    a.barh(y, valeurs, 0.55, color=couleurs or [m.c["rouge"] if v < 0 else m.c["vert"] for v in valeurs])
    a.axvline(0, color=m.c["doux"], lw=0.6)
    e = max(abs(v) for v in valeurs) or 1
    for i, v in zip(y, valeurs):
        a.text(v + (e * 0.015 if v >= 0 else -e * 0.015), i, P(v, d, True), va="center", ha="left" if v >= 0 else "right", fontsize=7, color=m.c["texte"])
    a.set_yticks(y, noms, color=m.c["texte"])
    a.set_xticks([])
    a.set_xlim(min(0, min(valeurs)) * 1.18 - e * 0.02, max(0, max(valeurs)) * 1.18 + e * 0.02)
    m.titre_axe(a, titre)
    return m.image(f)


def g_contributions(m, R, h):
    c = R["contributions"]
    f, (a,) = m.figure(h)
    a.grid(False)
    y = np.arange(len(c))[::-1]
    a.barh(y + 0.19, [x["poids"] for x in c], 0.34, color=m.c["doux"], alpha=0.7, label="Poids dans le portefeuille")
    a.barh(y - 0.19, [x["part_risque"] for x in c], 0.34, color=m.c["or"], label="Part des pertes les 2,5 % pires jours")
    for i, x in zip(y, c):
        a.text(max(x["poids"], 0) + 0.003, i + 0.19, P(x["poids"], 0), va="center", fontsize=6.4, color=m.c["texte"])
        a.text(max(x["part_risque"], 0) + 0.003, i - 0.19, P(x["part_risque"], 0), va="center", fontsize=6.4, color=m.c["texte"])
    a.axvline(0, color=m.c["doux"], lw=0.6)
    a.set_yticks(y, [_court(x["nom"], 30) for x in c], color=m.c["texte"])
    a.set_xticks([])
    f.legend(loc="outside lower left", ncols=2, fontsize=6.6, frameon=False, labelcolor=m.c["texte"])
    return m.image(f)


def _court(nom, n):
    nom = nom.split(" (")[0]
    return nom if len(nom) <= n else nom[:n - 1].rstrip() + "…"


def g_correlations(m, E, noms, h=190):
    c = E["corr"]
    mats = [("En temps normal", c["normale"])] + ([("Pendant les crises", c["crise"])] if c["crise"] is not None else [])
    f, axes = m.figure(h, len(mats), cote=True)
    cmap = matplotlib.colors.LinearSegmentedColormap.from_list("c", [m.c["bleu"], m.c["carte"], m.c["or"]])
    lab = [_court(noms[t], 14) for t in c["normale"].columns]
    for k, (a, (t, mat)) in enumerate(zip(axes, mats)):
        a.grid(False)
        a.imshow(mat, cmap=cmap, vmin=-1, vmax=1, aspect="auto")
        n = len(mat)
        if n <= 12:
            for i in range(n):
                for j in range(n):
                    if i != j:
                        a.text(j, i, N(mat.iloc[i, j], 1), ha="center", va="center", fontsize=5.6, color=m.c["texte"])
        a.set_xticks(range(n), lab, rotation=55, ha="right", fontsize=5.8)
        a.set_yticks(range(n), lab if k == 0 else [""] * n, fontsize=5.8)
        m.titre_axe(a, t)
    return m.image(f)


# ---------------------------------------------------------------------------
# 3. Pages de risque (communes aux deux documents)
# ---------------------------------------------------------------------------
def _modele(R):
    return next(c for c in R["controles"] if c["cle"] == R["recommandation"]["cle"])


def _capital(R, E):
    return "Pour 10 000 € investis" if E["seul"] else f"Pour {euros(R['total'])}"


def bloc_tuiles_risque(m, R, E):
    c = _modele(R)
    regime = "calme" if E["vol_info"]["rang"] < 0.25 else "normal" if E["vol_info"]["rang"] < 0.75 else "agité" if E["vol_info"]["rang"] < 0.95 else "crise"
    return m.tuiles([
        ("VaR 99 % à un jour", P(c["var_demain"], 1), f"{euros(c['var_demain'] * R['total'])} {'pour 10 000 €' if E['seul'] else ''}", "rouge"),
        ("Pire baisse rejouée", P(E["episodes"][0]["perte"], 0), f"du {jour(E['episodes'][0]['debut'])} au {jour(E['episodes'][0]['creux'])}", "rouge"),
        ("Volatilité actuelle", P(E["vol_info"]["actuelle"], 0), f"régime {regime}, médiane {P(E['vol_info']['mediane'], 0)}", None),
        ("Classe de risque", f"{E['classe']} sur 7", "échelle PRIIPs, d'après la volatilité", "or")])


def p_pertes(m, R, E):
    f, c = E["forme"], _modele(R)
    fois = f["extremes"] / max(f["extremes_normale"], 1e-9)
    h20 = next(x for x in E["horizons"] if x["jours"] == 20)
    ecart = h20["observee"] / h20["racine"] - 1
    return [
        m.t(f"Un jour sur cent, la perte dépasse {P(c['var_demain'], 1)}", "h1"),
        m.t(f"C'est la <b>VaR à 99 %</b> prévue pour la prochaine séance par le modèle retenu ({c['nom']}). {_capital(R, E)}, elle représente {euros(c['var_demain'] * R['total'])}. "
            f"La VaR ne dit rien de ce qui se passe au-delà : l'<b>expected shortfall</b> (perte moyenne des 2,5 % pires jours) est de {P(c['es_demain'], 1)}."),
        m.t("Les krachs sont bien plus fréquents que ne le prévoit la courbe en cloche" if fois > 3 else "La distribution des pertes", "h2"),
        g_distribution(m, E["_rp"], -E["_rp"].quantile(0.01)),
        m.t(f"Sur {N(f['jours'], 0)} séances, {f['extremes']} ont dépassé quatre écarts-types, à la hausse ou à la baisse. Avec une courbe en cloche, on en attendrait {N(f['extremes_normale'], 1)}. "
            f"L'excès de kurtosis de {N(f['kurt'], 1)} (0 pour une courbe en cloche) mesure cette épaisseur des queues. L'asymétrie de {N(f['skew'], 2)} "
            + ("indique que les grosses baisses sont plus marquées que les grosses hausses." if f["skew"] < -0.2 else "montre que hausses et baisses extrêmes ont une ampleur comparable." if f["skew"] < 0.2 else "indique que les grosses hausses sont plus marquées que les grosses baisses.")
            + f" La pire séance, le {jour(f['pire_date'])}, a coûté {P(-f['pire'], 1)}."),
        m.t("Perte selon la probabilité et la durée", "h2"),
        m.t(f"Ces chiffres décrivent <b>tout l'historique</b>, crises comprises. La prévision de {P(c['var_demain'], 1)} en haut de page tient compte de la volatilité du moment"
            + (", plus basse que dans les pires périodes." if c["var_demain"] < E["seuils"][2]["var"] else ", plus haute que la moyenne.")),
        m.tableau([["Un jour sur…", "Niveau", "VaR observée", "Expected shortfall", "En euros (VaR)"]] +
                  [[f"{N(1 / (1 - s['niveau']), 0)}", P(s["niveau"], 1), P(s["var"], 2), P(s["es"], 2), euros(s["var"] * R["total"])] for s in E["seuils"]]),
        m.tableau([["Durée de détention", "VaR 99 % par la règle √t", "VaR 99 % observée", "Pire perte observée"]] +
                  [[f"{x['jours']} séance{'s' if x['jours'] > 1 else ''}", P(x["racine"], 1), P(x["observee"], 1), P(x["pire"], 1)] for x in E["horizons"]]),
        m.t(f"La règle √t multiplie la VaR d'un jour par la racine du nombre de jours. À 20 séances, elle part de la volatilité actuelle et donne {P(h20['racine'], 1)}, contre {P(h20['observee'], 1)} observés sur tout l'historique : "
            + ("elle sous-estime la perte possible si une période agitée revient." if ecart > 0.1 else "elle surestime un peu la perte." if ecart < -0.1 else "les deux mesures concordent.")
            + " Les pertes observées se chevauchent d'un jour à l'autre : elles contiennent moins d'information que leur nombre ne le suggère.", "n")]


def p_volatilite(m, R, E):
    v, g = E["vol_info"], R["garch"]
    dv = v["demi_vie"]
    return [
        m.t(f"La volatilité est {'plus basse' if v['rang'] < 0.4 else 'plus haute' if v['rang'] > 0.6 else 'proche de la normale, au niveau médian' } {'que d’habitude' if not 0.4 <= v['rang'] <= 0.6 else ''}".strip(), "h1"),
        m.t(f"Elle atteint {P(v['actuelle'], 0)} par an, contre {P(v['mediane'], 0)} en temps normal. Elle a été plus faible qu'aujourd'hui {P(v['rang'], 0)} du temps depuis {E['vol'].index[0].year}."),
        g_volatilite(m, E, 205),
        m.t("Le calme et l'agitation arrivent par périodes", "h2"),
        m.t(f"Une journée agitée est souvent suivie d'une autre. Le modèle GARCH chiffre cette mémoire : " + (f"après un choc, la moitié de l'excès de volatilité a disparu au bout de <b>{N(dv, 0)} séances</b> environ. " if dv else "un choc ne s'efface presque pas. ")
            + "C'est pour cela qu'une VaR qui donne le même poids à tous les jours réagit trop tard."),
        m.tableau([["Paramètre du GARCH(1,1)", "Valeur", "Ce qu'il mesure"],
                   ["Réaction aux chocs (α)", N(g["alpha"], 3), "Part du dernier choc qui passe dans la volatilité du lendemain"],
                   ["Mémoire (β)", N(g["beta"], 3), "Part de la volatilité d'hier qui se prolonge"],
                   ["Persistance (α + β)", N(g["alpha"] + g["beta"], 3), "Proche de 1 : les périodes agitées durent"],
                   ["Degrés de liberté (ν)", N(g["nu"], 1), "Sous 10 : chocs extrêmes nettement plus fréquents que la courbe en cloche"]], [3, 1, 6], aligne=9),
        m.t("Les plus fortes baisses, et le temps pour s'en remettre", "h2"),
        g_replis(m, E, 125),
        _tableau_episodes(m, E)]


def _tableau_episodes(m, E, n=5):
    return m.tableau([["Plus haut", "Plus bas", "Baisse", "Durée de la baisse", "Retour au plus haut"]] +
                     [[jour(e["debut"]), jour(e["creux"]), P(e["perte"], 1), f"{N(e['jours_baisse'], 0)} jours",
                       f"{jour(e['retour'])} ({N(e['jours_total'] / 365.25, 1)} an{'s' if e['jours_total'] >= 731 else ''})" if e["retour"] is not None else "pas encore"] for e in E["episodes"][:n]], [2, 2, 1.2, 1.8, 3])


def p_modeles(m, R, E, court=False):
    rec, ctrl = R["recommandation"], R["controles"]
    h, c = ctrl[0], _modele(R)
    mauvais_hist = not (h["ok_nombre"] and h["ok_grappes"])
    titre = "Trop peu de recul pour départager les modèles" if h["jours"] < 1000 else "La VaR historique ne passe pas le contrôle" if mauvais_hist else "La VaR historique passe le contrôle" if rec["valide"] else "Aucun modèle ne passe le contrôle"
    crises = [k["nom"][-4:] for k in h["crises"]]
    oui = lambda b: m.couleur("réussi" if b else "échoué", "vert" if b else "rouge")
    t = m.tableau([["Modèle", "Dépassements", "Nombre", "Grappes"] + crises + ["Pire période"]] +
                  [[f"<b>{x['nom']}</b>" if x["cle"] == rec["cle"] else x["nom"], f"{x['depassements']} / {N(x['attendus'], 0)}", oui(x["ok_nombre"]), oui(x["ok_grappes"])]
                   + ["—" if k["depassements"] is None else str(k["depassements"]) for k in x["crises"]] + [m.couleur(f"{x['pire_annee']} ({x['feu_pire']})", {"vert": "vert", "orange": "orange", "rouge": "rouge"}[x["feu_pire"]])] for x in ctrl]
                  + [["Attendus", N(h["attendus"], 0), "", ""] + ["—" if k["attendus"] is None else N(k["attendus"], 1) for k in h["crises"]] + ["2,5"]],
                  [3, 1.9, 1.2, 1.2] + [0.8] * 4 + [1.9], total=True)
    res = [m.t(titre, "h1"),
           m.t(f"Un modèle de risque n'a de valeur que s'il se trompe aussi souvent qu'il l'annonce. Six modèles de VaR à 99 % ont été rejoués sur <b>{N(h['jours'], 0)} séances</b>, du {jour(R['debut'])} au {jour(R['fin'])}, chacun avec les seules données connues la veille."),
           t,
           m.t("Nombre : test de Kupiec, le total de dépassements est-il compatible avec 1 % ? Grappes : test de Christoffersen, les dépassements se suivent-ils ? Seuil de 5 %. Colonnes par année : dépassements pendant chaque crise. "
               "Pire période : maximum sur 250 séances, avec le feu de Bâle (vert jusqu'à 4, orange de 5 à 9, rouge ensuite). Modèle retenu en gras.", "n"),
           m.encadre([m.t((f"<b>Modèle retenu : {c['nom']}.</b> {c['depassements']} dépassements pour {N(c['attendus'], 0)} attendus. Règle fixée d'avance : parmi les modèles qui réussissent les deux tests, celui dont l'erreur de prévision est la plus faible."
                           if rec["valide"] else f"<b>Aucun modèle ne réussit les deux tests.</b> {c['nom']} a l'erreur de prévision la plus faible, mais ses chiffres sont à prendre avec prudence.")
                          + (f" La VaR historique est rejetée{' : ses dépassements arrivent en grappes, donc au pire moment' if not h['ok_grappes'] else ''}." if mauvais_hist else "")
                          + (f" <b>Attention : {N(h['jours'], 0)} séances, c'est peu.</b> Un mauvais modèle peut réussir par chance." if h["jours"] < 1000 else ""))]),
           m.t("Les pertes quotidiennes face aux limites prévues la veille", "h2"), g_limites(m, R, h=235 if not court else 180)]
    if court:
        return res + _zoom(m, R, E, 140)
    return res + [m.t("Les six modèles en une phrase", "h2")] + m.liste([
        "<b>Historique</b> : reprend les pires jours des deux dernières années. Un krach n'y pèse qu'une fois arrivé.",
        "<b>Normale</b> : suppose une courbe en cloche. Sous-estime les krachs.",
        "<b>EWMA</b> : donne plus de poids aux jours récents, mais garde la courbe en cloche.",
        "<b>GARCH (Student)</b> : la volatilité change chaque jour, et les chocs peuvent être violents.",
        "<b>Historique filtrée</b> : vrais chocs du passé, remis à l'échelle de la volatilité du jour.",
        "<b>Valeurs extrêmes</b> : modélise uniquement la queue de la distribution, là où sont les krachs."])


def _zoom(m, R, E, h):
    S = pd.Series(R["serie"]["r"], pd.to_datetime(R["serie"]["dates"]))
    k = S.index.get_loc(S.idxmin())
    a, b = S.index[max(0, k - 45)], S.index[min(len(S) - 1, k + 75)]
    return [m.t(f"Zoom sur la pire séance testée, le {jour(S.idxmin())} ({P(S.min(), 1)})", "h2"), g_limites(m, R, a, b, h)]


def p_crises(m, R, E):
    c = _modele(R)
    couvertes = [(k, x) for k, x in zip(R["controles"][0]["crises"], c["crises"]) if k["depassements"] is not None]
    res = [m.t("Ce qui s'est passé quand tout a lâché", "h1"),
           m.t("Les crises sont le seul examen qui compte pour un modèle de risque : c'est là que les pertes se concentrent et que les prévisions décrochent.")] + _zoom(m, R, E, 225)
    if couvertes:
        res += [m.t("Le modèle retenu face à la VaR historique, crise par crise", "h2"),
                m.tableau([["Crise", "Dépassements attendus", "VaR historique", c["nom"]]] + [[k["nom"], N(k["attendus"], 1), str(k["depassements"]), str(x["depassements"])] for k, x in couvertes], [4, 2, 2, 2])]
        th, tm, ta = sum(k["depassements"] for k, _ in couvertes), sum(x["depassements"] for _, x in couvertes), sum(k["attendus"] for k, _ in couvertes)
        res.append(m.t(f"Sur ces crises réunies, la VaR historique a été dépassée <b>{th} fois</b> et le modèle {c['nom']} <b>{tm} fois</b>, pour {N(ta, 0)} attendues. "
                       + ("Même le meilleur modèle se laisse surprendre au début d'une crise : il faut des stress tests en complément." if tm > ta * 1.2 else "Le modèle retenu a tenu ses promesses pendant ces périodes.")))
    else:
        res.append(m.encadre(m.t("<b>Aucune des grandes crises de référence n'est couverte</b> par l'historique disponible. Le modèle n'a donc jamais été mis à l'épreuve sur un krach majeur.")))
    pires = R["pires_jours"][:8]
    S = R["serie"]
    rang = {d: i for i, d in enumerate(S["dates"])}
    return res + [m.t("Les huit pires séances", "h2"),
                  m.tableau([["Date", "Perte", "Limite historique la veille", f"Limite {c['nom']} la veille", "Perte en euros"]] +
                            [[jour(x["date"]), P(x["perte"], 1), P(-S["historique"][rang[x["date"]]], 1), P(-S[c["cle"]][rang[x["date"]]], 1), euros(x["perte"] * R["total"])] for x in pires], [2, 1.2, 2.2, 2.8, 1.8])]


def p_stress(m, R, E, court=False):
    st, g = R["stress"], E["grille"]
    pire = min(st, key=lambda s: s["perte"]) if st else None
    res = [m.t(f"Une crise comme celle de {pire['debut'][:4]} coûterait {P(-pire['perte'], 0)}" if pire else "Tests de résistance", "h1"),
           m.t("Un stress test ne demande pas si une crise est probable, mais ce qu'elle coûterait. Chaque épisode est rejoué entre le plus haut et le plus bas des marchés, sur " + ("l'action." if E["seul"] else "le portefeuille d'aujourd'hui."))]
    if st:
        res.append(_barres(m, [s["nom"] for s in st], [s["perte"] for s in st], 40 + 24 * len(st), "Perte pendant chaque crise"))
        if E["seul"]:
            res.append(m.tableau([["Crise", "Période", "Variation", _capital(R, E)]] + [[s["nom"], f"{jour(s['debut'])} au {jour(s['fin'])}", P(s["perte"], 1, True), euros(s["perte"] * R["total"])] for s in st], [3, 4, 1.3, 2.2]))
        else:
            res.append(m.tableau([["Crise", "Période", "Perte en euros", "Ligne la plus touchée"]] + [[s["nom"], f"{jour(s['debut'])} au {jour(s['fin'])}", euros(s["perte"] * R["total"]), f"{s['pire']['nom']} ({P(s['pire']['variation'], 0, True)})"] for s in st], [3, 3.6, 2, 3.4]))
        est = [s for s in st if s["estimes"]]
        if est:
            res.append(m.t("Estimé avec le bêta et l'indice de référence, faute de cotation à l'époque : " + " ; ".join(f"{s['nom']} ({', '.join(s['estimes'])})" for s in est) + ".", "n"))
    if pire and not E["seul"]:
        l = [x for x in pire["lignes"] if x["nom"] not in pire["estimes"]][:12]
        res += [m.t(f"Qui aurait perdu de l'argent en {pire['debut'][:4]} ?", "h2"),
                _barres(m, [f"{_court(x['nom'], 26)}  {P(x['variation'], 0, True)}" for x in l], [x["effet"] for x in l], 26 + 14.5 * len(l), "Effet sur le portefeuille, en points. À côté du nom : la variation du titre", d=1)]
    lib = [("aucun" if x == 0 else P(x, 0, True)) for x in g["autres"]]
    res += [m.t("Grille de scénarios : choc de marché et " + ("choc propre à l'entreprise" if E["seul"] else "variation du dollar"), "h2"),
            m.tableau([["Marchés actions"] + [("Choc propre : " if E["seul"] else "Dollar : ") + (x if x != "aucun" or E["seul"] else "stable") for x in lib]] +
                      [[P(k, 0, True)] + [m.couleur(P(v, 0, True), "rouge" if v < -0.2 else "orange" if v < 0 else "vert") for v in l] for k, l in zip(g["marches"], g["valeurs"])]),
            m.t(("L'action suit l'indice de sa place selon son bêta, puis subit un choc qui lui est propre (avertissement sur résultats, procès, perte d'un client)."
                 if E["seul"] else "Chaque ligne suit l'indice de sa place selon son bêta. Les obligations et l'or réagissent donc peu ici, alors qu'une vraie crise peut les faire bouger dans les deux sens.")
                + " Calcul linéaire : dans un krach, les bêtas montent et la perte réelle peut être plus forte.", "n")]
    if court:
        res += [m.t("Les plus fortes baisses, et le temps pour s'en remettre", "h2"), g_replis(m, E, 120), _tableau_episodes(m, E, 4)]
    return res


def p_opcvm(m, R):
    o = R["opcvm"]
    return m.encadre(m.t(f"<b>Limite d'un fonds européen (OPCVM).</b> La VaR 99 % à 20 jours doit rester sous 20 % de l'actif. {'Pour un fonds qui ne détiendrait que cette action' if R['nb'] == 1 else 'Ici'} : <b>{P(o['var_20j'], 1)}</b>, soit {P(o['utilisation'], 0)} de la limite. "
                         + ("La limite serait dépassée : un fonds devrait réduire ses positions." if o["utilisation"] > 1 else "Zone d'alerte : beaucoup de gérants se fixent un seuil interne plus bas." if o["utilisation"] > 0.75 else "La marge est confortable.")))


def bloc_marche(m, R, E):
    k = E["marche"]
    return [m.tuiles([("Part expliquée par le marché mondial", P(k["r2"], 0), "R² sur 5 ans, par semaine", None), ("Part non expliquée", P(1 - k["r2"], 0), "secteur, style et entreprise", "or"),
                      ("Bêta mondial", N(k["beta"], 2), "sensibilité au MSCI World, en euros", None)])]


def bloc_liquidite(m, R, E):
    if not E["liquidite"]:
        return [m.t("Volumes d'échange indisponibles.", "n")]
    l = E["liquidite"]
    j = lambda x: "—" if x is None else "moins d'un jour" if x < 1 else f"{N(x, 1)} jours"
    if E["seul"]:
        v = l[0]["volume"]
        q = [10_000, 1_000_000, 10_000_000, 100_000_000]
        return [m.t(f"Il s'échange environ {md(v) if v > 1e9 else N(v / 1e6, 0 if v > 1e7 else 1) + ' M'}€ de titres par jour. Temps pour vendre sans dépasser 20 % des échanges :"),
                m.tableau([["Position à vendre"] + [euros(x) for x in q], ["Durée estimée"] + [j(x / (risque.PART_VOLUME * v)) for x in q]])]
    return [m.tableau([["Ligne", "Montant", "Échanges par jour", "Temps pour vendre"]] + [[x["nom"], euros(x["montant"]), f"{N(x['volume'] / 1e6, 0 if x['volume'] > 1e7 else 1)} M€", j(x["jours"])] for x in l[:6]], [4, 2, 2, 2])]


def p_sources(m, R, E, noms, facteurs=None):
    c, k = R["contributions"][0], E["marche"]
    if E["seul"]:
        res = [m.t(f"{P(1 - k['r2'], 0)} des variations ne viennent pas du marché mondial", "h1"),
               m.t("Le risque d'une action a deux parts. Celle du <b>marché</b> se couvre avec un indice. Le reste vient du <b>secteur</b>, du <b>style</b> et de l'<b>entreprise</b> elle-même (résultats, direction, procès) : il se réduit surtout en diversifiant.")] + bloc_marche(m, R, E)
        if facteurs and facteurs.get("applicable"):
            res += [m.t("À quels styles de gestion l'action est-elle exposée ?", "h2"), g_facteurs(m, facteurs, 165), m.t(facteurs["profil"] + f" Les six facteurs expliquent {P(facteurs['r2'], 0)} des variations quotidiennes, contre {P(facteurs['r2_capm'], 0)} pour le marché seul.")]
    else:
        x = E["corr"]
        res = [m.t(f"{c['nom'].split(' (')[0]} pèse {P(c['part_risque'], 0)} des pertes pour {P(c['poids'], 0)} du portefeuille", "h1"),
               m.t("Le poids d'une ligne ne dit pas son risque. Cette décomposition regarde qui perd de l'argent les 2,5 % pires jours, quand la diversification compte vraiment."),
               g_contributions(m, R, 40 + 17 * len(R["contributions"])), m.t("La diversification protège moins en crise" if x["moy_crise"] is not None and x["moy_crise"] > x["moy_normale"] + 0.05 else "Comment les lignes évoluent ensemble", "h2"),
               g_correlations(m, E, noms), m.t(f"Corrélation moyenne entre les lignes : <b>{N(x['moy_normale'], 2)}</b> en temps normal" + (f", <b>{N(x['moy_crise'], 2)}</b> pendant les crises de 2008, 2011, 2020 et 2022 (quand l'historique les couvre)." if x["moy_crise"] is not None else ".")
                                                + " Rendements hebdomadaires, pour neutraliser le décalage d'horaires entre l'Europe et les États-Unis.")] + bloc_marche(m, R, E)
    return res + [m.t("Risque de liquidité : combien de temps pour tout vendre ?", "h2")] + bloc_liquidite(m, R, E)


def g_facteurs(m, F, h):
    f, (a,) = m.figure(h)
    a.grid(False)
    c = F["charges"]
    y = np.arange(len(c))[::-1]
    a.barh(y, [x["beta"] for x in c], 0.5, xerr=[x["ic"] for x in c], color=[m.c["or"] if x["significatif"] else m.c["bord"] for x in c], ecolor=m.c["doux"], error_kw={"lw": 0.8, "capsize": 2})
    a.axvline(0, color=m.c["doux"], lw=0.6)
    a.set_yticks(y, [x["nom"] for x in c], color=m.c["texte"])
    a.xaxis.set_major_formatter(lambda v, _: f"{v:g}".replace(".", ",").replace("-", "−"))
    m.titre_axe(a, "Exposition à chaque facteur (en or : significative ; trait : intervalle à 95 %)")
    return m.image(f)


def limites(R, E):
    res = ["Le passé est rejoué " + ("sur l'action seule." if E["seul"] else "avec les poids d'aujourd'hui, comme si le portefeuille n'avait jamais changé."),
           f"Historique depuis le {jour(R['debut_donnees'])}" + ("." if E["seul"] else f", limité par la ligne cotée le plus récemment ({R['limitante']})."),
           "La VaR à 20 jours utilise la règle √t, admise par le régulateur mais fausse quand les pertes s'enchaînent.",
           "Les tests statistiques détectent un mauvais modèle, ils ne prouvent pas qu'un modèle est bon. La prochaine crise peut ne ressembler à aucune autre.",
           "Cours de Yahoo Finance, gratuits et non garantis. Un document destiné à un tiers doit être vérifié avec une source officielle."]
    if not E["seul"]:
        res.insert(3, f"Wall Street ferme après l'Europe, ce qui brouille le risque quotidien : volatilité de {P(R['vol_quotidienne'], 1)} mesurée par jour, {P(R['vol_hebdo'], 1)} par semaine.")
    return res


def p_methode(m, R, E):
    return [m.t("Méthode, limites et vocabulaire", "h1"), m.t("Comment les chiffres sont obtenus", "h2")] + m.liste([
        "<b>Rendements</b> : variations quotidiennes, dividendes réinvestis, converties en euros au taux du jour.",
        f"<b>Prévision</b> : chaque limite est calculée la veille. Fenêtre de {risque.FENETRE} séances ; GARCH et valeurs extrêmes ré-estimés tous les mois sur {N(risque.FENETRE_GARCH, 0)} séances au plus.",
        "<b>Choix du modèle</b> : tests de Kupiec et de Christoffersen à 5 %, puis erreur de prévision la plus faible (pinball loss). Règle fixée avant de voir les résultats.",
        "<b>Stress tests</b> : variation réelle de chaque ligne entre deux dates fixées. À défaut de cotation, bêta de la ligne multiplié par la variation de son indice.",
        "<b>Contributions</b> : décomposition d'Euler de l'expected shortfall historique à 97,5 %.",
        f"<b>Liquidité</b> : volume médian des 60 dernières séances, vente limitée à {P(risque.PART_VOLUME, 0)} des échanges."]) + [
        m.t("Ce que ce document ne dit pas", "h2")] + m.liste(limites(R, E)) + [
        m.t("Vocabulaire", "h2"),
        m.tableau([["Terme", "Définition"],
                   ["VaR 99 % à un jour", "Perte qui ne devrait être dépassée qu'un jour sur cent."],
                   ["Expected shortfall (ES)", "Perte moyenne des pires jours. Répond à la question que la VaR laisse ouverte : et quand ça se passe mal ?"],
                   ["Dépassement", "Jour où la perte réelle a été plus forte que la VaR prévue la veille."],
                   ["Feux de Bâle", "Règle des régulateurs bancaires : trop de dépassements sur 250 jours, et la banque doit détenir plus de fonds propres."],
                   ["Stress test", "Calcul de la perte dans un scénario précis, sans se demander s'il est probable."],
                   ["GARCH", "Modèle où la volatilité de demain dépend du choc et de la volatilité d'aujourd'hui."],
                   ["Backtest", "Rejouer un modèle sur le passé pour compter ses erreurs."],
                   ["Volatilité", "Amplitude habituelle des variations, exprimée par an."],
                   ["Bêta", "Sensibilité au marché : 1,2 signifie 1,2 % de variation quand le marché bouge de 1 %."],
                   ["Classe de risque PRIIPs", "Échelle européenne de 1 à 7 des documents d'information. Ici, estimation d'après la seule volatilité."],
                   ["OPCVM", "Fonds d'investissement européen ouvert au public, soumis à des limites de risque."]], [2.2, 7], aligne=9)]


# ---------------------------------------------------------------------------
# 4. Fiche risque détaillée
# ---------------------------------------------------------------------------
def lecture_risque(m, R, E):
    c, k, e = _modele(R), E["marche"], E["episodes"][0]
    h = R["controles"][0]
    l = [f"<b>Perte courante.</b> Un jour sur cent, la perte devrait dépasser {P(c['var_demain'], 1)}, soit {euros(c['var_demain'] * R['total'])} pour {euros(R['total'])}. Ces jours-là, elle peut être nettement plus forte.",
         f"<b>Perte extrême.</b> La pire baisse rejouée atteint {P(e['perte'], 0)}" + (f", et il a fallu {N(e['jours_total'] / 365.25, 1)} an{'s' if e['jours_total'] >= 731 else ''} pour revenir au plus haut." if e["jours_total"] else ", et le plus haut n'a pas été retrouvé."),
         f"<b>Modèle.</b> " + (f"{R['recommandation']['nb_valides']} modèles sur 6 passent le contrôle, {c['nom']} est retenu." if R["recommandation"]["nb_valides"] > 1 else f"Un seul modèle sur 6 passe le contrôle : {c['nom']}." if R["recommandation"]["valide"] else "Aucun modèle ne passe le contrôle, les chiffres sont fragiles.")
         + (" La VaR historique, la plus répandue, est rejetée." if not (h["ok_nombre"] and h["ok_grappes"]) else "")]
    if E["seul"]:
        l.append(f"<b>Origine.</b> {P(k['r2'], 0)} des variations viennent du marché mondial, {P(1 - k['r2'], 0)} du secteur, du style et de l'entreprise elle-même.")
    else:
        x = R["contributions"][0]
        l.append(f"<b>Origine.</b> {x['nom']} est la première source de perte les mauvais jours : {P(x['part_risque'], 0)} pour {P(x['poids'], 0)} du portefeuille.")
    return l


def fiche_risque(R, E, sujet, theme="sombre", facteurs=None) -> bytes:
    m = Mise(theme)
    noms = R["_contexte"]["noms"]
    synthese = [m.t("Fiche de risque", "kl"), m.t(sujet, "geant"),
                m.t(f"{'Action' if E['seul'] else str(R['nb']) + ' lignes, ' + euros(R['total'])}. Cours arrêtés au {jour(R['fin'])}, historique depuis le {jour(R['debut_donnees'])}.", "n"), Spacer(1, 4),
                bloc_tuiles_risque(m, R, E), m.encadre([m.t(x) for x in lecture_risque(m, R, E)]), p_opcvm(m, R),
                m.t("Valeur rejouée depuis l'origine des données" if E["seul"] else "Valeur du portefeuille, rejouée avec les poids d'aujourd'hui", "h2"), g_valeur(m, E, 235)]
    if not E["seul"]:
        synthese += [m.t("Composition", "h2"), m.t(", ".join(f"{noms[t]} {P(p, 0)}" for t, p in R["_contexte"]["poids"].sort_values(ascending=False).items()) + ".")]
    return assembler([synthese, p_pertes(m, R, E), p_volatilite(m, R, E), p_modeles(m, R, E), p_crises(m, R, E), p_stress(m, R, E, court=E["seul"]),
                      p_sources(m, R, E, noms, facteurs), p_methode(m, R, E)], m, "Fiche de risque", sujet)


def g_valeur(m, E, h):
    f, (a,) = m.figure(h)
    v = E["valeur"] * 100 / E["valeur"].iloc[0]
    a.plot(v.index, v, color=m.c["or"], lw=1.2)
    a.set_yscale("log")
    k = [x for x in (10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000) if v.min() * 0.9 <= x <= v.max() * 1.1]
    a.set_yticks(k, [N(x, 0) for x in k])
    a.minorticks_off()
    m.titre_axe(a, "Base 100, échelle logarithmique : une même hauteur représente un même pourcentage")
    return m.image(f)


# ---------------------------------------------------------------------------
# 5. Analyse complète d'une action
# ---------------------------------------------------------------------------
def _serie(df, col):
    return [_f(x) for x in df[col]] if df is not None and col in df else []


def g_activite(m, fin, h=190):
    an = [str(a) for a in fin["annees"]]
    f, (a, b) = m.figure(h, 2, cote=True)
    for k, (col, lab, c) in enumerate([("Chiffre d'affaires (CA)", "Chiffre d'affaires", "doux"), ("EBE (EBITDA)", "EBITDA", "bleu"), ("Résultat net", "Résultat net", "or")]):
        v = [np.nan if x is None else x / 1e9 for x in _serie(fin["sig"], col)]
        a.bar(np.arange(len(an)) + (k - 1) * 0.27, v, 0.25, color=m.c[c], label=lab)
    a.set_xticks(range(len(an)), an)
    a.axhline(0, color=m.c["doux"], lw=0.6)
    a.yaxis.set_major_formatter(lambda v, _: f"{v:g}".replace(".", ",").replace("-", "−"))
    m.titre_axe(a, f"Activité et résultats (milliards {fin['devise']})")
    for col, c in (("Marge d'EBE", "bleu"), ("Marge opérationnelle (REX / CA)", "vert"), ("Marge nette", "or")):
        v = [np.nan if x is None else x for x in _serie(fin["marges"], col)]
        b.plot(an, v, color=m.c[c], lw=1.6, marker="o", ms=3.5, label={"Marge d'EBE": "Marge d'EBITDA", "Marge nette": "Marge nette"}.get(col, "Marge opérationnelle"))
    m.pourcents(b.yaxis)
    m.titre_axe(b, "Marges, en % du chiffre d'affaires")
    for x in (a, b):
        lo, hi = x.get_ylim()
        x.set_ylim(lo, hi + (hi - lo) * 0.24)
        m.legende(x, loc="upper left", ncols=3, columnspacing=0.9, handlelength=1.2)
    return m.image(f)


def g_cours(m, prix, indice, nom, nom_indice, h=165):
    d = pd.concat([prix, indice], axis=1, join="inner").dropna()
    f, (a,) = m.figure(h)
    for k, (lab, c) in enumerate(((nom, "or"), (nom_indice, "bleu"))):
        a.plot(d.index, d.iloc[:, k] / d.iloc[0, k] * 100, color=m.c[c], lw=1.3, label=lab)
    m.titre_axe(a, f"Base 100 au {jour(d.index[0])}, dividendes réinvestis pour l'action")
    m.legende(a, loc="best")
    return m.image(f)


def g_football(m, n, h=170):
    f = n["fourchettes"]
    fig, (a,) = m.figure(h)
    a.grid(False)
    for i, x in enumerate(reversed(f)):
        a.barh(i, x["haut"] - x["bas"], left=x["bas"], height=0.5, color=m.c["or" if x["famille"] == "fondamentale" else "bleu"])
        a.text(x["bas"], i, N(x["bas"], 0) + " ", ha="right", va="center", fontsize=6.6, color=m.c["texte"])
        a.text(x["haut"], i, " " + N(x["haut"], 0), ha="left", va="center", fontsize=6.6, color=m.c["texte"])
        if x["famille"] == "fondamentale" or x["methode"].startswith("Objectifs"):
            a.plot([x["centre"]] * 2, [i - 0.25, i + 0.25], color=m.c["fond"], lw=1.6)
    a.set_yticks(range(len(f)), [x["methode"] for x in reversed(f)], color=m.c["texte"])
    a.xaxis.set_major_locator(MaxNLocator(7, steps=[1, 2, 5, 10]))
    a.xaxis.set_major_formatter(lambda v, _: f"{v:g}".replace(".", ","))
    a.axvline(n["cours"], color=m.c["rouge"], lw=1.1, ls="--", label=f"Cours : {N(n['cours'], 2)}")
    if n["valeur_centrale"]:
        a.axvline(n["valeur_centrale"], color=m.c["vert"], lw=1.1, label=f"Valeur centrale : {N(n['valeur_centrale'], 2)}")
    lo, hi = min([x["bas"] for x in f] + [n["cours"]]), max([x["haut"] for x in f] + [n["cours"]])
    a.set_xlim(max(lo - (hi - lo) * 0.12, 0), hi + (hi - lo) * 0.12)
    fig.legend(loc="outside lower left", ncols=2, fontsize=6.8, frameon=False, labelcolor=m.c["texte"])
    return m.image(fig)


def p_synthese(m, a, R, E, nom):
    n = a["note"]
    dev = n["devise"]
    ton = "or" if n["methodes_fond"] == 1 else {"pos": "vert", "neg": "rouge", "neutre": "or"}[n["ton"]]
    from interpretation import nom_indice
    return [m.t(f"Analyse complète · {n['secteur']}", "kl"), m.t(nom, "geant"), m.t(f"{n['ticker']}. Cours arrêté au {jour(n['date_cours'])}." + (f" Comptes de l'exercice {n['annee_comptes']}." if n["annee_comptes"] else ""), "n"), Spacer(1, 4),
            m.tuiles([("Avis sur le prix", n["verdict"].replace(" (une seule méthode)", ""), "une seule méthode applicable" if n["methodes_fond"] == 1 else f"d'après {n['methodes_fond']} méthodes" if n["methodes_fond"] else "aucune méthode applicable", ton),
                      ("Cours", f"{N(n['cours'], 2)} {dev}", f"valeur centrale {N(n['valeur_centrale'], 2)} {dev}" if n["valeur_centrale"] else "valeur non calculable", None),
                      ("Écart à la valeur centrale", P(n["potentiel"], 0, True), "fragile : les méthodes divergent" if (n.get("divergence") or 0) > 1.6 else "une seule méthode, à confirmer" if n["methodes_fond"] == 1 else "médiane des méthodes", None),
                      ("Classe de risque", f"{E['classe']} sur 7", f"VaR 99 % à un jour : {P(_modele(R)['var_demain'], 1)}", "rouge" if E["classe"] >= 6 else None)]),
            m.t("L'essentiel", "h2"), m.encadre([m.t(x.replace("regarde quelles hypothèses expliquent", "il faut chercher quelles hypothèses expliquent")) for x in n["these"]]),
            m.t("Le parcours en bourse sur cinq ans", "h2"), g_cours(m, a["prix"], a["prix_indice"], nom, nom_indice(a["indice"]), 195),
            m.t(f"Rendement annuel moyen de {P(a['perf']['Rendement annualisé'], 1, True)}, contre {P(a['relatif']['Rendement annualisé marché'], 1, True)} pour l'indice. Volatilité de {P(a['perf']['Volatilité annualisée'], 0)}, bêta de {N(a['capm']['beta'], 2)}."),
            m.t("Ce qui peut faire bouger le titre", "h2")] + m.liste([f"<b>{jour(c['date']) if c['date'] else ''}</b> : {_sur(c['texte'])}" for c in [c for c in n["catalyseurs"] if "|" not in c["texte"]][:4]] or ["Aucun événement connu à ce jour."])


def _sur(t):
    import html
    return html.escape(html.unescape(str(t)))


def p_entreprise(m, a, nom):
    fin, n = a["fin"], a["note"]
    ch = [c for c in n["chiffres"] if c["rang"]]
    rangs = [m.t("Où se situe l'entreprise dans son secteur ?", "h2"),
             m.tableau([["Indicateur", nom[:22], "Médiane du secteur", "Fait mieux que"]] + [[c["nom"], c["affichage"], __import__("note_analyse").fmt_median(c), m.couleur(f"{P(c['rang']['meilleur_que'], 0)} du secteur", "vert" if c["rang"]["meilleur_que"] >= 0.6 else "rouge" if c["rang"]["meilleur_que"] <= 0.4 else "texte")] for c in ch], [4, 2, 2, 2.4]),
             m.t(f"Secteur : {n['secteur']}. Comparaison sur {n['taille_base']} entreprises d'Euronext et du S&amp;P 500, données des 12 derniers mois. Pour le PER, la dette et le bêta, « mieux » signifie plus bas.", "n")] if ch else []
    if not fin.get("applicable"):
        return [m.t("Une activité qui se lit autrement", "h1"), m.encadre(m.t(_sur(fin.get("raison", "Comptes indisponibles.")).replace("Les ratios du cours", "Les ratios habituels")))] + _rangs_base(m, n, nom) + p_solidite(m, a)
    s, t, an = fin["sig"], fin["marges"], fin["annees"]
    ca, mn = _serie(s, "Chiffre d'affaires (CA)"), _serie(t, "Marge nette")
    g = _f(fin["tcam_ca"])
    titre = ("Une activité en croissance" if g is not None and g > 0.03 else "Une activité en recul" if g is not None and g < -0.01 else "Une activité stable") + (
        ", des marges qui progressent" if len(mn) > 1 and None not in (mn[0], mn[-1]) and mn[-1] > mn[0] + 0.01 else ", des marges qui se tassent" if len(mn) > 1 and None not in (mn[0], mn[-1]) and mn[-1] < mn[0] - 0.01 else ", des marges qui tiennent")
    lig = lambda lib, v, f: [lib] + [f(x) for x in v]
    mm = lambda x: "—" if x is None else N(x / 1e9, 2)
    return [m.t(titre, "h1"), m.t(f"Le chiffre d'affaires est passé de {mm(ca[0])} à {mm(ca[-1])} milliards {fin['devise']} entre {an[0]} et {an[-1]}, soit {P(g, 1, True)} par an. "
                                 f"Sur 100 de ventes, il reste {N((mn[-1] or 0) * 100, 1)} de bénéfice, contre {N((mn[0] or 0) * 100, 1)} en {an[0]}."),
            g_activite(m, fin), m.t("Du chiffre d'affaires au bénéfice", "h2"),
            m.tableau([[f"Milliards {fin['devise']}"] + [str(x) for x in an]] + [lig(l, _serie(s, k), mm) for l, k in (("Chiffre d'affaires", "Chiffre d'affaires (CA)"), ("EBITDA", "EBE (EBITDA)"), ("Résultat d'exploitation", "Résultat d'exploitation (REX)"), ("Résultat net", "Résultat net"))]
                      + [lig(l, _serie(t, k), P) for l, k in (("Marge d'EBITDA", "Marge d'EBE"), ("Marge opérationnelle", "Marge opérationnelle (REX / CA)"), ("Marge nette", "Marge nette"))]
                      + [lig("Rentabilité des capitaux investis (ROIC)", _serie(fin["rentabilite"], "Rentabilité économique Re (ROIC)"), P)], [3] + [1.3] * len(an))] + rangs


def _base(ticker):
    """(fiche de l'entreprise dans la base sectorielle, toutes les fiches)"""
    import base_fondamentale
    b = base_fondamentale.charger(reconstruire_si_perimee=False) or []
    return next((x for x in b if x["ticker"] == ticker), {}), b


def _rangs_base(m, n, nom):
    from note_analyse import rang
    moi, b = _base(n["ticker"])
    pairs = [x for x in b if x.get("secteur") == moi.get("secteur") and x["ticker"] != n["ticker"]]
    lignes = []
    for cle, lib, haut, f in (("per", "PER (cours / bénéfice)", False, N), ("pb", "Cours / valeur comptable", False, lambda x: N(x, 2)), ("roe", "Rentabilité des capitaux propres (ROE)", True, P), ("marge_nette", "Marge nette", True, P),
                              ("rdt_div", "Rendement du dividende", True, P), ("croissance_ca", "Croissance des revenus sur un an", True, lambda x: P(x, 1, True)), ("var_1an", "Variation du cours sur un an", True, lambda x: P(x, 0, True)), ("beta", "Bêta", False, lambda x: N(x, 2))):
        q = rang(moi, pairs, cle, haut)
        if q:
            lignes.append([lib, f(q["valeur"]), f(q["mediane"]), m.couleur(f"{P(q['meilleur_que'], 0)} du secteur", "vert" if q["meilleur_que"] >= 0.6 else "rouge" if q["meilleur_que"] <= 0.4 else "texte")])
    if not lignes:
        return []
    return [m.t("Où se situe l'entreprise dans son secteur ?", "h2"), m.tableau([["Indicateur", nom[:22], "Médiane du secteur", "Fait mieux que"]] + lignes, [4, 2, 2, 2.4]),
            m.t(f"Secteur : {n['secteur']}, {len(pairs)} entreprises d'Euronext et du S&amp;P 500, données des 12 derniers mois. Pour le PER, le cours sur valeur comptable et le bêta, « mieux » signifie plus bas.", "n")]


def p_solidite(m, a):
    fin, q, d, r, v = a["fin"], a["qualite"], a["dividendes"], a["resultats"], a["val"]
    res = []
    if fin.get("applicable"):
        s, an = fin["solvabilite"], fin["annees"]
        ebe, dfn = _serie(fin["sig"], "EBE (EBITDA)"), _serie(s, "Dette financière nette (DFN)")
        levs = [x / y if x is not None and y and y > 0 else None for x, y in zip(dfn, ebe)]
        lev, perte, net = levs[-1], (ebe[-1] or 0) <= 0, dfn[-1] is not None and dfn[-1] < 0
        titre = ("De la trésorerie, mais une activité qui en consomme" if net else "Une dette sans bénéfices pour la rembourser") if perte else "Plus de trésorerie que de dettes" if net else "Un endettement léger" if lev is not None and lev < 1 else "Un endettement maîtrisé" if lev is not None and lev < 3 else "Un endettement élevé, à surveiller" if lev is not None else "Solidité financière"
        lig = lambda lib, k, f: [lib] + [f(x) for x in _serie(s, k)]
        mm = lambda x: "—" if x is None else N(x / 1e9, 2)
        z, pio = v.get("altman", {}), v.get("piotroski", {}).get("score")
        res = [m.t(titre, "h1"), m.t((f"L'EBITDA est négatif : l'activité perd de l'argent avant même les intérêts et les amortissements. " + (f"L'entreprise a encore {N(-dfn[-1] / 1e9, 2)} milliards {fin['devise']} de trésorerie de plus que de dettes, contre {N(-dfn[0] / 1e9, 2)} en {an[0]}. La question est de savoir combien de temps cette réserve dure." if net else "Rapporter la dette à l'EBITDA n'a pas de sens dans ce cas.")) if perte else
               f"La dette nette représente {N(lev, 2)} fois l'EBITDA. Sous 1, elle est très supportable ; au-delà de 3 à 4, elle devient un risque." if lev is not None and lev >= 0 else "La trésorerie dépasse les dettes financières : l'entreprise n'a pas de dette nette." if lev is not None else ""),
               m.tableau([["Structure financière"] + [str(x) for x in an], lig(f"Dette nette (milliards {fin['devise']})", "Dette financière nette (DFN)", mm), ["Dette nette / EBITDA"] + ["EBITDA négatif" if (y or 0) <= 0 else N(x, 2) for x, y in zip(levs, ebe)],
                          lig("Résultat d'exploitation / intérêts", "Couverture des frais financiers (ICR = REX / FF)", lambda x: N(x, 1)), lig("Dette nette / capitaux propres", "Gearing (DFN / CP)", P)], [3] + [1.3] * len(an))]
        scores = []
        if _f(pio) is not None:
            scores.append(f"<b>F-score de Piotroski : {int(pio)} sur 9.</b> " + ("Santé solide et en amélioration." if pio >= 7 else "Signaux de faiblesse." if pio <= 3 else "Situation moyenne."))
        if _f(z.get("z")) is not None:
            scores.append(f"<b>Z-score d'Altman : {N(z['z'], 1)}</b>, zone « {z['zone']} ». Il estime le risque de faillite.")
        if q.get("applicable") and _f(q["beneish"].get("m")) is not None:
            b = q["beneish"]["m"]
            scores.append(f"<b>M-score de Beneish : {N(b, 2)}</b> (seuil −1,78). " + ("Rien ne ressemble au profil des entreprises qui ont manipulé leurs comptes." if b < -1.78 else "Au-dessus du seuil : ce n'est pas une preuve, mais les comptes méritent une lecture attentive."))
        res += [m.t("Les scores de santé", "h2")] + m.liste(scores or ["Données insuffisantes pour calculer les scores."])
        if q.get("applicable"):
            c = q["conversion_moyenne"]
            res += [m.t("Le bénéfice se transforme-t-il en argent ?", "h2"), g_qualite(m, q, 140),
                    m.t((f"Pour 100 de bénéfice, l'activité a rapporté en moyenne <b>{N(c * 100, 0)}</b> de trésorerie. " + ("Le bénéfice est bien encaissé." if c >= 1 else "Une partie du bénéfice n'est pas encaissée.") if c is not None else "")
                        + (f" Le goodwill, prime payée lors d'acquisitions, pèse {P(q['goodwill_cp'], 0)} des capitaux propres." if q.get("goodwill_cp") else ""))]
    else:
        res = []
    res.append(m.t("Ce que touche l'actionnaire", "h2"))
    if d.get("applicable"):
        res.append(m.t(f"Rendement du dividende : <b>{P(d['rendement'], 1)}</b>" + (f", pour {P(d['payout'], 0)} du bénéfice distribué" if _f(d.get("payout")) else "") + (f". Croissance de {P(d['tcam5'], 1, True)} par an sur 5 ans" if _f(d.get("tcam5")) is not None else "") + "."
                       + (f" Baisses notables en {', '.join(map(str, d['baisses'][-3:]))}." if d["baisses"] else "")))
    else:
        res.append(m.t("Pas de dividende versé, ou historique indisponible."))
    if d.get("applicable") and len(d["par_an"]) > 2:
        res.append(g_dividendes(m, d, 105 if r.get("applicable") else 150))
    res.append(m.t("Les résultats face aux attentes", "h2"))
    if r.get("applicable"):
        res += [m.t(f"Sur les {r['nb']} dernières publications, l'entreprise a dépassé les attentes {P(r['taux_battues'], 0)} du temps. Le jour J, l'action bouge en moyenne de {P(r['mouvement_moyen'], 1)}."),
                m.tableau([["Publication", "Bénéfice par action attendu", "Publié", "Surprise", "Réaction face à l'indice"]] + [[jour(p["date"]), N(p["bpa_attendu"], 2), N(p["bpa_publie"], 2), P(p["surprise"], 1, True), P(p["reaction_propre"], 1, True)] for p in reversed(r["publications"][-4:])], [2, 2.6, 1.3, 1.3, 2.3])]
    else:
        res.append(m.t("Yahoo Finance ne fournit pas l'historique des attentes pour cette entreprise, ce qui est fréquent en Europe."))
    return res


def g_qualite(m, q, h):
    a_ = q["annees"]
    f, (a,) = m.figure(h)
    x = np.arange(len(a_))
    for k, (cle, lab, c) in enumerate((("rn", "Résultat net", "or"), ("cfo", "Trésorerie d'exploitation", "bleu"), ("fcf", "Trésorerie après investissements", "vert"))):
        a.bar(x + (k - 1) * 0.25, [np.nan if y[cle] is None else y[cle] / 1e9 for y in a_], 0.23, color=m.c[c], label=lab)
    a.set_xticks(x, [str(y["annee"]) for y in a_])
    a.axhline(0, color=m.c["doux"], lw=0.6)
    a.yaxis.set_major_formatter(lambda v, _: f"{v:g}".replace(".", ",").replace("-", "−"))
    m.titre_axe(a, f"Milliards {q['devise']}")
    f.legend(loc="outside lower left", ncols=3, fontsize=6.6, frameon=False, labelcolor=m.c["texte"])
    return m.image(f)


def g_dividendes(m, d, h):
    an = sorted(d["par_an"])
    f, (a,) = m.figure(h)
    v = [d["par_an"][x] for x in an]
    a.bar([str(x) for x in an], v, 0.6, color=[m.c["bord"] if x == d["annee_en_cours"] else m.c["rouge"] if x in d["baisses"] else m.c["or"] for x in an])
    for i, x in enumerate(v):
        a.text(i, x, N(x, 2), ha="center", va="bottom", fontsize=6.2, color=m.c["texte"])
    a.set_yticks([])
    a.margins(y=0.15)
    m.titre_axe(a, "Dividende par action (en rouge : baisse ; en gris : année en cours)")
    return m.image(f)


def p_valorisation(m, a, D, nom):
    n = a["note"]
    dev = n["devise"]
    pot = n["potentiel"]
    div = (n.get("divergence") or 0) > 1.6
    titre = "Une valeur impossible à estimer pour l'instant" if pot is None else "Les méthodes ne racontent pas la même histoire" if div else "Une seule méthode, donc un avis fragile" if n["methodes_fond"] == 1 else "Le cours est sous les estimations" if pot > 0.15 else "Le cours est au-dessus des estimations" if pot < -0.15 else "Le cours est proche des estimations"
    res = [m.t(titre, "h1"), m.t((f"La valeur centrale ressort à <b>{N(n['valeur_centrale'], 2)} {dev}</b>, soit {P(pot, 0, True)} par rapport au cours. " if pot is not None else "Aucune méthode fondamentale ne donne de valeur positive. ")
           + (f"Mais la méthode la plus généreuse donne {N(n['divergence'], 1)} fois la plus prudente : ce chiffre est à manier avec précaution." if div else ""))]
    if n["fourchettes"]:
        res += [g_football(m, n, 50 + 23 * len(n["fourchettes"])), m.t("En or, ce que vaut l'entreprise d'après ses flux ou ses comparables. En bleu, les repères de marché.", "n")]
    if D:
        r, h = D["resultat"], D["hypotheses"]
        res += [m.t("Le modèle DCF en bref", "h2"),
                m.tableau([[f"Milliards {D['contexte']['devise_compta']}"] + [str(p["annee"]) for p in r["projections"]], ["Croissance du chiffre d'affaires"] + [P(p["croissance"], 1, True) for p in r["projections"]],
                           ["Chiffre d'affaires"] + [N(p["ca"] / 1e9, 1) for p in r["projections"]], ["EBITDA"] + [N(p["ebitda"] / 1e9, 1) for p in r["projections"]], ["Flux disponible (FCFF)"] + [N(p["fcff"] / 1e9, 1) for p in r["projections"]]], [2.6] + [1.2] * 5)]
        if r["valeur_action"] and r["valeur_action"] > 0:
            s = D["sensibilite_gordon"]
            res += [m.t(f"Coût du capital de {P(r['cmpc'], 1)}, croissance à l'infini de {P(h['g_inf'], 1)}. La valeur terminale pèse {P(r['part_vt'], 0)} du total. "
                        + (f"<b>DCF inversé :</b> le cours actuel suppose {P(D['g_marche'], 1, True)} de croissance par an pendant 5 ans, contre {P(D['g_modele'], 1, True)} dans le modèle." if D["g_marche"] is not None else "")),
                    m.t(f"Valeur par action ({dev}) selon le coût du capital et la croissance à l'infini", "h2"),
                    m.tableau([["Coût du capital"] + [f"g = {P(x, 1)}" for x in s["colonnes"]]] + [[P(w, 1)] + ["—" if x is None else m.couleur(N(x, 0), "vert" if x > n["cours"] else "rouge") for x in l] for w, l in zip(s["lignes"], s["valeurs"])]),
                    m.t("En vert, la valeur dépasse le cours actuel. Deux petits changements d'hypothèse suffisent souvent à faire basculer la conclusion.", "n")]
        else:
            res.append(m.t("Avec les marges actuelles, les flux projetés restent négatifs : le DCF ne donne pas de valeur exploitable."))
    pairs = a.get("concurrents") or []
    pairs = [c for i, c in enumerate(pairs) if not any(c["marge_nette"] == x["marge_nette"] and c["roe"] == x["roe"] for x in pairs[:i])]      # même société cotée deux fois
    moi = {c["cle"]: c["affichage"] for c in n["chiffres"]}
    if not a["fin"].get("applicable"):
        f = _base(n["ticker"])[0]
        moi = {"per": N(f.get("per"), 1), "ve_ebe": "—", "marge_nette": P(f.get("marge_nette"), 1), "roe": P(f.get("roe"), 1)}
    if pairs:
        res += [m.t("Face à ses concurrents", "h2"),
                m.tableau([["Entreprise", "Capitalisation", "PER", "VE / EBITDA", "Marge nette", "ROE"], [f"<b>{_sur(nom)}</b>", "", moi.get("per", "—"), moi.get("ve_ebe", "—"), moi.get("marge_nette", "—"), moi.get("roe", "—")]]
                          + [[_sur(c["nom"]), md(c["capi_eur"]) + " €", N(c["per"], 1), N(c["ve_ebe"], 1), P(c["marge_nette"], 1), P(c["roe"], 1)] for c in pairs[:4]], [3.4, 2, 1.2, 1.5, 1.5, 1.2]),
                m.t("Même industrie et taille comparable, choisis automatiquement : vérifier qu'ils exercent vraiment le même métier. Concurrents : données des 12 derniers mois.", "n")]
    if not D and not a["fin"].get("applicable"):
        res.append(m.encadre(m.t("Pour une banque ou une assurance, un DCF sur flux de trésorerie n'a pas de sens : la dette est sa matière première. L'estimation repose donc sur les multiples de bénéfices.")))
    return res


def p_risque_pertes(m, R, E):
    """Version resserrée : pertes possibles et volatilité sur une page."""
    p = p_pertes(m, R, E)
    return p[:1] + [bloc_tuiles_risque(m, R, E)] + p[1:5] + [p_opcvm(m, R)] + p[5:8] + [m.t("Volatilité dans le temps", "h2"), g_volatilite(m, E, 120)]


def p_risque_origine(m, a, R, E, nom):
    p = p_sources(m, R, E, R["_contexte"]["noms"], a["facteurs"])
    return p + [m.t("Risques relevés dans les autres pages", "h2")] + m.liste([_sur(x) for x in a["note"]["risques"][:4]]) + [m.t("Limites de ce document", "h2")] + m.liste(limites(R, E)[1:])


def analyse_complete(a, R, E, D, nom, theme="sombre") -> bytes:
    m = Mise(theme)
    solidite = [p_solidite(m, a)] if a["fin"].get("applicable") else []        # sinon, intégrée à la page précédente
    return assembler([p_synthese(m, a, R, E, nom), p_entreprise(m, a, nom)] + solidite + [p_valorisation(m, a, D, nom),
                      p_risque_pertes(m, R, E), p_modeles(m, R, E, court=True), p_stress(m, R, E, court=True), p_risque_origine(m, a, R, E, nom)], m, "Analyse complète", nom)


# ---------------------------------------------------------------------------
# 6. Point d'entrée de l'application
# ---------------------------------------------------------------------------
def produire(genre: str, lignes: list, sujet: str, theme: str = "sombre", progression=print) -> bytes:
    """genre : « analyse » (une action) ou « risque » (une action ou un portefeuille)."""
    import facteurs
    ticker = lignes[0]["ticker"] if len(lignes) == 1 else None
    a = D = None
    if genre == "analyse":
        import analyse_complete as ac
        import dcf_avance
        a = ac.analyse_en_cache(ticker, "5y", progression=progression)
        if not a.get("note") or "qualite" not in a:                  # rapport d'une ancienne version de l'app
            a = ac.analyse_en_cache(ticker, "5y", progression=progression, forcer=True)
        if not a.get("note"):
            raise ValueError("L'analyse de cette action est incomplète. Réessaie dans quelques minutes.")
        try:
            D = dcf_avance.calcul(ticker)
        except Exception:
            D = None
    R = risque.analyser(lignes, progression)
    progression("Mesures de risque détaillées…")
    E = risque.approfondir(R)
    E["_rp"] = R["_contexte"]["rp"]
    progression("Mise en page des 8 pages…")
    if genre == "analyse":
        return analyse_complete(a, R, E, D, sujet, theme)
    F = None
    if ticker:
        try:
            F = facteurs.analyser(ticker, R["_contexte"]["d"]["devises"][ticker])
        except Exception:
            F = None
    return fiche_risque(R, E, sujet, theme, F)

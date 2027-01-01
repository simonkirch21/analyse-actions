"""
Crée l'application Mac « Analyse Actions.app » (double-cliquable, avec icône).

Une application Mac est simplement un dossier qui finit par .app et contient :
  Contents/Info.plist        -> fiche d'identité (nom, icône, programme à lancer)
  Contents/MacOS/<programme> -> ce qui est exécuté au double-clic
  Contents/Resources/        -> l'icône (.icns)

Ici, le programme est un petit script qui lance app.py avec le Python du projet.

Lancer :  .venv/bin/python creer_app.py
"""

import platform
import plistlib
import shutil
import subprocess
import tempfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

PROJET = Path(__file__).parent.resolve()
NOM = "Analyse Actions"
# macOS interdit aux applications lancées depuis le Finder de lire le Bureau,
# les Documents et les Téléchargements sans autorisation. On installe donc une
# copie du code dans un dossier non protégé, et l'application dans ~/Applications.
INSTALL = Path.home() / "Library" / "Application Support" / NOM
APP = Path.home() / "Applications" / f"{NOM}.app"
A_COPIER = ["partie1_donnees.py", "partie2_performance.py", "partie3_marche.py",
            "partie4_risque.py", "partie5_technique.py", "partie6_simulation.py",
            "analyse_complete.py", "interpretation.py", "construire_liste.py", "app.py",
            "partie8_analyse_financiere.py", "interpretation_financiere.py",
            "partie9_valorisation.py", "interpretation_valorisation.py", "comparaison.py", "export.py",
            "portefeuille.py", "optimal.py", "yahoo.py", "marche.py", "actualites.py", "chemins.py",
            "simulateur.py", "fiche.py", "postes.py", "comptes.py", "logos.py", "decouvert.py", "attribution.py", "places.py", "villes.py", "flux.py", "positions.py", "avis.py", "telephone.py", "push.py", "mobile.py", "suivi.py", "base_fondamentale.py", "macro.py", "fictifs.py", "taux.py", "calendrier.py", "options_cotees.py", "dcf_avance.py", "note_analyse.py", "resultats.py", "qualite.py", "facteurs.py", "dividendes.py", "secteurs.py", "etf.py", "journal.py", "risque.py", "vigie.py", "documents.py",
            "requirements.txt",
            "interface", "data"]


def installer_code() -> None:
    """Copie le code, l'interface, la liste d'actions et l'environnement Python."""
    INSTALL.mkdir(parents=True, exist_ok=True)
    for nom in A_COPIER:
        source, cible = PROJET / nom, INSTALL / nom
        if source.is_dir():
            shutil.copytree(source, cible, dirs_exist_ok=True)
        else:
            shutil.copy2(source, cible)
    # Les rapports déjà calculés sont effacés : ils ont été faits avec l'ancien code
    shutil.rmtree(INSTALL / "rapports", ignore_errors=True)
    # L'environnement Python n'est copié que la première fois (il est lourd)
    if not (INSTALL / ".venv").exists():
        shutil.copytree(PROJET / ".venv", INSTALL / ".venv", symlinks=True)
    # Ajoute les bibliothèques qui manqueraient (nouvelles fonctionnalités)
    subprocess.run([str(INSTALL / ".venv" / "bin" / "python"), "-m", "pip", "install", "-q",
                    "-r", str(INSTALL / "requirements.txt")], check=True)
    print(f"Code installé dans : {INSTALL}")


def dessiner_icone(fichier_png: Path) -> None:
    """Icône 1024×1024 : un V en facettes, comme une aiguille de compas, sous le feu de la vigie."""
    from PIL import Image, ImageDraw, ImageFilter
    n = 2048                                         # dessin en double taille, réduit à la fin (bords nets)
    fond = Image.linear_gradient("L").resize((n, n))
    fond = Image.composite(Image.new("RGB", (n, n), "#0A1A23"), Image.new("RGB", (n, n), "#1D4759"), fond)
    forme = Image.new("L", (n, n), 0)
    ImageDraw.Draw(forme).rounded_rectangle([.1 * n, .1 * n, .9 * n, .9 * n], .18 * n, fill=255)
    image = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    image.paste(fond, (0, 0), forme)
    P = lambda *points: [((.225 + x * .0055) * n, (.215 + y * .0055) * n) for x, y in points]
    signe = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(signe)
    for couleur, points in (("#F2EFE4", ((8, 16), (50, 90), (50, 62))), ("#AEBFC0", ((8, 16), (30, 16), (50, 62))),
                            ("#8F7B45", ((92, 16), (50, 90), (50, 62))), ("#DCC68A", ((92, 16), (70, 16), (50, 62)))):
        d.polygon(P(*points), fill=couleur)
    d.ellipse([*P((42.5, 14.5))[0], *P((57.5, 29.5))[0]], fill="#EC7FB4")
    ombre = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    ombre.paste((0, 0, 0, 120), (0, int(.018 * n)), signe.split()[3])
    image = Image.alpha_composite(Image.alpha_composite(image, ombre.filter(ImageFilter.GaussianBlur(.016 * n))), signe)
    image.resize((1024, 1024), Image.LANCZOS).save(fichier_png)


def creer_icns(png: Path, icns: Path) -> None:
    """Convertit le PNG en .icns (format d'icône macOS) avec les outils du système."""
    with tempfile.TemporaryDirectory() as dossier:
        iconset = Path(dossier) / "icone.iconset"
        iconset.mkdir()
        for taille in [16, 32, 128, 256, 512]:
            for echelle in [1, 2]:
                px = taille * echelle
                suffixe = "" if echelle == 1 else "@2x"
                subprocess.run(["sips", "-z", str(px), str(px), str(png), "--out",
                                str(iconset / f"icon_{taille}x{taille}{suffixe}.png")],
                               check=True, capture_output=True)
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(icns)], check=True)


def creer_application() -> None:
    installer_code()
    if APP.exists():
        shutil.rmtree(APP)
    macos = APP / "Contents" / "MacOS"
    ressources = APP / "Contents" / "Resources"
    macos.mkdir(parents=True)
    ressources.mkdir(parents=True)

    # 1. Le programme lancé au double-clic
    lanceur = macos / "AnalyseActions"
    lanceur.write_text(f"""#!/bin/bash
# Lance l'application avec le Python du projet ; les erreurs vont dans app.log
DOSSIER="{INSTALL}"
cd "$DOSSIER" || exit 1
# arch : force l'architecture du processeur (sinon macOS peut lancer Python en mode Intel)
exec arch -{platform.machine()} "$DOSSIER/.venv/bin/python" "$DOSSIER/app.py" >> "$DOSSIER/app.log" 2>&1
""")
    lanceur.chmod(0o755)

    # 2. L'icône
    with tempfile.TemporaryDirectory() as dossier:
        png = Path(dossier) / "icone.png"
        dessiner_icone(png)
        creer_icns(png, ressources / "icone.icns")

    # 3. La fiche d'identité
    with open(APP / "Contents" / "Info.plist", "wb") as f:
        plistlib.dump({
            "CFBundleName": NOM,
            "CFBundleDisplayName": NOM,
            "CFBundleIdentifier": "local.analyse-actions",
            "CFBundleVersion": "2.1",
            "CFBundleShortVersionString": "2.1",
            "CFBundleExecutable": "AnalyseActions",
            "CFBundleIconFile": "icone",
            "CFBundlePackageType": "APPL",
            "LSMinimumSystemVersion": "11.0",
            "NSHighResolutionCapable": True,
        }, f)

    # Indique au Finder que l'application a changé (rafraîchit l'icône)
    subprocess.run(["touch", str(APP)])
    print(f"Application créée : {APP}")
    print("Après une modification du code, relance ce script pour mettre l'application à jour.")


if __name__ == "__main__":
    creer_application()

<div align="center">

# Vigie

**Analyser une action, valoriser une entreprise et mesurer un risque de marché, avec l'explication de chaque chiffre.**

Application Mac et Windows écrite en Python pendant un Master 1 Finance.

[![Version](https://img.shields.io/github/v/release/simonkirch21/analyse-actions?label=version&color=2B4A52)](https://github.com/simonkirch21/analyse-actions/releases/latest)
![Mac](https://img.shields.io/badge/macOS-12%2B%20(puce%20Apple)-2B4A52)
![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-2B4A52)
![Python](https://img.shields.io/badge/Python-3.11%2B-2B4A52)

[**Télécharger**](https://github.com/simonkirch21/analyse-actions/releases/latest) · [Page de présentation](https://simonkirch21.github.io/analyse-actions/) · [Méthodes](#méthodes) · [Installer depuis le code](#installer-depuis-le-code) · [Limites](#hypothèses-et-limites)

<img src="docs/images/accueil.jpg" alt="Accueil : le globe des places financières, avec les Bourses reliées quand leurs indices bougent ensemble" width="900">

</div>

> **Outil pédagogique.** Les données viennent de sources publiques gratuites et peuvent être inexactes ou en retard. Rien ici n'est un conseil en investissement.

## Ce que fait Vigie

| | |
|---|---|
| **Analyser** | Un rapport complet pour toute action cotée sur Yahoo Finance : performance, risque, comptes, valorisation, résultats publiés, qualité des bénéfices. La recherche propose 7 733 actions. |
| **Valoriser** | Un modèle DCF modifiable, avec DCF inversé, scénarios et export Excel en formules. |
| **Mesurer le risque** | Six modèles de VaR rejoués sur 20 ans et contrôlés par des tests statistiques, puis des crises passées appliquées au portefeuille d'aujourd'hui. |
| **Construire** | Un portefeuille optimal selon un profil, un capital, un nombre d'actions et des marchés. |
| **Suivre** | Une vingtaine de places financières, taux, inflation, calendrier économique, positions des spéculateurs, ventes à découvert, trafic maritime dans 28 détroits. |
| **Produire** | Des documents PDF de 8 pages et des classeurs Excel. |

Chaque notion est expliquée pour un débutant : ce que c'est, comment la lire, et à quoi la comparer.

## En images

### Une action

<img src="docs/images/action.jpg" alt="Page de l'action LVMH : cours, moyennes mobiles, lien avec les autres marchés et prochains rendez-vous" width="900">

Le cours, les marchés qui bougent le plus avec l'action, les prochains rendez-vous et une trentaine de vues, de la VaR jour par jour à la saisonnalité.

### Le modèle DCF

<img src="docs/images/dcf.jpg" alt="Modèle DCF de LVMH : valeur par action, DCF inversé et projection année par année" width="900">

Les chiffres en bleu sont des hypothèses : on les modifie, tout se recalcule. Le DCF inversé donne la croissance que suppose le cours actuel.

### Le risque

<img src="docs/images/var.jpg" alt="Contrôle des six modèles de VaR sur 5 213 séances" width="900">

Un modèle de VaR n'a de valeur que s'il se trompe aussi souvent qu'il l'annonce. Sur le fonds d'exemple, trois modèles sur six passent les deux tests. La VaR historique échoue : ses erreurs arrivent groupées, pendant les crises.

<table>
<tr>
<td width="50%"><img src="docs/images/mer.jpg" alt="La mer du risque pendant le krach du Covid"></td>
<td width="50%"><img src="docs/images/optimal.jpg" alt="Portefeuille optimal : choix du profil, des marchés et du capital"></td>
</tr>
<tr>
<td align="center"><sub>La hauteur des vagues suit la volatilité du portefeuille, ici en mars 2020</sub></td>
<td align="center"><sub>Portefeuille optimal selon le profil et le capital</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/ville.jpg" alt="Les entreprises de Paris en relief"></td>
<td width="50%"><img src="docs/images/detroits.jpg" alt="Passages de bateaux dans les détroits, comparés à la moyenne"></td>
</tr>
<tr>
<td align="center"><sub>Paris : une tour par entreprise, sa hauteur est sa valeur en Bourse</sub></td>
<td align="center"><sub>Passages de bateaux dans les détroits, comparés à la moyenne</sub></td>
</tr>
</table>

## Méthodes

| Thème | Ce qui est calculé |
|---|---|
| Performance | CAGR, volatilité, Sharpe, Sortino, Calmar, perte maximale |
| Lien avec le marché | MEDAF, bêta et alpha avec test de Student, R², Fama-French à 5 facteurs et momentum |
| VaR | historique, normale, EWMA, GARCH(1,1) de Student, historique filtrée, valeurs extrêmes ; *expected shortfall* à 97,5 % |
| Contrôle des modèles | tests de Kupiec et de Christoffersen, feux de Bâle ; chaque prévision n'utilise que les données de la veille |
| Stress tests | 2008, 2011, 2020 et 2022 rejoués sur les poids d'aujourd'hui, scénario libre, choc pétrole |
| Options | Black-Scholes et grecques, arbre binomial, Monte Carlo risque-neutre, sourire de volatilité |
| Comptes | SIG, CAF, FR, BFR, trésorerie nette, point mort, ROIC, ROE, effet de levier, Z-score d'Altman, F-score de Piotroski, M-score de Beneish |
| Valorisation | DCF, CMPC avec bêta ajusté de Blume, Gordon-Shapiro et multiple de sortie, comparables, valorisation historique sur comptes déjà publiés |
| Portefeuille | Markowitz avec covariances rétrécies (Ledoit et Wolf), contribution au risque, attribution de performance de Brinson-Fachler |

<table>
<tr>
<td width="50%"><img src="docs/images/football.png" alt="Fourchettes de valeur de LVMH selon chaque méthode"></td>
<td width="50%"><img src="docs/images/facteurs.png" alt="Exposition de LVMH aux facteurs de Fama-French"></td>
</tr>
<tr>
<td align="center"><sub>La valeur de l'action selon chaque méthode</sub></td>
<td align="center"><sub>Exposition aux facteurs de Fama-French</sub></td>
</tr>
</table>

<details>
<summary><b>Toutes les fonctions</b></summary>

**Actions** : rapport complet, note d'analyse d'une page, comparaison de deux actions, filtre sur environ 1 350 entreprises, options cotées américaines, concurrents, dirigeants et analystes, dividendes, publications de résultats.

**Marchés** : globe des places financières, villes en relief, détroits, avions en vol, carte du marché (CAC 40, Euronext 100, S&P 500), secteurs, ETF, devises, matières premières, cryptomonnaies, courbe des taux, inflation, chômage, croissance, calendrier économique, positions des spéculateurs, saisons, tendances.

**Placements** : portefeuille en euros avec plus-values, dividendes et impôt estimé (compte-titres ou PEA), portefeuille optimal, liste de suivi avec alertes, bourse fictive, simulateur d'épargne, journal d'investissement.

**Documents** : analyse d'une action ou fiche de risque en PDF de 8 pages, rapport PDF, classeur Excel avec formules.

**Confort** : barre de commandes (⌘K), thème sombre ou clair, musique d'ambiance coupée par défaut, version iPhone sur le Wi-Fi de la maison, notifications chiffrées sans montant ni quantité.

</details>

## Télécharger

| Système | Fichier | Installation |
|---|---|---|
| **Mac** (puce Apple, macOS 12 ou plus) | [`Analyse-Actions.dmg`](https://github.com/simonkirch21/analyse-actions/releases/latest/download/Analyse-Actions.dmg) | Glisser l'app dans Applications. Au premier lancement : Réglages Système, Confidentialité et sécurité, « Ouvrir quand même ». |
| **Windows 10 / 11** | [`Analyse-Actions-Windows.zip`](https://github.com/simonkirch21/analyse-actions/releases/latest/download/Analyse-Actions-Windows.zip) | Clic droit, Extraire tout, puis `Analyse Actions.exe`. Si Windows bloque : Informations complémentaires, Exécuter quand même. |

L'application s'installe sous son nom d'origine, « Analyse Actions ». Elle embarque Python et ses bibliothèques. Elle n'est pas signée par Apple ni par Microsoft, d'où l'avertissement au premier lancement. Le premier chargement des données prend quelques minutes.

Le portefeuille, le suivi et le journal restent sur l'ordinateur : ni compte, ni publicité, ni mesure d'audience.

## Installer depuis le code

```bash
git clone https://github.com/simonkirch21/analyse-actions.git
cd analyse-actions
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt     # Windows : .venv\Scripts\pip
.venv/bin/python app.py                       # ouvre l'application
```

`app.py --navigateur` ouvre Vigie dans le navigateur. `analyse_complete.py AAPL` produit un rapport en ligne de commande.

## Architecture

Python (Flask, pandas, NumPy, SciPy, Matplotlib) pour les calculs, JavaScript sans framework et WebGL pour l'interface, pywebview pour la fenêtre.

| Fichiers | Rôle |
|---|---|
| `app.py`, `lanceur.py`, `chemins.py` | serveur local, fenêtre, emplacements des données |
| `partie1_donnees.py` … `partie9_valorisation.py`, `analyse_complete.py` | les parties du rapport et leur assemblage |
| `risque.py`, `vigie.py` | modèles de VaR, tests, stress tests, mouvements inhabituels |
| `dcf_avance.py`, `comptes.py`, `note_analyse.py` | DCF, valorisation historique, note d'analyse |
| `optimal.py`, `portefeuille.py`, `attribution.py`, `positions.py` | construction et suivi de portefeuille |
| `marche.py`, `places.py`, `villes.py`, `flux.py`, `postes.py`, `decouvert.py` | marchés, places, détroits, spéculateurs, ventes à découvert |
| `macro.py`, `taux.py`, `calendrier.py`, `actualites.py` | économie |
| `documents.py`, `export.py` | documents PDF et classeurs Excel |
| `mobile.py`, `push.py`, `telephone.py` | version iPhone et notifications |
| `interface/` | pages, styles, globe, ville et scènes en relief |
| `construire_dmg.py`, `construire_windows.py` | fabrication des applications |

**Sources** : Yahoo Finance, FRED, Banque centrale européenne, SEC, CFTC, FINRA, AMF, FMI et université d'Oxford (PortWatch), OpenSky, bibliothèque de Kenneth French, Forex Factory, Euronext, Wikipédia, flux RSS de la presse économique. Les bibliothèques, polices et cartes tierces sont listées avec leurs licences dans [`interface/tiers/NOTICE.txt`](interface/tiers/NOTICE.txt).

## Hypothèses et limites

- **Taux sans risque** fixé à 3 %.
- **Indices** : ceux de Yahoo n'incluent pas les dividendes, alors que les actions les réinvestissent. L'alpha est donc un peu surestimé.
- **Comptes** : quatre à cinq exercices sur Yahoo Finance, davantage pour les entreprises américaines suivies par la SEC. Les banques et assurances sont exclues de l'analyse financière.
- **DCF** : la valeur terminale pèse souvent plus de 70 % du résultat. C'est un ordre de grandeur, pas un prix.
- **VaR** : passer les tests ne prouve pas qu'un modèle est bon. Le passé est rejoué avec les poids d'aujourd'hui.
- **Portefeuille optimal** : il décrit cinq ans de passé et ne prédit rien.
- **Bateaux** : les passages dans les détroits sont des relevés, en retard d'une à deux semaines. Les points qui se déplacent sur les routes sont une estimation du trafic, pas de vrais navires suivis.

<div align="center">
<sub>Projet réalisé pendant un Master 1 Finance · Voir aussi <a href="https://github.com/simonkirch21/quant-projects">quant-projects</a></sub>
</div>

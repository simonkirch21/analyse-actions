// =====================================================================
// PAGE D'UNE ACTION : un grand graphique au choix, et à côté un menu déroulant qui ouvre une seule chose à la fois
// (chargé après les autres scripts : utilise $, fr, pctTxt, sens, echapper, courant, moyenne, ecartType, rsi…)
// =====================================================================
const fi = { a: null, seul: false, d: null, erreur: null, periode: "1y", type: "bougies", vue: "cours", indic: new Set(["volume", "mm50", "mm200"]),
             comp: [], demande: 0, bougies: {}, rapport: null, sections: null, erreurRapport: null, choix: null, graphe: null, budget: 500 };
const LW = LightweightCharts;
const ESTOMPE = (c, a) => c + Math.round(a * 255).toString(16).padStart(2, "0");
const dateFR = (s) => new Date(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const pcF = (x, n = 1) => x == null ? "—" : fr(x * 100, n).replace("-", "−") + " %";
const argent = (x) => x >= 1e9 ? fr(x / 1e9, 1) + " Md" : x >= 1e6 ? fr(x / 1e6, 0) + " M" : fr(x, 0);

// Le menu de gauche. g : graphique, r : analyse de risque écrite ici, p : poste de veille, s : parties du rapport à montrer
const MENU_FICHE = [
  ["Graphiques", [["g", "cours", "Cours de bourse"], ["p", "carte", "Carte des places"], ["g", "perf", "Performance contre l'indice"], ["g", "repli", "Baisse depuis le plus haut"], ["g", "vol", "Volatilité"],
    ["g", "var", "Pertes et VaR jour par jour"], ["g", "beta", "Bêta dans le temps"], ["g", "annuels", "Rendement par année"], ["g", "saison", "Rendement par mois"], ["g", "distribution", "Répartition des rendements"]]],
  ["Risque", [["r", "essentiel", "L'essentiel du risque"], ["r", "durees", "Perte selon la durée"], ["r", "budget", "Combien investir ?"], ["r", "crises", "Crises et grosses baisses"],
    ["r", "marche", "Quand le marché baisse"], ["r", "sauts", "Sauts de cours et liquidité"], ["s", "s4", "VaR et tests statistiques"], ["s", "s6", "Simulation à un an"]]],
  ["Veille", [["p", "publications", "Avant les résultats"], ["p", "saisons", "Saison de l'action"], ["p", "tendances", "Tendance"], ["p", "decouvert", "Qui parie sur la baisse ?"], ["p", "analystes", "Ce qu'attendent les analystes"], ["p", "dirigeants", "Achats des dirigeants"]]],
  ["En bref", [["s", "tete synthese", "Résumé et points clés"], ["s", "note", "Note d'analyse"], ["s", "actus", "Actualités"], ["s", "concurrents", "Concurrents"], ["s", "actionnaires", "Actionnaires"]]],
  ["Comptes de l'entreprise", [["p", "argent", "Où part l'argent ?"], ["p", "comptes", "Les comptes sur la durée"], ["s", "s71", "Ventes et marges"], ["s", "s72", "Bilan et investissements"], ["s", "s73", "Trésorerie et dette"], ["s", "s74", "Rentabilité"],
    ["s", "qualite", "Qualité des bénéfices"], ["s", "resultats", "Résultats publiés"], ["s", "dividendes", "Dividendes"]]],
  ["Valorisation", [["p", "valorisation", "Chère face à son passé ?"], ["s", "s81", "L'action est-elle chère ?"], ["s", "s82", "Scores de solidité"], ["f", "dcf", "Ouvrir le modèle DCF"]]],
  ["Cours et marché", [["s", "s1", "Données de cours"], ["s", "s2", "Performance détaillée"], ["s", "s3 facteurs", "Lien avec le marché"], ["s", "s5", "Analyse technique"]]],
  ["Aide", [["s", "lexique", "Lexique"], ["s", "*", "Rapport entier, sur une page"]]],
];

const LECTURE = {
  cours: "Molette : zoomer. Glisser : se déplacer dans le temps. Double-clic sur l'échelle : revenir à l'échelle automatique.",
  perf: "Les deux courbes partent de 0 % au début de la période affichée. Si l'action est au-dessus de l'indice, elle a fait mieux que son marché.",
  repli: "Ce que perd quelqu'un qui aurait acheté au dernier plus haut. À 0 %, l'action est à son record. C'est la mesure la plus proche de ce que l'on ressent vraiment.",
  vol: "L'ampleur habituelle des variations, ramenée à un an. Les pics correspondent aux périodes de stress. La ligne horizontale est le niveau médian de l'action.",
  var: "Chaque barre est une séance. La courbe est la perte que l'action ne devait dépasser qu'un jour sur 100, prévue la veille. En rouge, les jours où elle a été dépassée.",
  beta: "Un bêta de 1 : l'action bouge comme son indice. Au-dessus, elle amplifie ses mouvements ; en dessous, elle les amortit. Calculé sur les 12 mois précédents.",
  annuels: "Rendement de chaque année civile, dividendes compris pour l'action. L'année en cours est partielle.",
  saison: "Rendement de chaque mois. La dernière ligne est la moyenne : elle décrit le passé et ne permet pas de prévoir le mois suivant.",
  distribution: "Combien de séances ont fini à chaque niveau de rendement. La courbe est la loi normale de même volatilité : les barres qui dépassent aux extrémités sont les krachs que les modèles simples sous-estiment.",
};

// ---------------------------------------------------------------- Ouverture
function estAction(t) { return !/[\^=]|-(USD|EUR)$/.test(t); }
function ouvrirGraphique(ticker, nom) {
  allerMode("simple");
  if (estAction(ticker)) return lancerAnalyse({ ticker, nom: nom || ticker, place: "" }, false);
  courant = null; ouvrirFiche({ ticker, nom: nom || ticker, place: "" }, false, true);
}
function reprendreFiche() {
  const a = fi.a && !fi.seul ? fi.a : lireRecents()[0] || { ticker: "MC.PA", nom: "LVMH", place: "Euronext Paris" };
  if (fi.a && !fi.seul && courant && courant.a && courant.a.ticker === a.ticker) { ouvrirPanneau("panneau-graphique"); majRappelJournal(); return; }
  lancerAnalyse(a, false);
}

async function ouvrirFiche(a, forcer, seul = false) {
  const meme = fi.a && fi.a.ticker === a.ticker && !forcer && fi.seul === seul;
  ouvrirPanneau("panneau-graphique");
  $("fi-msg").textContent = "";
  if (!meme) {
    Object.assign(fi, { a, seul, d: null, erreur: null, comp: [], bougies: {}, vue: "cours" });
    $("fi-nom").textContent = a.nom || a.ticker; $("fi-logo").innerHTML = logoActif(a.ticker, a.nom); $("fi-code").textContent = a.ticker + (a.place ? ", " + a.place : "");
    $("fi-cours").textContent = ""; $("fi-var").textContent = "";
    $("panneau-graphique").classList.toggle("seul", seul);
    $("fi-mer").innerHTML = "";
  }
  fi.a = a; const n = ++fi.demande;
  nomRapport = null; fi.rapport = null; fi.sections = null; fi.erreurRapport = null;
  menuFiche(); montrer(...(meme && fi.choix ? fi.choix : ["g", "cours"]));
  if (seul) return;
  bilanFiche(); veilleFiche(); veilleRisque();
  majRappelJournal(); calculerRapport(n, forcer);
  if (meme && fi.d) return;
  try {
    const d = await (await fetch(`/api/fiche/${encodeURIComponent(a.ticker)}${forcer ? "?forcer=1" : ""}`)).json();
    if (n !== fi.demande) return;
    if (d.erreur) fi.erreur = d.erreur; else fi.d = d;
  } catch { if (n !== fi.demande) return; fi.erreur = "Impossible de calculer les mesures de risque."; }
  bilanFiche(); veilleRisque();
  menuFiche(); if (!"sp".includes(fi.choix[0]) && !(fi.choix[0] === "g" && fi.choix[1] === "cours")) montrer(...fi.choix);
}

// Le rapport complet se calcule en arrière-plan : le graphique est utilisable tout de suite
async function calculerRapport(n, forcer) {
  const echec = (m) => { if (n === fi.demande) { fi.erreurRapport = m; menuFiche(); if (fi.choix[0] === "s") montrer(...fi.choix); } };
  let id;
  try {
    const r = await fetch("/api/analyse", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticker: fi.a.ticker, periode: $("periode").value, forcer }) });
    id = (await r.json()).id;
  } catch { return echec("Impossible de joindre le serveur local."); }
  if (!id) return echec("Demande invalide.");
  const boucle = async () => {
    if (n !== fi.demande) return;
    let s; try { s = await (await fetch(`/api/statut/${id}`)).json(); } catch { return echec("Le calcul a été interrompu."); }
    if (n !== fi.demande) return;
    if (s.statut === "erreur") return echec(s.message);
    if (s.statut === "termine") { nomRapport = s.nom; fi.rapport = s.rapport; $("fi-rapport").src = s.rapport; return; }
    $("fi-progres").style.width = `${Math.min(95, Math.max(4, s.etapes / 8 * 95))}%`; $("fi-etape").textContent = s.etape.replace(/\[\d\/\d\]\s*/, "");
    setTimeout(boucle, 400);
  };
  $("fi-progres").style.width = "4%"; $("fi-etape").textContent = ""; boucle();
}

// Chaque morceau du rapport reçoit le nom de sa partie ; on n'affiche ensuite que la partie choisie
$("fi-rapport").addEventListener("load", () => {
  const d = $("fi-rapport").contentDocument, m = d && d.querySelector("main"); if (!m || !fi.rapport) return;
  let cle = "tete"; const vues = new Set();
  for (const e of m.children) {
    if (e.matches("script, aside")) continue;
    if (e.tagName === "H2") { cle = e.id || "autre"; if (cle === "s7") cle = "s71"; if (cle === "s8") cle = "s81"; }
    else if (e.tagName === "H3") { const x = e.textContent.match(/^([78])\.(\d)/); if (x) cle = "s" + x[1] + x[2]; }
    else if (e.matches(".lexique")) { cle = "lexique"; e.open = true; }
    e.dataset.partie = e.matches("h1, .sous-titre, .sommaire") ? "titre" : cle; vues.add(cle);
  }
  fi.sections = vues; appliquerThemeRapport(); menuFiche();
  if (fi.choix[0] === "s") montrer(...fi.choix);
});

// ---------------------------------------------------------------- Menu de droite
function menuFiche() {
  if (fi.seul) { $("fi-cote").innerHTML = ""; return; }
  const ouverts = new Set([...$("fi-cote").querySelectorAll("details[open]")].map(x => x.dataset.t));
  if (!ouverts.size) ["Graphiques", "Risque", "Veille"].forEach(x => ouverts.add(x));
  const dispo = (k, c) => k !== "s" || !fi.sections || c === "*" || c.split(" ").some(x => fi.sections.has(x));
  $("fi-cote").innerHTML = ""
    + MENU_FICHE.map(([t, items]) => { const l = items.filter(([k, c]) => dispo(k, c)); return l.length ? `<details data-t="${t}" ${ouverts.has(t) ? "open" : ""}><summary>${t}</summary>${l.map(([k, c, n]) =>
      `<button data-k="${k}" data-c="${c}">${n}</button>`).join("")}</details>` : ""; }).join("")
    + `<p class="note-a">${fi.erreurRapport ? echapper(fi.erreurRapport) : fi.sections ? "" : "La vigie prépare le rapport, environ 30 secondes."}</p>`;
  marquer();
}
const marquer = () => $("fi-cote").querySelectorAll("button").forEach(b => b.classList.toggle("on", !!fi.choix && b.dataset.k === fi.choix[0] && b.dataset.c === fi.choix[1]));
$("fi-cote").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-k]"); if (!b) return;
  if (b.dataset.k === "f") return ouvrirDCF(fi.a.ticker, fi.a.nom);
  montrer(b.dataset.k, b.dataset.c);
});

function montrer(k, c) {
  fi.choix = [k, c]; marquer();
  const pret = k === "s" && fi.sections, d = $("fi-rapport").contentDocument;
  $("fi-graphique").hidden = k !== "g"; $("fi-section").hidden = k !== "r" && k !== "p";
  $("fi-rapport").hidden = !pret; $("fi-attente").hidden = k !== "s" || !!pret;
  if (k === "g") { fi.vue = c; dessinerFiche(); }
  if (k === "r") dessinerRisqueFiche(c);
  if (k === "p") posteFiche(c);
  if (k !== "s") return;
  const nom = MENU_FICHE.flatMap(x => x[1]).find(x => x[1] === c)[2];
  $("fi-attente-t").textContent = fi.erreurRapport ? "Le rapport n'a pas abouti" : `« ${nom} » arrive dans quelques secondes`;
  if (fi.erreurRapport) $("fi-etape").textContent = fi.erreurRapport + " Les graphiques et l'analyse de risque restent disponibles.";
  $("fi-attente").querySelector(".progres").hidden = !!fi.erreurRapport;
  if (!pret) return;
  const cles = new Set(c.split(" "));
  for (const e of d.querySelectorAll("main > [data-partie]")) e.style.display = c === "*" || cles.has(e.dataset.partie) ? "" : "none";
  d.defaultView.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Graphiques
const PLUS_LONG = { "1mo": "5y", "3mo": "5y", "6mo": "5y", "1y": "5y", "2y": "5y", "5y": "5y", "10y": "10y", max: "max" };   // on charge large : les moyennes mobiles sont complètes
const JOURS = { "1mo": 31, "3mo": 92, "6mo": 183, "1y": 366, "2y": 731, "5y": 1827, "10y": 3653, max: 1e6 };
async function bougies(t, p) {
  const cle = t + "|" + PLUS_LONG[p];
  if (!fi.bougies[cle]) fi.bougies[cle] = fetch(`/api/marche/ohlc/${encodeURIComponent(t)}?periode=${PLUS_LONG[p]}`).then(r => r.json()).then(d => { if (d.erreur) throw new Error(d.erreur); return d; });
  try { return await fi.bougies[cle]; } catch (e) { delete fi.bougies[cle]; throw e; }
}
const T = () => ({ fond: couleur("--fond"), texte: couleur("--texte"), doux: couleur("--doux"), bord: couleur("--bord"), hausse: couleur("--eu"), baisse: couleur("--rouge"),
                   s1: couleur("--s1"), s2: couleur("--s2"), s3: couleur("--s3"), s4: couleur("--s4") });
function nouveauGraphe(C) {
  if (fi.graphe) fi.graphe.remove();
  return fi.graphe = LW.createChart($("fi-zone"), { autoSize: true, localization: { locale: "fr-FR" },
    layout: { background: { color: "transparent" }, textColor: C.doux, fontFamily: "IBM Plex Mono, IBM Plex Sans, monospace", fontSize: 11, panes: { separatorColor: C.bord, enableResize: true } },
    grid: { vertLines: { visible: false }, horzLines: { color: ESTOMPE(C.bord, .6) } }, crosshair: { mode: 0 },
    rightPriceScale: { borderVisible: false }, timeScale: { borderColor: C.bord, rightOffset: 2 } });
}
const enPct = (n = 0) => ({ type: "custom", minMove: 0.0001, formatter: (v) => fr(v * 100, n).replace("-", "−") + " %" });
const ema = (c, n) => { const k = 2 / (n + 1); let m = c[0]; return c.map((x, i) => m = i ? x * k + m * (1 - k) : x); };
const points = (dates, v) => dates.map((t, i) => v[i] == null ? { time: t } : { time: t, value: v[i] });

async function dessinerFiche() {
  const vue = fi.vue, n = fi.demande, zone = $("fi-zone"), html = $("fi-html"), leg = $("fi-legende");
  $("fi-titre").textContent = fi.seul ? "" : MENU_FICHE[0][1].find(x => x[1] === vue)[2];
  $("fi-lecture").textContent = LECTURE[vue];
  const enHtml = ["annuels", "saison", "distribution"].includes(vue);
  zone.hidden = enHtml; html.hidden = !enHtml; leg.innerHTML = ""; if (vue !== "cours") $("fi-graphique").querySelectorAll(".fi-ohlc").forEach(x => x.remove());
  $("fi-periodes").hidden = enHtml; for (const id of ["fi-type", "fi-indic", "fi-comparer"]) $(id).hidden = vue !== "cours";
  if (vue !== "cours" && !fi.d) { zone.hidden = true; html.hidden = false; html.innerHTML = `<p class="note-a">${echapper(fi.erreur || "Calcul en cours…")}</p>`; return; }
  if (enHtml) return ({ annuels: htmlAnnuels, saison: htmlSaison, distribution: htmlDistribution })[vue](html);
  if (vue === "cours") return dessinerCours(n);
  const C = T(), F = fi.d, g = nouveauGraphe(C), series = [];
  const ligne = (nom, v, coul, opts = {}, fmt = (x) => pcF(x)) => { const s = g.addSeries(LW.LineSeries, { color: coul, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, ...opts }); s.setData(points(F.dates, v)); series.push([nom, s, coul, fmt]); return s; };
  if (vue === "perf") {
    ligne(fi.a.nom, F.cours, C.s1, {}, null); ligne(F.nom_indice, F.cours_indice, C.s2, {}, null);
    g.priceScale("right").applyOptions({ mode: 2 });
  } else if (vue === "repli") {
    const s = g.addSeries(LW.AreaSeries, { lineColor: C.s1, topColor: ESTOMPE(C.s1, .05), bottomColor: ESTOMPE(C.s1, .25), invertFilledArea: true, lineWidth: 2, priceLineVisible: false, priceFormat: enPct() });
    s.setData(points(F.dates, F.repli)); series.push([fi.a.nom, s, C.s1, (x) => pcF(x)]); ligne(F.nom_indice, F.repli_indice, C.s2, { lineWidth: 1, priceFormat: enPct() });
  } else if (vue === "vol") {
    const s = ligne(fi.a.nom, F.vol, C.s1, { priceFormat: enPct() }); ligne(F.nom_indice, F.vol_indice, C.s2, { lineWidth: 1, priceFormat: enPct() });
    s.createPriceLine({ price: F.risque.vol.mediane, color: C.doux, lineWidth: 1, lineStyle: 2, title: "médiane" });
  } else if (vue === "beta") {
    const s = ligne("Bêta", F.beta, C.s1, {}, (x) => fr(x, 2)); s.createPriceLine({ price: 1, color: C.doux, lineWidth: 1, lineStyle: 2, title: "comme l'indice" });
  } else if (vue === "var") {
    const h = g.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: enPct(1) });
    h.setData(F.dates.map((t, i) => F.rendements[i] == null ? { time: t } : { time: t, value: F.rendements[i], color: F.var[i] != null && F.rendements[i] < -F.var[i] ? C.baisse : ESTOMPE(C.doux, .55) }));
    series.push(["Séance", h, C.doux, (x) => pcF(x, 2)]); ligne("VaR 99 %", F.var.map(v => v == null ? null : -v), C.s2, { lineWidth: 1, priceFormat: enPct(1) }, (x) => pcF(x, 2));
  }
  cadrer(F.dates); suivreLegende(series, F.dates, vue === "perf");
}

function cadrer(dates) {
  const fin = new Date(dates[dates.length - 1]), debut = new Date(fin - JOURS[fi.periode] * 864e5).toISOString().slice(0, 10);
  const i = Math.max(0, dates.findIndex(d => d >= debut));
  fi.graphe.timeScale().setVisibleLogicalRange({ from: i - 0.5, to: dates.length + 2 });
}
// Légende : valeurs du jour sous le curseur, sinon dernières valeurs
function suivreLegende(series, dates, base100) {
  const leg = $("fi-legende"), g = fi.graphe;
  const ecrire = (p) => {
    const i = p && p.time ? dates.indexOf(p.time) : -1, k = i < 0 ? dates.length - 1 : i;
    let b0 = 0; if (base100) { const r = g.timeScale().getVisibleLogicalRange(); b0 = Math.max(0, Math.ceil(r ? r.from : 0)); }
    leg.innerHTML = `<span>${dateFR(dates[k])}</span>` + series.map(([nom, s, c, f]) => {
      const d = s.dataByIndex(k), v = d && (d.value ?? d.close); if (v == null) return "";
      const x = base100 ? pctTxt(v / (s.dataByIndex(b0, 1) || {}).value - 1) : f(v);
      return `<span><i style="background:${c}"></i>${echapper(nom)} <b>${x}</b></span>`; }).join("");
  };
  g.subscribeCrosshairMove(ecrire); if (base100) g.timeScale().subscribeVisibleLogicalRangeChange(() => ecrire()); ecrire();
}

async function dessinerCours(n) {
  let d, comps;
  try { d = await bougies(fi.a.ticker, fi.periode); comps = await Promise.all(fi.comp.map(c => bougies(c.ticker, fi.periode))); }
  catch (e) { if (n !== fi.demande || fi.vue !== "cours") return; $("fi-legende").innerHTML = ""; $("fi-zone").hidden = true; $("fi-html").hidden = false; $("fi-html").innerHTML = `<p class="erreur">${echapper(e.message || "Cours indisponibles.")}</p>`; return; }
  if (n !== fi.demande || fi.vue !== "cours") return;
  const C = T(), B = d.bougies, dates = B.map(b => b[0]), clot = B.map(b => b[4]), g = nouveauGraphe(C), dernier = clot[clot.length - 1];
  const hebdo = PLUS_LONG[fi.periode] !== "5y" && B.length > 2 && (new Date(dates[B.length - 1]) - new Date(dates[B.length - 3])) / 864e5 > 8;
  const dec = dernier < 10 ? (dernier < 2 ? 4 : 3) : 2, prixF = { type: "custom", minMove: 10 ** -dec, formatter: (v) => fr(v, dec) };
  if (B.length > 1) {
    const veille = clot[clot.length - 2];
    $("fi-cours").textContent = `${fr(dernier, dec)} ${d.devise || ""}`;
    $("fi-var").innerHTML = hebdo ? "" : `<b class="${sens(dernier / veille - 1)}">${pctTxt(dernier / veille - 1, 2)}</b> <span class="note-a">séance du ${dateFR(dates[dates.length - 1])}</span>`;
  }
  const series = [], comparer = comps.length > 0, bougie = fi.type === "bougies" && !comparer;
  const P = bougie ? g.addSeries(LW.CandlestickSeries, { upColor: C.hausse, downColor: C.baisse, wickUpColor: C.hausse, wickDownColor: C.baisse, borderVisible: false, priceFormat: prixF })
    : fi.type === "zone" && !comparer ? g.addSeries(LW.AreaSeries, { lineColor: C.s1, topColor: ESTOMPE(C.s1, .22), bottomColor: ESTOMPE(C.s1, .02), lineWidth: 2, priceFormat: prixF })
    : g.addSeries(LW.LineSeries, { color: C.s1, lineWidth: 2, priceFormat: prixF });
  P.setData(B.map(b => bougie ? { time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] } : { time: b[0], value: b[4] }));
  const ajouter = (nom, v, coul, opts = {}, pane = 0, f = (x) => fr(x, dec)) => { const s = g.addSeries(LW.LineSeries, { color: coul, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...opts }, pane); s.setData(points(dates, v)); if (nom) series.push([nom, s, coul, f]); return s; };
  if (comparer) {
    series.push([fi.a.nom, P, C.s1]);
    comps.forEach((c, j) => { const m = new Map(c.bougies.map(b => [b[0], b[4]])); let v = null; ajouter(c.nom || fi.comp[j].ticker, dates.map(t => v = m.get(t) ?? v), [C.s2, C.s3, C.s4][j], { lineWidth: 2, lastValueVisible: true }); });
    g.priceScale("right").applyOptions({ mode: 2 });
  } else {
    const u = hebdo ? " sem." : "";
    if (fi.indic.has("mm20")) ajouter("Moyenne 20" + u, moyenne(clot, 20), C.s4);
    if (fi.indic.has("mm50")) ajouter("Moyenne 50" + u, moyenne(clot, 50), C.s1);
    if (fi.indic.has("mm200")) ajouter("Moyenne 200" + u, moyenne(clot, 200), C.s2);
    if (fi.indic.has("bollinger")) { const m = moyenne(clot, 20), e = ecartType(clot, 20, m); [2, -2].forEach(k => ajouter(k > 0 ? "Bollinger haut" : "Bollinger bas", m.map((x, i) => x == null ? null : x + k * e[i]), C.s3)); }
    if (fi.indic.has("volume") && B.some(b => b[5] > 0)) {
      const v = g.addSeries(LW.HistogramSeries, { priceScaleId: "vol", priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "volume" } });
      v.setData(B.map(b => ({ time: b[0], value: b[5], color: ESTOMPE(b[4] >= b[1] ? C.hausse : C.baisse, .28) }))); g.priceScale("vol").applyOptions({ scaleMargins: { top: .84, bottom: 0 } });
      series.push(["Volume", v, C.doux, argent]);
    }
    if (fi.indic.has("dividendes") && fi.d && !hebdo) { const ok = new Set(dates); LW.createSeriesMarkers(P, fi.d.dividendes.filter(x => ok.has(x.date)).map(x => ({ time: x.date, position: "belowBar", color: C.s3, shape: "circle", text: fr(x.montant, 2) }))); }
    let pane = 1;
    if (fi.indic.has("rsi")) { const s = ajouter("RSI 14", rsi(clot), C.s4, { lineWidth: 2, priceFormat: { type: "price", precision: 0, minMove: 1 } }, pane, (x) => fr(x, 0)); [30, 70].forEach(p => s.createPriceLine({ price: p, color: C.doux, lineWidth: 1, lineStyle: 2, title: "" })); g.panes()[pane++].setStretchFactor(.28); }
    if (fi.indic.has("macd")) {
      const lente = ema(clot, 26), m = ema(clot, 12).map((x, i) => x - lente[i]), sg = ema(m, 9);
      const h = g.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: prixF }, pane); h.setData(dates.map((t, i) => ({ time: t, value: m[i] - sg[i], color: ESTOMPE(m[i] >= sg[i] ? C.hausse : C.baisse, .5) })));
      ajouter("MACD", m, C.s1, {}, pane); ajouter("Signal", sg, C.s2, {}, pane); g.panes()[pane++].setStretchFactor(.28);
    }
    if (pane > 1) g.panes()[0].setStretchFactor(1);
  }
  cadrer(dates); suivreLegende(series, dates, comparer);
  if (!comparer) {      // ouverture, plus haut, plus bas, clôture sous le curseur
    const z = document.createElement("span"); $("fi-legende").before(z); z.className = "fi-ohlc"; $("fi-graphique").querySelectorAll(".fi-ohlc").forEach(x => x !== z && x.remove());
    const ecrire = (p) => { let i = p && p.time ? dates.indexOf(p.time) : -1; if (i < 0) i = dates.length - 1; const b = B[i], v = i ? b[4] / clot[i - 1] - 1 : 0;
      z.innerHTML = `Ouv. <b>${fr(b[1], dec)}</b> Haut <b>${fr(b[2], dec)}</b> Bas <b>${fr(b[3], dec)}</b> Clôt. <b>${fr(b[4], dec)}</b> <b class="${sens(v)}">${pctTxt(v, 2)}</b>${hebdo ? " <span>une bougie par semaine ou par mois</span>" : ""}`; };
    g.subscribeCrosshairMove(ecrire); ecrire();
  } else {
    $("fi-graphique").querySelectorAll(".fi-ohlc").forEach(x => x.remove());
    const z = document.createElement("span"); z.className = "fi-ohlc"; z.innerHTML = fi.comp.map(c => `<button class="lien" data-retirer="${echapper(c.ticker)}">Retirer ${echapper(c.nom)}</button>`).join(" "); $("fi-legende").before(z);
  }
}
window.themeFiche = () => { if ($("panneau-graphique").classList.contains("ouvert") && fi.choix && fi.choix[0] === "g") dessinerFiche(); };

// Graphiques sans axe de temps continu
const barreSigne = (v, max, coul) => `<i style="${v >= 0 ? "left:50%" : `right:50%`};width:${Math.abs(v) / max * 50}%;background:${coul}"></i>`;
function htmlAnnuels(z) {
  const A = [...fi.d.annuels].reverse(), max = Math.max(...A.flatMap(a => [Math.abs(a.action), Math.abs(a.indice || 0)]));
  z.innerHTML = `<div class="legende"><span style="--c:var(--s1)">${echapper(fi.a.nom)}</span><span style="--c:var(--s2)">${echapper(fi.d.nom_indice)}</span></div>` + A.map(a => `<div class="fi-an"><span>${a.an}</span>
    <div><em>${barreSigne(a.action, max, "var(--s1)")}</em><em>${a.indice == null ? "" : barreSigne(a.indice, max, "var(--s2)")}</em></div><b class="${sens(a.action)}">${pctTxt(a.action)}</b><span>${a.indice == null ? "—" : pctTxt(a.indice)}</span></div>`).join("");
}
function htmlSaison(z) {
  const M = fi.d.mensuels, ans = [...new Set(M.map(m => m.an))].sort((a, b) => b - a), noms = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const par = new Map(M.map(m => [m.an * 100 + m.mois, m.v])), moy = noms.map((_, i) => { const l = M.filter(m => m.mois === i + 1).map(m => m.v); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; });
  const cel = (v) => v == null ? "<td></td>" : `<td style="background:color-mix(in srgb, var(${v >= 0 ? "--eu" : "--rouge"}) ${Math.min(60, Math.abs(v) * 400).toFixed(0)}%, transparent)">${fr(v * 100, 1).replace("-", "−")}</td>`;
  z.innerHTML = `<div class="dcf-defile"><table class="fi-mois"><thead><tr><th>En %</th>${noms.map(n => `<th>${n}</th>`).join("")}</tr></thead><tbody>${ans.map(a => `<tr><th>${a}</th>${noms.map((_, i) => cel(par.get(a * 100 + i + 1))).join("")}</tr>`).join("")}</tbody>
    <tfoot><tr><th>Moyenne</th>${moy.map(cel).join("")}</tr></tfoot></table></div>`;
}
function htmlDistribution(z) {
  const D = fi.d.distribution, W = 900, H = 380, b = 28, max = Math.max(...D.compte, ...D.normale), n = D.compte.length, X = (i) => i / n * W, Y = (v) => (1 - v / max) * (H - b - 10) + 10;
  const etq = []; for (let p = -20; p <= 20; p++) { const v = p / 100, i = (v - D.bornes[0]) / (D.bornes[n] - D.bornes[0]) * n; if (i > 1 && i < n - 1 && p % (D.bornes[n] > .09 ? 4 : 2) === 0) etq.push(`<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${p > 0 ? "+" : ""}${String(p).replace("-", "−")} %</text>`); }
  z.innerHTML = `<div class="legende"><span style="--c:var(--s1)">Séances observées</span><span style="--c:var(--s2)">Loi normale de même volatilité</span></div><svg class="fi-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Répartition des rendements quotidiens">
    ${D.compte.map((c, i) => `<rect x="${X(i) + 1}" width="${W / n - 2}" y="${Y(c)}" height="${Math.max(0, H - b - Y(c))}" fill="var(--s1)"><title>de ${pcF(D.bornes[i])} à ${pcF(D.bornes[i + 1])} : ${c} séances</title></rect>`).join("")}
    <path d="${D.normale.map((v, i) => `${i ? "L" : "M"}${X(i + .5)},${Y(v)}`).join("")}" fill="none" stroke="var(--s2)" stroke-width="2"/>${etq.join("")}</svg>
    <p>Sur ${fr(fi.d.risque.annees, 0)} ans, cette action a connu <b>${fi.d.risque.forme.extremes}</b> séances au-delà de quatre écarts-types. Une loi normale en prévoirait <b>${fr(fi.d.risque.forme.extremes_normale, 1)}</b>.</p>`;
}

// ---------------------------------------------------------------- Risque, expliqué
const ligneT = (cells, h) => `<tr>${cells.map((c, i) => `<${h || (i ? "td" : "th")}>${c}</${h || (i ? "td" : "th")}>`).join("")}</tr>`;
const tab = (tete, lignes) => `<div class="dcf-defile"><table class="fi-t"><thead>${ligneT(tete, "th")}</thead><tbody>${lignes.map(l => ligneT(l)).join("")}</tbody></table></div>`;
function dureeTxt(j) { return j == null ? "" : j < 60 ? `${j} jours` : j < 700 ? `${Math.round(j / 30.4)} mois` : `${fr(j / 365.25, 1)} ans`; }
function dessinerRisqueFiche(c) {
  const z = $("fi-section"), F = fi.d; if (!F) { z.innerHTML = `<p class="note-a">${echapper(fi.erreur || "Mesure du risque en cours…")}</p>`; return; }
  const R = F.risque, I = echapper(F.nom_indice), N = echapper(fi.a.nom), titre = (t, s) => `<h2>${t}</h2><p class="fi-chapo">${s}</p>`;
  const blocs = {
    essentiel: () => {
      const rang = R.vol.rang, etat = rang > .8 ? "beaucoup plus agitée que d'habitude" : rang > .6 ? "un peu plus agitée que d'habitude" : rang < .25 ? "plus calme que d'habitude" : "dans son agitation habituelle";
      const rap = R.vol.un_an / R.vol.un_an_indice;
      return titre("L'essentiel du risque", `${N} est ${etat} en ce moment. Sur un an, elle varie ${rap > 1.15 ? `${fr(rap, 1)} fois plus que` : rap < .87 ? "moins que" : "à peu près autant que"} l'indice ${I}.`)
        + tab(["", N, I, "Ce que ça veut dire"], [
          ["Perte d'un très mauvais jour", "−" + pcF(R.var.demain), "−" + pcF(R.var.indice), "Prévue pour la prochaine séance, dépassée environ 1 fois sur 100 (VaR 99 %)"],
          ["Perte moyenne des pires jours", R.var.es == null ? "—" : "−" + pcF(R.var.es), "", "Moyenne des 2,5 % de séances les plus mauvaises, au niveau de volatilité actuel"],
          ["Volatilité sur un an", pcF(R.vol.un_an, 0), pcF(R.vol.un_an_indice, 0), "Ampleur habituelle des variations, à la hausse comme à la baisse"],
          ["Volatilité en ce moment", pcF(R.vol.actuelle, 0), "", `Plus élevée que ${fr(rang * 100, 0)} % des séances des ${fr(R.annees, 0)} dernières années`],
          ["Pire baisse", pcF(R.repli_max, 0), pcF(R.repli_max_indice, 0), "Du plus haut au plus bas"],
          ["Baisse actuelle", pcF(R.repli_actuel), "", "Écart avec le dernier record"]])
        + `<h3>Peut-on se fier à cette VaR ?</h3><p>Sur les ${R.var.jours} dernières séances, la perte prévue a été dépassée <b>${R.var.depassements} fois</b>, pour ${fr(R.var.attendus, 1)} attendues. ${R.var.feu === "vert" || R.var.depassements <= 4 ? "C'est compatible avec un modèle juste." : R.var.depassements <= 9 ? "C'est plus que prévu : la perte réelle peut être plus forte que le chiffre affiché." : "C'est beaucoup trop : ce modèle sous-estime le risque de cette action."} Une banque ferait le même contrôle, imposé par les règles de Bâle.</p>`;
    },
    durees: () => titre("Perte selon la durée", `Parmi toutes les périodes possibles depuis ${fr(R.annees, 0)} ans, combien ont fini en perte ? Garder plus longtemps réduit souvent cette fréquence, sans jamais la garantir nulle.`)
      + tab(["Durée de détention", "Finie en perte", I, "Résultat médian", "1 fois sur 20, pire que", "Pire cas"], R.durees.map(d => [d.nom, `<b>${pcF(d.frequence, 0)}</b>`, pcF(d.frequence_indice, 0), pctTxt(d.median), pctTxt(d.mauvais), pctTxt(d.pire)]))
      + `<p class="note-a">Ces périodes se chevauchent : sur ${fr(R.annees, 0)} ans, il n'y a que ${Math.floor(R.annees / 5)} période${R.annees >= 10 ? "s" : ""} de 5 ans vraiment séparée${R.annees >= 10 ? "s" : ""}. Un 0 % sur les longues durées veut dire « jamais vu sur cet historique », pas « impossible ». Dividendes réinvestis, avant frais et impôts.</p>`,
    budget: () => titre("Combien investir ?", "Pars de la perte que tu peux supporter, pas du gain que tu espères. Déplace le curseur : le montant s'ajuste au risque de cette action.")
      + `<label class="rq-curseur">Je ne veux pas perdre plus de <output id="bg-v"></output><input type="range" id="bg-r" min="50" max="5000" step="50" value="${fi.budget}"></label><div id="bg-t"></div>
        <p class="note-a">Les trois montants viennent de pertes différentes : la VaR 99 % de demain, le pire mois sur cent et la pire baisse des ${fr(R.annees, 0)} dernières années. Une perte plus forte reste possible. Ce calcul ne tient compte ni du change ni du reste de tes placements, et ce n'est pas un conseil d'investissement.</p>`,
    crises: () => titre("Crises et grosses baisses", "Le passé ne se répète pas à l'identique, mais il montre l'ordre de grandeur à encaisser et le temps qu'il faut pour s'en remettre.")
      + `<h3>Pendant les krachs</h3>` + (R.crises.length ? tab(["Épisode", N, I, "Écart"], R.crises.map(x => [x.nom, `<b class="${sens(x.action)}">${pctTxt(x.action, 0)}</b>`, pctTxt(x.indice, 0), x.action > x.indice ? "a mieux résisté" : "a plus souffert"])) : `<p class="note-a">L'action n'était pas encore cotée pendant ces épisodes.</p>`)
      + `<h3>Les plus grosses baisses depuis ${fr(R.annees, 0)} ans</h3>` + tab(["Plus haut", "Plus bas", "Baisse", "Durée de la chute", "Temps pour revenir au plus haut"], R.episodes.map(e => [dateFR(e.debut), dateFR(e.creux), `<b class="baisse">${pcF(e.perte, 0)}</b>`, dureeTxt(e.jours_baisse), e.jours_total == null ? "pas encore revenue" : dureeTxt(e.jours_total)])),
    marche: () => { const m = R.marche; return titre("Quand le marché baisse", m.beta == null ? "Pas assez de données communes avec l'indice." : `Les pires jours de l'indice ${I} (1 sur 20, ${pcF(m.pires_jours_indice)} en moyenne), ${N} a fait ${pcF(m.pires_jours_action)} en moyenne et a baissé ${pcF(m.baisse_ensemble, 0)} du temps.`)
      + (m.beta == null ? "" : tab(["", "Valeur", "Ce que ça veut dire"], [["Bêta", fr(m.beta, 2), `Quand l'indice bouge de 1 %, l'action bouge en moyenne de ${fr(m.beta, 2)} %`], ["Bêta quand l'indice monte", fr(m.beta_hausse, 2), "Part de la hausse dont elle profite"],
        ["Bêta quand l'indice baisse", fr(m.beta_baisse, 2), m.beta_baisse > m.beta_hausse + .15 ? "Plus élevé qu'à la hausse : elle suit surtout les mauvaises semaines" : "Part de la baisse qu'elle subit"],
        ["Risque venu du marché", pcF(m.r2, 0), "Le reste est propre à l'entreprise : on le réduit en détenant plusieurs actions"]])
      + `<h3>Et si le marché chutait ?</h3>` + tab(["Baisse de l'indice", ...R.scenarios.map(s => pcF(s.marche, 0))], [["Baisse probable de l'action", ...R.scenarios.map(s => `<b class="${sens(s.action)}">${pcF(s.action, 0)}</b>`)]])
      + `<p class="note-a">Estimation à partir du bêta mesuré les semaines de baisse, sur 5 ans. Dans un vrai krach, les actions baissent souvent ensemble plus que ce calcul ne le dit.</p>`); },
    sauts: () => { const s = R.sauts, l = R.liquidite; return titre("Sauts de cours et liquidité", "Une nouvelle peut tomber quand la bourse est fermée. L'action ouvre alors directement plus bas, et un ordre stop est exécuté à ce nouveau prix, pas à celui que tu avais fixé.")
      + tab(["", "Valeur", "Ce que ça veut dire"], [["Ouvertures à −3 % ou pire", `${fr(s.par_an, 1)} par an`, "Écart entre la clôture de la veille et l'ouverture"], ["Pire ouverture", `<b class="baisse">${pcF(s.pire)}</b>`, dateFR(s.pire_date)],
        ["Part du risque hors séance", pcF(s.part, 0), "Part des variations qui a lieu quand tu ne peux pas vendre"], ["Échanges d'une séance", l.par_jour > 0 ? argent(l.par_jour) : "—", "Montant médian des 60 dernières séances, dans la devise de cotation"],
        ["Vendre pour 1 million", l.un_million == null ? "—" : l.un_million < 1 ? "moins d'une séance" : `${fr(l.un_million, 0)} séances`, "Sans dépasser 20 % des échanges du jour, pour ne pas faire baisser le cours"]])
      + `<h3>Les cinq pires ouvertures</h3>` + tab(["Date", "Écart à l'ouverture"], s.derniers.map(x => [dateFR(x.date), `<b class="baisse">${pcF(x.saut)}</b>`])); },
  };
  z.innerHTML = blocs[c]() ;
  if (c === "budget") {
    const calc = () => { fi.budget = +$("bg-r").value; $("bg-v").textContent = fr(fi.budget, 0) + " €";
      const l = [["en un très mauvais jour", R.var.demain], ["en un très mauvais mois", -R.mois_noir], ["si la pire baisse se répète", -R.repli_max]];
      $("bg-t").innerHTML = tab(["Pour ne pas perdre plus de " + fr(fi.budget, 0) + " €", "Perte retenue", "Montant maximal à investir"], l.map(([t, p]) => [t, "−" + pcF(p), `<b>${fr(fi.budget / p, 0)} €</b>`])); };
    $("bg-r").addEventListener("input", calc); calc();
  }
}

// ---------------------------------------------------------------- Commandes
$("fi-periodes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; fi.periode = b.dataset.p; $("fi-periodes").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); dessinerFiche(); });
$("fi-type").addEventListener("change", () => { fi.type = $("fi-type").value; dessinerFiche(); });
$("fi-indic").addEventListener("change", (e) => { e.target.checked ? fi.indic.add(e.target.value) : fi.indic.delete(e.target.value); dessinerFiche(); });
$("fi-comparer").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return; const q = e.target.value.trim(); if (!q) return;
  const a = chercher(q)[0] || { ticker: q.toUpperCase(), nom: q.toUpperCase() }; e.target.value = "";
  if (a.ticker === fi.a.ticker || fi.comp.some(c => c.ticker === a.ticker) || fi.comp.length >= 3) return;
  fi.comp.push({ ticker: a.ticker, nom: a.nom }); dessinerFiche();
});
$("fi-graphique").addEventListener("click", (e) => { const b = e.target.closest("[data-retirer]"); if (b) { fi.comp = fi.comp.filter(c => c.ticker !== b.dataset.retirer); dessinerFiche(); } });
$("fi-actions").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-f]"); if (!b) return;
  if ("rapport" in b.dataset && !nomRapport) { $("fi-msg").textContent = "Le rapport n'est pas encore prêt."; return; }
  if (b.dataset.f === "actualiser") return relancer(true);
  $(b.dataset.f).click();
});
new MutationObserver(() => { $("fi-msg").textContent = $("message-export").textContent; }).observe($("message-export"), { childList: true, characterData: true, subtree: true });
new MutationObserver(() => { if (!$("panneau-graphique").classList.contains("ouvert") && !$("outils").classList.contains("ouvert")) $("rappel-journal").hidden = true; }).observe($("panneau-graphique"), { attributes: true, attributeFilter: ["class"] });

// ---------------------------------------------------------------- Menus déroulants
const fermerMenus = (sauf) => document.querySelectorAll(".menu.ouvert").forEach(m => { if (m !== sauf) { m.classList.remove("ouvert"); m.querySelector(".menu-t").setAttribute("aria-expanded", "false"); } });
document.addEventListener("click", (e) => {
  const t = e.target.closest(".menu-t"), m = e.target.closest(".menu");
  if (t) { fermerMenus(m); t.setAttribute("aria-expanded", m.classList.toggle("ouvert")); }
  else if (!m) fermerMenus();
  else if (e.target.closest(".menu-l button:not([data-reste]):not([data-f=''])") && !e.target.closest("#filtre")) fermerMenus();
});
$("mode").addEventListener("mouseover", (e) => { const m = e.target.closest(".menu"); if (m && !m.classList.contains("ouvert") && $("mode").querySelector(".menu.ouvert")) m.querySelector(".menu-t").click(); });
document.addEventListener("keydown", (e) => {
  const m = document.querySelector(".menu.ouvert"); if (!m) return;
  if (e.key === "Escape") { const t = m.querySelector(".menu-t"); fermerMenus(); t.focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { const l = [...m.querySelectorAll(".menu-l button, .menu-l input")]; if (!l.length) return; e.preventDefault(); const i = l.indexOf(document.activeElement); l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length].focus(); }
});
document.body.dataset.mode = mode;

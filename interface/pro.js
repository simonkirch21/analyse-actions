// =====================================================================
// Outils « pro » de l'application (chargé après le script principal :
// utilise ses fonctions globales $, fr, pctTxt, sens, echapper, mini, chercher…)
// =====================================================================

const couleur = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const allerMode = (m) => document.querySelector(`#mode button[data-m="${m}"]`).click();

// Appelée par le script principal à l'ouverture d'un écran
window.ouvertureModePro = function (m) {
  if (m === "carte") chargerCarte();
  if (m === "marches") chargerMarches();
  if (PANNEAUX[m] === "poste") ouvrirPoste(m);
  if (m === "dcf" && window.ouvertureDCF) ouvertureDCF();
  if (window.ouvertureOutils2) ouvertureOutils2(m);
  if (window.ouvertureRisque) ouvertureRisque(m);
  if (window.ouvertureDocuments) ouvertureDocuments(m);
  if (m === "options" && !opEtat.ticker) chargerOptions("AAPL", "Apple");
};

// Indicateurs techniques (utilisés par fiche.js)
function moyenne(c, n) { const r = []; let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; r.push(i >= n - 1 ? s / n : null); } return r; }
function ecartType(c, n, m) { return c.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += (c[k] - m[i]) ** 2; return Math.sqrt(s / n); }); }
function rsi(c, n = 14) {
  const r = [null]; let h = 0, b = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    h = i <= n ? h + up / n : (h * (n - 1) + up) / n; b = i <= n ? b + dn / n : (b * (n - 1) + dn) / n;
    r.push(i < n ? null : 100 - 100 / (1 + h / (b || 1e-9)));
  }
  return r;
}

// =====================================================================
// 2. CARTE DU MARCHÉ (treemap)
// =====================================================================
let carteUnivers = "cac";
function couleurVariation(v) {
  if (v == null) return "#1C2C33";
  const t = Math.max(-1, Math.min(1, v / 0.03));
  const mel = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const neutre = [43, 48, 54], rouge = [194, 59, 59], vert = [47, 163, 111];
  const c = t < 0 ? mel(neutre, rouge, Math.sqrt(-t)) : mel(neutre, vert, Math.sqrt(t));
  return `rgb(${c.join(",")})`;
}
// Algorithme « squarified » (Bruls, Huizing, van Wijk) : des rectangles aussi carrés que possible
function squarifier(valeurs, x, y, w, h) {
  const total = valeurs.reduce((s, v) => s + v.valeur, 0) || 1, res = [];
  const items = valeurs.map(v => ({ ...v, aire: v.valeur / total * w * h })).sort((a, b) => b.aire - a.aire);
  let rx = x, ry = y, rw = w, rh = h, ligne = [];
  const pire = (l, cote) => { const s = l.reduce((t, i) => t + i.aire, 0), mx = Math.max(...l.map(i => i.aire)), mn = Math.min(...l.map(i => i.aire));
    return Math.max(cote * cote * mx / (s * s), s * s / (cote * cote * mn)); };
  const poser = () => {
    const s = ligne.reduce((t, i) => t + i.aire, 0);
    if (rw >= rh) { const lw = s / rh; let yy = ry; ligne.forEach(i => { const hh = i.aire / lw; res.push({ ...i, x: rx, y: yy, w: lw, h: hh }); yy += hh; }); rx += lw; rw -= lw; }
    else { const lh = s / rw; let xx = rx; ligne.forEach(i => { const ww = i.aire / lh; res.push({ ...i, x: xx, y: ry, w: ww, h: lh }); xx += ww; }); ry += lh; rh -= lh; }
    ligne = [];
  };
  items.forEach(it => {
    const cote = Math.min(rw, rh);
    if (!ligne.length || pire([...ligne, it], cote) <= pire(ligne, cote)) ligne.push(it); else { poser(); ligne.push(it); }
  });
  if (ligne.length) poser();
  return res;
}
async function chargerCarte(zone = $("carte-zone"), univers = carteUnivers, mini = false) {
  zone.innerHTML = `<p class="note-a" style="padding:12px">Chargement de la carte…</p>`;
  let d;
  for (let essai = 0; essai < 30; essai++) {
    try { const r = await fetch(`/api/marche/carte?univers=${univers}`); d = await r.json(); if (r.ok) break; }
    catch {}
    zone.innerHTML = `<p class="note-a" style="padding:12px">${echapper((d && d.erreur) || "Préparation des données…")}</p>`;
    await new Promise(r => setTimeout(r, 4000));
  }
  if (!Array.isArray(d)) return;
  dessinerCarte(zone, d, mini);
  if (!mini) {
    const avec = d.filter(x => x.var_jour != null), hausse = avec.filter(x => x.var_jour > 0).length;
    const moy = avec.reduce((s, x) => s + x.var_jour * x.capi, 0) / (avec.reduce((s, x) => s + x.capi, 0) || 1);
    $("carte-resume").innerHTML = `${hausse} en hausse, ${avec.length - hausse} en baisse · variation moyenne pondérée <b class="${sens(moy)}">${pctTxt(moy, 2)}</b>`;
  }
}
function dessinerCarte(zone, d, mini) {
  const W = zone.clientWidth, H = zone.clientHeight;
  const secteurs = {};
  d.forEach(x => (secteurs[x.secteur] = secteurs[x.secteur] || []).push(x));
  const blocs = squarifier(Object.entries(secteurs).map(([s, l]) => ({ nom: s, valeur: l.reduce((t, x) => t + x.capi, 0), liste: l })), 0, 0, W, H);
  let html = "";
  blocs.forEach(b => {
    html += `<div class="tm-secteur" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px">${!mini && b.w > 70 && b.h > 30 ? `<div class="tm-nom">${echapper(b.nom)}</div>` : ""}`;
    const haut = !mini && b.h > 40 ? 14 : 0;
    squarifier(b.liste.map(x => ({ ...x, valeur: x.capi })), 0, haut, b.w, b.h - haut).forEach(c => {
      const cl = c.w < 34 || c.h < 22 ? "minuscule" : c.w < 64 || c.h < 40 ? "petit" : "";
      html += `<div class="tm-case ${cl}" data-t="${echapper(c.ticker)}" data-n="${echapper(c.nom)}" data-v="${c.var_jour ?? ""}" data-c="${c.capi}"
        style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px;background:${couleurVariation(c.var_jour)}">
        <b>${echapper(c.ticker.replace(/\.(PA|AS|BR|MI|LS|IR|OL)$/, ""))}</b><span>${c.var_jour == null ? "" : pctTxt(c.var_jour, 2)}</span></div>`;
    });
    html += "</div>";
  });
  zone.innerHTML = html;
}
let bulle = null;
document.addEventListener("mousemove", (e) => {
  const c = e.target.closest && e.target.closest(".tm-case");
  if (!c) { if (bulle) bulle.style.display = "none"; return; }
  if (!bulle) { bulle = document.createElement("div"); bulle.className = "tm-bulle"; document.body.appendChild(bulle); }
  const v = c.dataset.v === "" ? null : +c.dataset.v;
  bulle.innerHTML = `<b>${echapper(c.dataset.n)}</b> <span class="note-a">${echapper(c.dataset.t)}</span><br>
    Capitalisation : ${fr(+c.dataset.c / 1e9, 0)} Md € · Séance : <b class="${sens(v)}">${v == null ? "—" : pctTxt(v, 2)}</b>`;
  bulle.style.display = "block"; bulle.style.left = Math.min(e.clientX + 14, innerWidth - 300) + "px"; bulle.style.top = (e.clientY + 14) + "px";
});
document.addEventListener("click", (e) => {
  const c = e.target.closest && e.target.closest(".tm-case"); if (!c) return;
  if (bulle) bulle.style.display = "none";
  allerMode("simple"); lancerAnalyse({ ticker: c.dataset.t, nom: c.dataset.n, place: "" }, false);
});
$("carte-univers").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return;
  carteUnivers = b.dataset.u; $("carte-univers").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); chargerCarte(); });
window.addEventListener("resize", () => { if (mode === "carte") chargerCarte(); });

// =====================================================================
// 3. DEVISES, MATIÈRES PREMIÈRES, CRYPTOS
// =====================================================================
async function chargerMarches() {
  try {
    const d = await (await fetch("/api/marche/actifs")).json();
    $("marches-contenu").innerHTML = `<table class="t-ind t-actifs">` + d.map(g => `<tbody><tr class="groupe"><th>${echapper(g.groupe)}</th><th>Dernier</th><th>Jour</th><th>1 an</th><th title="Ampleur habituelle des variations, ramenée à un an">Volatilité</th><th>Sur 1 an</th></tr>` +
      g.actifs.map(a => `<tr class="indice" data-c="${echapper(a.code)}" data-n="${echapper(a.nom)}" title="${echapper(a.aide)}"><td>${echapper(a.nom)} <small>${echapper(a.unite)}</small></td>
        <td>${fr(a.dernier, a.dernier < 10 ? 4 : 2)}</td><td class="${sens(a.var_jour)}">${pctTxt(a.var_jour, 2)}</td><td class="${sens(a.var_1an)}">${pctTxt(a.var_1an, 0)}</td><td>${fr(a.vol * 100, 0)} %</td><td>${mini(a.mini)}</td></tr>`).join("") + "</tbody>").join("") + "</table>";
  } catch { $("marches-contenu").innerHTML = `<p class="erreur">Données indisponibles.</p>`; }
}
$("marches-contenu").addEventListener("click", (e) => { const c = e.target.closest(".indice"); if (c) ouvrirGraphique(c.dataset.c, c.dataset.n); });

// =====================================================================
// 4. OPTIONS COTÉES
// =====================================================================
const opEtat = { ticker: null, nom: "" };
async function chargerOptions(ticker, nom, echeance = "") {
  if (mode !== "options") allerMode("options");
  opEtat.ticker = ticker; opEtat.nom = nom || ticker;
  $("op-titre").textContent = `Options cotées · ${opEtat.nom}`;
  $("op-contenu").innerHTML = `<p class="note-a">Chargement de la chaîne d'options…</p>`;
  const r = await fetch(`/api/options/${encodeURIComponent(ticker)}${echeance ? "?echeance=" + echeance : ""}`);
  const d = await r.json();
  if (d.erreur) { $("op-contenu").innerHTML = `<p class="erreur">${echapper(d.erreur)}</p>`; return; }
  const parK = new Map();
  d.calls.forEach(c => parK.set(c.strike, { k: c.strike, c }));
  d.puts.forEach(p => parK.set(p.strike, { ...(parK.get(p.strike) || { k: p.strike }), p }));
  const lignes = [...parK.values()].sort((a, b) => a.k - b.k);
  const atm = lignes.reduce((m, l) => Math.abs(l.k - d.cours) < Math.abs(m.k - d.cours) ? l : m, lignes[0]);
  const cel = (o, cote) => o ? `<td class="${o.dans_la_monnaie ? "itm" : ""}">${fr(o.dernier)}</td><td class="${o.dans_la_monnaie ? "itm" : ""}">${fr(o.achat)} / ${fr(o.vente)}</td>
      <td class="${o.dans_la_monnaie ? "itm" : ""}">${o.vol_implicite ? fr(o.vol_implicite * 100, 1) + " %" : "—"}</td><td class="${o.dans_la_monnaie ? "itm" : ""}">${fr(o.prix_bs)}</td>
      <td class="${o.dans_la_monnaie ? "itm" : ""}">${fr(o.volume, 0)}</td>` : `<td></td><td></td><td></td><td></td><td></td>`;
  $("op-contenu").innerHTML = `
    <div class="op-tete champs">
      <label>Échéance<select id="op-echeance">${d.echeances.map(e => `<option value="${e}" ${e === d.echeance ? "selected" : ""}>${new Date(e).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</option>`).join("")}</select></label>
      <div class="kpis-s" style="flex:1;margin:0">
        <div><div class="l">Cours</div><div class="v">${fr(d.cours)} $</div></div>
        <div><div class="l">Jours restants</div><div class="v">${d.jours}</div></div>
        <div><div class="l">Volatilité historique</div><div class="v">${fr(d.vol_historique * 100, 1)} %</div></div>
        <div><div class="l">Volatilité implicite</div><div class="v">${d.vol_implicite_atm ? fr(d.vol_implicite_atm * 100, 1) + " %" : "—"}</div></div></div>
    </div>
    <div class="lecture-s">${d.lecture.map(x => `<p>${echapper(x)}</p>`).join("")}</div>
    <h3>Sourire de volatilité</h3><svg id="op-sourire" class="svg-courbes" viewBox="0 0 1000 260" preserveAspectRatio="none" style="height:260px"></svg>
    <p class="note-a">Volatilité implicite selon le prix d'exercice (calls en bleu, puts en orange ; trait vertical : cours actuel).
      Si la loi normale de Black-Scholes était exacte, la courbe serait plate : le « sourire » montre que le marché paie plus cher la protection contre les fortes baisses.</p>
    <h3>Chaîne d'options</h3>
    <div style="overflow-x:auto"><table class="t-options"><tr><th colspan="5">Calls (droit d'acheter)</th><th></th><th colspan="5" class="sep">Puts (droit de vendre)</th></tr>
      <tr><th>Dernier</th><th>Achat / vente</th><th>Vol. impl.</th><th>Black-Scholes</th><th>Volume</th><th style="text-align:center">Prix d'exercice</th>
          <th class="sep">Dernier</th><th>Achat / vente</th><th>Vol. impl.</th><th>Black-Scholes</th><th>Volume</th></tr>
      ${lignes.map(l => `<tr class="${l === atm ? "atm" : ""}">${cel(l.c)}<td class="k">${fr(l.k)}</td>${cel(l.p).replace("<td", '<td class="sep"')}</tr>`).join("")}</table></div>
    <p class="note-a">Prix en dollars par action (un contrat porte sur 100 actions). Surlignées : options « dans la monnaie », qui
      auraient une valeur si elles étaient exercées aujourd'hui. Colonne Black-Scholes : prix théorique avec la volatilité historique.</p>`;
  $("op-echeance").addEventListener("change", (e) => chargerOptions(opEtat.ticker, opEtat.nom, e.target.value));
  dessinerSourire(d);
}
function dessinerSourire(d) {
  const svg = $("op-sourire"), W = Math.max(420, svg.clientWidth || 1000), H = 260, g = 56, b = 26, h = 10;
  const pts = (l) => l.filter(o => o.vol_implicite && o.vol_implicite < 2).map(o => [o.strike, o.vol_implicite * 100]);
  const c = pts(d.calls), p = pts(d.puts), tous = c.concat(p); if (tous.length < 2) { svg.innerHTML = ""; return; }
  const xs = tous.map(t => t[0]), ys = tous.map(t => t[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.max(0, Math.min(...ys) - 3), y1 = Math.max(...ys) + 3;
  const X = v => g + (v - x0) / (x1 - x0) * (W - g - 10), Y = v => h + (1 - (v - y0) / (y1 - y0)) * (H - h - b);
  let out = "";
  for (let k = 0; k <= 4; k++) { const v = y0 + (y1 - y0) * k / 4; out += `<line class="grille" x1="${g}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${g - 6}" y="${Y(v) + 4}" text-anchor="end">${fr(v, 0)} %</text>`; }
  for (let k = 0; k <= 5; k++) { const v = x0 + (x1 - x0) * k / 5; out += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle">${fr(v, 0)} $</text>`; }
  out += `<line x1="${X(d.cours)}" x2="${X(d.cours)}" y1="${h}" y2="${H - b}" stroke="var(--doux)" stroke-dasharray="4 4"/>`;
  const trace = (l, coul) => l.length ? `<path d="${l.map((t, i) => `${i ? "L" : "M"}${X(t[0])},${Y(t[1])}`).join("")}" fill="none" stroke="${coul}" stroke-width="2"/>` +
    l.map(t => `<circle cx="${X(t[0])}" cy="${Y(t[1])}" r="2.5" fill="${coul}"/>`).join("") : "";
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = out + trace(c, "var(--s1)") + trace(p, "var(--s2)");
}

// =====================================================================
// 5. ÉCONOMIE : COURBE DES TAUX ET CALENDRIER
// =====================================================================
let tauxDonnees = null, tauxChoix = 0;
async function afficherCourbeTaux() {
  const z = $("macro-contenu");
  if (!tauxDonnees) {
    z.innerHTML = `<p class="note-a">Chargement des courbes de taux…</p>`;
    try { tauxDonnees = await (await fetch("/api/taux")).json(); if (tauxDonnees.erreur) throw 0; }
    catch { tauxDonnees = null; z.innerHTML = `<p class="erreur">Données indisponibles.</p>`; return; }
  }
  const T = tauxDonnees, c = T.courbes[tauxChoix] || T.courbes[0];
  const coul = ["var(--s1)", "var(--s2)", "var(--doux)", "var(--bord)"];
  z.innerHTML = `
    <p class="aide">La courbe des taux relie le taux auquel un État emprunte à la durée de l'emprunt (de 3 mois à 30 ans).
      Normalement elle <b>monte</b> : prêter longtemps est plus risqué, donc mieux payé. Quand elle s'<b>inverse</b> (taux courts
      au-dessus des taux longs), les marchés anticipent des baisses de taux, souvent à cause d'un ralentissement : aux États-Unis,
      presque toutes les récessions depuis 50 ans ont été précédées d'une inversion.</p>
    <div class="onglets" id="taux-choix">${T.courbes.map((x, i) => `<button data-i="${i}" class="${i === tauxChoix ? "on" : ""}">${echapper(x.nom)}</button>`).join("")}</div>
    <div class="legende">${Object.keys(c.instantanes).map((k, j) => `<span style="--c:${coul[j]}">${echapper(k)}</span>`).join("")}</div>
    <svg id="taux-svg" class="svg-courbes" viewBox="0 0 1000 300" preserveAspectRatio="none"></svg>
    <h3>Écart entre les taux à 10 ans et à 2 ans</h3>
    <div class="legende">${T.ecarts.map((e, j) => `<span style="--c:${COULEURS_M[j]}">${echapper(e.nom)}</span>`).join("")}<span style="--c:var(--rouge)">Zéro : en dessous, courbe inversée</span></div>
    <svg id="ecart-svg" class="svg-courbes" viewBox="0 0 1000 300" preserveAspectRatio="none"></svg>
    <div class="lecture-s"><b>Ce qu'il faut retenir</b>${T.lecture.map(x => `<p>${x}</p>`).join("")}</div>
    <p class="note-a">Sources : Trésor américain (FRED) et Banque centrale européenne (courbes des emprunts d'État de la zone euro).</p>`;
  // Courbe : abscisse = échéance (échelle racine carrée pour lisibilité)
  const svg = $("taux-svg"), W = Math.max(420, svg.clientWidth || 1000), H = Math.max(160, svg.clientHeight || 300), g = 56, b = 30, h = 12;
  const ans = T.annees, xs = ans.map(a => Math.sqrt(a)), xmin = Math.min(...xs), xmax = Math.max(...xs);
  const vals = Object.values(c.instantanes).flat().filter(v => v != null);
  const y0 = Math.floor(Math.min(...vals) * 2) / 2 - 0.25, y1 = Math.ceil(Math.max(...vals) * 2) / 2 + 0.25;
  const X = i => g + (xs[i] - xmin) / (xmax - xmin) * (W - g - 20), Y = v => h + (1 - (v - y0) / (y1 - y0)) * (H - h - b);
  let out = "";
  for (let k = 0; k <= 4; k++) { const v = y0 + (y1 - y0) * k / 4; out += `<line class="grille" x1="${g}" x2="${W - 20}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${g - 6}" y="${Y(v) + 4}" text-anchor="end">${fr(v, 1)} %</text>`; }
  const court = (e) => e.replace(" mois", " M").replace(" ans", " A").replace(" an", " A");
  T.echeances.forEach((e, i) => out += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${court(e)}</text>`);
  Object.values(c.instantanes).reverse().forEach((serie, jj, arr) => {
    const j = arr.length - 1 - jj, pts = serie.map((v, i) => v == null ? null : [X(i), Y(v)]).filter(Boolean);
    out += `<path d="${pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join("")}" fill="none" stroke="${coul[j]}" stroke-width="${j === 0 ? 3 : 1.6}"/>`;
    if (j === 0) out += pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${coul[0]}"/><text x="${p[0]}" y="${p[1] - 10}" text-anchor="middle" style="fill:var(--texte)">${fr(serie.filter(v => v != null)[i], 2)}</text>`).join("");
  });
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = out;
  const ecarts = Object.fromEntries(T.ecarts.map(e => [e.nom, e.points]));
  courbes($("ecart-svg"), ecarts, COULEURS_M, null, { unite: " pt", decimales: 1, depuisZero: false, repere: 0, pointilles: false });
  $("taux-choix").addEventListener("click", (e) => { const bt = e.target.closest("button"); if (!bt) return; tauxChoix = +bt.dataset.i; afficherCourbeTaux(); });
}

let calDonnees = null, calFiltre = { imp: "High", zone: "princ" };
async function afficherCalendrier() {
  const z = $("macro-contenu");
  if (!calDonnees) {
    z.innerHTML = `<p class="note-a">Chargement du calendrier…</p>`;
    try { calDonnees = await (await fetch("/api/calendrier")).json(); if (calDonnees.erreur) throw 0; }
    catch { calDonnees = null; z.innerHTML = `<p class="erreur">Calendrier indisponible.</p>`; return; }
  }
  const imp = { High: 3, Medium: 2, Low: 1, Holiday: 0 };
  const ev = calDonnees.evenements.filter(e =>
    (calFiltre.imp === "tous" || imp[e.niveau] >= imp[calFiltre.imp]) &&
    (calFiltre.zone === "tous" || ["USD", "EUR", "CNY", "GBP", "JPY"].includes(e.code_pays)));
  const parJour = {};
  ev.forEach(e => (parJour[e.date] = parJour[e.date] || []).push(e));
  const etoiles = (n) => `<span class="imp">${"●".repeat(imp[n] || 0).split("").map((x, i) => `<span class="${n === "High" ? "r" : "o"}">${x}</span>`).join("")}${"●".repeat(3 - (imp[n] || 0))}</span>`;
  let tableau = $("cal-palettes"); const neuf = !tableau; if (neuf) { tableau = document.createElement("div"); tableau.id = "cal-palettes"; }
  z.innerHTML = `<div id="cal-place"></div><h3 class="cal-eco">Rendez-vous économiques</h3>
    <p class="aide">Les rendez-vous qui font bouger les marchés : décisions des banques centrales, chiffres de l'inflation et de
      l'emploi, croissance… Quand un chiffre s'écarte de la <b>prévision</b> des économistes, les marchés réagissent souvent fortement.</p>
    <div class="cal-filtres">
      <div class="segment" id="cal-imp"><button data-v="High">Importance forte</button><button data-v="Medium">Moyenne et forte</button><button data-v="tous">Tous</button></div>
      <div class="segment" id="cal-zone"><button data-v="princ">Grandes économies</button><button data-v="tous">Tous les pays</button></div>
    </div>
    ${Object.entries(parJour).map(([j, l]) => `<div class="cal-jour">${new Date(j).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</div>` +
      l.map(e => `<div class="cal-ligne"><span class="h">${e.heure}</span><span class="p">${echapper(e.pays)}</span>
        <span>${echapper(e.titre)}${e.titre !== e.titre_original ? ` <span class="note-a">(${echapper(e.titre_original)})</span>` : ""}</span>
        ${etoiles(e.niveau)}<span class="v">prévu <b>${echapper(e.prevision || "—")}</b></span><span class="v">avant <b>${echapper(e.precedent || "—")}</b></span></div>`).join("")).join("")
      || `<p class="note-a">Aucun événement pour ces filtres.</p>`}
    <p class="note-a">Heures de Paris. Sources : calendrier public Forex Factory (titres traduits pour les plus courants) et Yahoo Finance.</p>`;
  $("cal-place").replaceWith(tableau); if (neuf) Palettes.monter(tableau, calDonnees.resultats || []);      // un filtre ne relance pas les palettes
  ["cal-imp", "cal-zone"].forEach(id => {
    const cle = id === "cal-imp" ? "imp" : "zone";
    $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === calFiltre[cle]));
    $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; calFiltre[cle] = b.dataset.v; afficherCalendrier(); });
  });
}

// =====================================================================
// 6. BARRE DE COMMANDES (⌘K)
// =====================================================================
const COMMANDES = [
  { c: "LVMH", d: "Analyser une action (nom ou ticker)", x: "ex. LVMH, AAPL, Airbus" },
  { c: "G LVMH", d: "Graphique interactif d'une action", x: "G = graphique" },
  { c: "COMP MC.PA KER.PA", d: "Comparer deux actions", x: "COMP" },
  { c: "CARTE", d: "Carte du marché", x: "CARTE CAC · CARTE EU · CARTE SP" },
  { c: "FX", d: "Devises, matières premières et cryptomonnaies", x: "aussi MP, CRYPTO" },
  { c: "ECO", d: "Économie : inflation, taux, chômage, croissance", x: "" },
  { c: "TAUX", d: "Courbe des taux", x: "" },
  { c: "CAL", d: "Calendrier économique et résultats", x: "" },
  { c: "OPT AAPL", d: "Options cotées d'une action américaine", x: "" },
  { c: "DCF MC.PA", d: "Modèle DCF complet d'une action (scénarios, DCF inversé, Excel)", x: "DCF" },
  { c: "DOC MC.PA", d: "Créer un rapport PDF de 8 pages sur une action", x: "" },
  { c: "VAR", d: "Risque du portefeuille : VaR, contrôle des modèles, stress tests", x: "" },
  { c: "ALERTES", d: "Mouvements inhabituels sur les marchés", x: "" },
  { c: "SECT", d: "Tableau de bord des secteurs (médianes, classements)", x: "" },
  { c: "ETF CW8.PA", d: "Analyser un ETF (frais, contenu, PEA), ou ETF A B pour comparer", x: "" },
  { c: "PF", d: "Mon portefeuille", x: "+ AAPL : ajouter au portefeuille" },
  { c: "SUIVI", d: "Liste de suivi et agenda", x: "SUIVRE AAPL : ajouter" },
  { c: "BF", d: "Bourse fictive", x: "ACHAT 10 AIR.PA · VENTE 5 AIR.PA" },
  { c: "SIM", d: "Simulateur d'investissement mensuel", x: "SIM ^FCHI" },
  { c: "FILTRE", d: "Filtre d'actions", x: "" },
  { c: "ACCUEIL", d: "Tableau de bord des marchés", x: "aussi HOME" },
];
let cmdChoix = [], cmdActif = 0;
const resoudre = (txt) => {
  const q = (txt || "").trim(); if (!q) return null;
  return chercher(q)[0] || { ticker: q.toUpperCase(), nom: q.toUpperCase(), place: "" };
};
function ouvrirCmd() { $("cmd-fond").hidden = false; $("cmd-champ").value = ""; majCmd(); setTimeout(() => $("cmd-champ").focus(), 10); }
function fermerCmd() { $("cmd-fond").hidden = true; }
function majCmd() {
  const v = $("cmd-champ").value.trim(), V = v.toUpperCase(), mots = V.split(/\s+/);
  cmdChoix = [];
  const ajouter = (lib, desc, act, groupe = "Commandes") => cmdChoix.push({ lib, desc, act, groupe });
  if (!v) COMMANDES.forEach(c => ajouter(c.c, c.d + (c.x ? ` <span class="x">${c.x}</span>` : ""), () => executerCmd(c.c)));
  else {
    ajouter(v, "Exécuter cette commande", () => executerCmd(v), "Ta saisie");
    COMMANDES.filter(c => c.c.startsWith(mots[0]) && c.c !== V).slice(0, 4).forEach(c => ajouter(c.c, c.d, () => { $("cmd-champ").value = c.c.split(" ")[0] + " "; majCmd(); }));
    const reste = mots.length > 1 && ["G", "OPT", "DCF", "DOC", "SIM", "SUIVRE", "+", "COMP"].includes(mots[0]) ? v.split(/\s+/).slice(-1)[0] : v;
    chercher(reste).slice(0, 7).forEach(a => ajouter(a.ticker, `${echapper(a.nom)} <span class="x">${echapper(a.place)}</span>`,
      () => mots.length > 1 ? executerCmd(v.split(/\s+/).slice(0, -1).join(" ") + " " + a.ticker) : (fermerCmd(), allerMode("simple"), lancerAnalyse(a, false)), "Actions"));
  }
  cmdActif = 0;
  let groupe = null;
  $("cmd-liste").innerHTML = cmdChoix.map((c, i) => {
    const t = c.groupe !== groupe ? `<div class="cmd-groupe">${c.groupe}</div>` : ""; groupe = c.groupe;
    return t + `<div class="cmd-item${i === 0 ? " actif" : ""}" data-i="${i}"><span class="c">${echapper(c.lib)}</span><span class="d">${c.desc}</span></div>`;
  }).join("");
}
async function executerCmd(texte) {
  const t = texte.trim(), m = t.split(/\s+/), C = m[0].toUpperCase(), args = m.slice(1);
  fermerCmd();
  const simple = { ACCUEIL: allerAccueil, HOME: allerAccueil, PF: () => allerMode("portefeuille"), SUIVI: () => allerMode("suivi"),
    BF: () => allerMode("fictifs"), FICTIF: () => allerMode("fictifs"), FILTRE: () => allerMode("screener"),
    ECO: () => { macroTheme = "inflation"; allerMode("macro"); }, TAUX: () => { macroTheme = "courbe"; allerMode("macro"); },
    CAL: () => { macroTheme = "calendrier"; allerMode("macro"); }, FX: () => allerMode("marches"), MP: () => allerMode("marches"),
    CRYPTO: () => allerMode("marches"), MARCHES: () => allerMode("marches"), AIDE: () => { ouvrirCmd(); }, HELP: () => { ouvrirCmd(); } };
  if (simple[C] && !args.length) return simple[C]();
  if (C === "CARTE") { const u = { CAC: "cac", EU: "eu", EURONEXT: "eu", SP: "sp", US: "sp" }[(args[0] || "CAC").toUpperCase()] || "cac";
    carteUnivers = u; $("carte-univers").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.u === u)); return allerMode("carte"); }
  if (C === "G" || C === "GR" || C === "GRAPHIQUE") { const a = resoudre(args.join(" ")) || { ticker: "^FCHI", nom: "CAC 40" }; return ouvrirGraphique(a.ticker, a.nom); }
  const poste = { SPEC: "speculateurs", COT: "speculateurs", SAISON: "saisons", SAISONS: "saisons", TEND: "tendances", TENDANCES: "tendances", PUB: "publications", RESULTATS: "publications" }[C];
  if (poste) { const a = args.length ? resoudre(args.join(" ")) : null; if (a) po.action = a; return allerMode(poste); }
  if (C === "DOC") { const a = args.length ? resoudre(args.join(" ")) : null; allerMode("documents"); if (a) choisirActionDoc(a); return; }
  if (C === "VAR" || C === "RISQUE") { allerMode("risque"); return ongletRisque("mesure"); }
  if (C === "ALERTES" || C === "VIGIE") { allerMode("risque"); return ongletRisque("vigie"); }
  if (C === "SECT" || C === "SECTEURS") return allerMode("secteurs");
  if (C === "ETF") { allerMode("etf"); if (args[0]) { $("etf-a").value = args[0].toUpperCase(); $("etf-b").value = (args[1] || "").toUpperCase(); chargerETF(); } return; }
  if (C === "DCF") { const a = resoudre(args.join(" ")); if (a) return ouvrirDCF(a.ticker, a.nom); return allerMode("dcf"); }
  if (C === "OPT" || C === "OPTIONS") { const a = resoudre(args.join(" ")); if (a) return chargerOptions(a.ticker, a.nom); return allerMode("options"); }
  if (C === "COMP" && args.length >= 2) return comparerDepuis(resoudre(args[0]), resoudre(args[1]));
  if (C === "SIM") { allerMode("simulateur"); const a = resoudre(args.join(" ")); if (a) choisirActifSim(a.ticker, a.nom); return; }
  if (C === "SUIVRE" && args.length) { const a = resoudre(args.join(" ")); await ajouterAuSuivi(a); return allerMode("suivi"); }
  if (C === "+" && args.length) { ajouterAuPf(resoudre(args.join(" "))); return allerMode("portefeuille"); }
  if ((C === "ACHAT" || C === "VENTE") && args.length >= 2) {
    const q = +args[0], a = resoudre(args.slice(1).join(" "));
    allerMode("fictifs");
    let l = []; try { l = await (await fetch("/api/fictifs")).json(); } catch {}
    if (!Array.isArray(l) || !l.length) return alert("Crée d'abord un portefeuille fictif.");
    const id = fxCourant || l[0].id;
    const r = await (await fetch(`/api/fictifs/${id}/ordre`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sens: C === "ACHAT" ? "achat" : "vente", ticker: a.ticker, nom: a.nom, quantite: q }) })).json();
    await chargerFictifs();
    const msg = $("fx-message"); if (msg) { msg.className = r.erreur ? "err" : "ok"; msg.textContent = r.erreur || `Ordre exécuté : ${C === "ACHAT" ? "achat" : "vente"} de ${q} ${a.ticker} à ${fr(r.prix)} ${r.devise}.`; }
    return;
  }
  const a = resoudre(t); if (a) { allerMode("simple"); lancerAnalyse(a, false); }
}
$("cmd-champ").addEventListener("input", majCmd);
$("cmd-champ").addEventListener("keydown", (e) => {
  const items = $("cmd-liste").querySelectorAll(".cmd-item");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); cmdActif = (cmdActif + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((x, i) => x.classList.toggle("actif", i === cmdActif)); items[cmdActif]?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") { e.preventDefault(); cmdChoix[cmdActif]?.act(); }
  else if (e.key === "Escape") fermerCmd();
});
$("cmd-liste").addEventListener("click", (e) => { const it = e.target.closest(".cmd-item"); if (it) cmdChoix[+it.dataset.i].act(); });
$("cmd-fond").addEventListener("mousedown", (e) => { if (e.target === $("cmd-fond")) fermerCmd(); });
$("ouvrir-cmd").addEventListener("click", ouvrirCmd);
document.addEventListener("keydown", (e) => {
  if (e.metaKey && e.key.toLowerCase() === "k") { e.preventDefault(); $("cmd-fond").hidden ? ouvrirCmd() : fermerCmd(); }
});

// =====================================================================
// 7. ACCUEIL PERSONNALISABLE
// =====================================================================
const BLOCS_ACCUEIL = [
  { id: "bulletin", nom: "Bulletin de veille, globe et bandeaux" },
  { id: "places", nom: "Houle et places financières" },
  { id: "marches", nom: "Indices et grand graphique" },
  { id: "carte", nom: "Carte du marché (CAC 40)", masque: true },
  { id: "agenda", nom: "Agenda économique de la semaine", masque: true },
  { id: "phares", nom: "Valeurs phares et actualité économique" },
  { id: "suivi", nom: "Ma liste de suivi", masque: true },
  { id: "fictifs", nom: "Mes portefeuilles fictifs", masque: true },
  { id: "palmares", nom: "Hausses, baisses et actions volatiles", masque: true },
];
(function construireAccueil() {
  const acc = $("accueil"), enfants = [...acc.children];
  const trouve = (sel) => enfants.find(e => e.matches(sel));
  const envelopper = (id, elements) => {
    const div = document.createElement("div"); div.className = "bloc-accueil"; div.dataset.bloc = id;
    elements.filter(Boolean).forEach(e => div.appendChild(e)); return div;
  };
  const intro = trouve(".intro"), vitrine = trouve("#vitrine");      // la visite en images, ouverte par un bouton
  const blocs = {
    bulletin: envelopper("bulletin", [trouve(".bulletin")]),
    places: envelopper("places", [trouve(".places")]),
    marches: envelopper("marches", [trouve(".marches")]),
    phares: envelopper("phares", [trouve(".colonnes-a")]),
    palmares: envelopper("palmares", [trouve(".trois-a"), trouve("#note-univers")]),
  };
  const neuf = (id, html) => { const d = document.createElement("div"); d.className = "bloc-accueil"; d.dataset.bloc = id; d.innerHTML = html; return d; };
  blocs.carte = neuf("carte", `<div class="titre-section">Carte du marché <small>CAC 40 · dernière séance</small></div>
    <div class="carte-a"><div id="carte-mini" class="carte-zone mini"></div></div>`);
  blocs.agenda = neuf("agenda", `<div class="titre-section">Cette semaine <small>événements économiques importants</small></div>
    <div class="carte-a"><div id="agenda-mini"><p class="note-a">Chargement…</p></div></div>`);
  blocs.suivi = neuf("suivi", `<div class="titre-section">Ma liste de suivi</div><div class="carte-a"><ul class="mini-liste" id="suivi-mini"><li>Chargement…</li></ul></div>`);
  blocs.fictifs = neuf("fictifs", `<div class="titre-section">Mes portefeuilles fictifs</div><div class="carte-a"><ul class="mini-liste" id="fictifs-mini"><li>Chargement…</li></ul></div>`);
  acc.innerHTML = "";
  if (vitrine) acc.appendChild(vitrine);
  if (intro) acc.appendChild(intro);
  const perso = document.createElement("div");
  perso.innerHTML = `<button class="bouton secondaire perso-bouton" id="perso-ouvrir">Personnaliser l'accueil</button><div id="perso-panneau"></div>`;
  acc.appendChild(perso);
  window.__blocsAccueil = blocs;
  appliquerAccueil();
  $("perso-ouvrir").addEventListener("click", () => {
    const p = $("perso-panneau"); if (p.innerHTML) { p.innerHTML = ""; return; }
    afficherPerso();
  });
})();
function lireConfigAccueil() {
  let c; try { c = JSON.parse(localStorage.getItem("accueil") || "null"); } catch {}
  const defaut = BLOCS_ACCUEIL.map(b => ({ id: b.id, visible: !b.masque }));      // accueil court : le reste est dans les menus
  if (!Array.isArray(c)) return defaut;
  [...BLOCS_ACCUEIL].reverse().forEach(b => { if (!c.some(x => x.id === b.id)) c.unshift({ id: b.id, visible: true }); });
  return c.filter(x => BLOCS_ACCUEIL.some(b => b.id === x.id));
}
function appliquerAccueil() {
  const acc = $("accueil"), cfg = lireConfigAccueil();
  cfg.forEach(c => { const el = window.__blocsAccueil[c.id]; if (el) { el.hidden = !c.visible; acc.appendChild(el); } });
  acc.appendChild($("perso-ouvrir").parentElement);
  const vis = (id) => cfg.find(c => c.id === id)?.visible;
  if (vis("carte") && !$("carte-mini").innerHTML) chargerCarte($("carte-mini"), "cac", true);
  if (vis("agenda")) agendaMini();
  if (vis("suivi")) suiviMini();
  if (vis("fictifs")) fictifsMini();
}
function afficherPerso() {
  const cfg = lireConfigAccueil();
  $("perso-panneau").innerHTML = `<div class="perso-panneau"><b>Blocs de l'accueil</b> <span class="note-a">— coche ceux à afficher, change leur ordre avec les flèches</span>
    <ul>${cfg.map((c, i) => `<li><input type="checkbox" data-i="${i}" ${c.visible ? "checked" : ""}><span>${BLOCS_ACCUEIL.find(b => b.id === c.id).nom}</span>
      <button class="lien" data-h="${i}" aria-label="Monter" ${i === 0 ? "disabled" : ""}>↑</button><button class="lien" data-b="${i}" aria-label="Descendre" ${i === cfg.length - 1 ? "disabled" : ""}>↓</button></li>`).join("")}</ul>
    <button class="lien" id="perso-defaut">Revenir à l'accueil par défaut</button></div>`;
  const sauver = (c) => { try { localStorage.setItem("accueil", JSON.stringify(c)); } catch {} appliquerAccueil(); afficherPerso(); };
  $("perso-panneau").onclick = (e) => {
    const t = e.target, c = lireConfigAccueil();
    if (t.dataset.h) { const i = +t.dataset.h; [c[i - 1], c[i]] = [c[i], c[i - 1]]; sauver(c); }
    else if (t.dataset.b) { const i = +t.dataset.b; [c[i + 1], c[i]] = [c[i], c[i + 1]]; sauver(c); }
    else if (t.id === "perso-defaut") { try { localStorage.removeItem("accueil"); } catch {} appliquerAccueil(); afficherPerso(); }
  };
  $("perso-panneau").onchange = (e) => { if (e.target.dataset.i == null) return; const c = lireConfigAccueil(); c[+e.target.dataset.i].visible = e.target.checked; sauver(c); };
}
async function agendaMini() {
  try {
    const d = await (await fetch("/api/calendrier")).json();
    const ev = (d.evenements || []).filter(e => e.niveau === "High" && ["USD", "EUR", "CNY"].includes(e.code_pays) && e.date >= new Date().toISOString().slice(0, 10)).slice(0, 8);
    $("agenda-mini").innerHTML = ev.length ? `<ul class="mini-liste">${ev.map(e => `<li><span><b>${new Date(e.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })}</b>
      <span class="note-a">${e.heure}</span> ${echapper(e.pays)} · ${echapper(e.titre)}</span><span class="note-a">prévu ${echapper(e.prevision || "—")}</span></li>`).join("")}</ul>
      <button class="lien" onclick="executerCmd('CAL')">Tout le calendrier →</button>` : `<p class="note-a">Aucun événement majeur cette semaine.</p>`;
  } catch { $("agenda-mini").innerHTML = `<p class="note-a">Calendrier indisponible.</p>`; }
}
async function suiviMini() {
  try {
    const d = await (await fetch("/api/suivi/etat")).json();
    $("suivi-mini").innerHTML = (d.lignes || []).map(l => `<li><span><span class="tk">${echapper(l.ticker)}</span> ${echapper(l.nom)}</span>
      <span>${l.dernier != null ? fr(l.dernier) : "…"} <b class="${sens(l.var_jour)}">${l.var_jour != null ? pctTxt(l.var_jour) : ""}</b></span></li>`).join("")
      || `<li class="note-a">Liste vide : ⌘K puis « SUIVRE LVMH » pour suivre une action.</li>`;
  } catch {}
}
async function fictifsMini() {
  try {
    const l = await (await fetch("/api/fictifs")).json();
    $("fictifs-mini").innerHTML = (Array.isArray(l) ? l : []).map(p => `<li><span>${echapper(p.nom)}</span><span>${p.valeur != null ? fr(p.valeur, 0) + " €" : "—"}
      <b class="${sens(p.performance)}">${p.performance != null ? pctTxt(p.performance) : ""}</b></span></li>`).join("")
      || `<li class="note-a">Aucun portefeuille fictif : ⌘K puis « BF » pour en créer un.</li>`;
  } catch {}
}


// ---------- Accessibilité clavier ----------
// Les cases de la carte, les cartes d'indices et les lignes de tableau cliquables sont des <div>/<tr> :
// on les rend atteignables avec Tab et activables avec Entrée ou Espace, comme de vrais boutons.
const CLIQUABLES = ".tm-case, .indice, tr.cliquable";
let _accesPrevu = false;
function rendreAccessibles() {
  _accesPrevu = false;
  document.querySelectorAll(CLIQUABLES).forEach(el => {
    if (el.hasAttribute("tabindex")) return;
    el.tabIndex = 0;
    if (!el.getAttribute("role")) el.setAttribute("role", "button");
    if (el.classList.contains("tm-case") && el.dataset.n)
      el.setAttribute("aria-label", `${el.dataset.n}, séance : ${el.dataset.v === "" ? "variation inconnue" : pctTxt(+el.dataset.v, 2)}`);
  });
}
new MutationObserver(() => { if (!_accesPrevu) { _accesPrevu = true; requestAnimationFrame(rendreAccessibles); } })
  .observe(document.body, { childList: true, subtree: true });
rendreAccessibles();
document.addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(CLIQUABLES)) {
    e.preventDefault(); e.target.click();
  }
});


// =====================================================================
// THÈME CLAIR / SOMBRE / AUTOMATIQUE
// =====================================================================
const THEMES = { sombre: "Thème sombre", clair: "Thème clair", auto: "Thème automatique" };
function themeEffectif() {
  const c = localStorage.getItem("theme") || "sombre";
  return c === "clair" || (c === "auto" && matchMedia("(prefers-color-scheme: light)").matches) ? "light" : "dark";
}
function appliquerThemeRapport() {      // même apparence que l'application (rapport.css) ; le fichier exporté n'est pas modifié
  for (const id of ["rapport", "fi-rapport"]) try {
    const d = $(id).contentDocument; if (!d || !d.head || !d.querySelector("main")) continue;
    d.documentElement.dataset.theme = themeEffectif();
    if (!d.getElementById("style-app")) { const l = d.createElement("link"); l.id = "style-app"; l.rel = "stylesheet"; l.href = "/rapport.css"; d.head.appendChild(l); }
  } catch {}
}
function appliquerTheme() {
  const c = localStorage.getItem("theme") || "sombre";
  document.documentElement.dataset.theme = themeEffectif();
  $("bouton-theme").textContent = THEMES[c];
  $("bouton-theme").title = "Clique pour changer : sombre, clair, ou comme le système";
  dessinerGG();
  appliquerThemeRapport();
  // Les graphiques dessinés en JavaScript relisent les couleurs du thème
  if (window.themeFiche) themeFiche();
  if (mode === "carte" && typeof chargerCarte === "function") chargerCarte();
}
$("bouton-theme").addEventListener("click", () => {
  const ordre = ["sombre", "clair", "auto"], c = localStorage.getItem("theme") || "sombre";
  localStorage.setItem("theme", ordre[(ordre.indexOf(c) + 1) % 3]);
  appliquerTheme();
});
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (localStorage.getItem("theme") === "auto") appliquerTheme(); });
$("rapport").addEventListener("load", appliquerThemeRapport);
appliquerTheme();

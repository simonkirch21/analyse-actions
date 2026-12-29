// =====================================================================
// POSTES DE VEILLE : publications, spéculateurs, saisons, tendances. Et les panneaux de veille de la page d'une action.
// =====================================================================
const po = { type: null, action: null, d: {}, choix: {}, demande: 0, filtre: "Tout", duree: 156, axe: "total", jour: null };
const signe = (x, d = 0, u = "") => x == null ? "—" : (x > 0 ? "+" : "") + fr(x, d).replace("-", "−") + u;
const pcS = (x, d = 1) => x == null ? "—" : signe(x * 100, d, " %");
const jourC = (s) => new Date(s + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const teinte = (v, max = 60) => `color-mix(in srgb, var(${v >= 0 ? "--eu" : "--rouge"}) ${Math.min(max, Math.max(0, Math.abs(v) * max)).toFixed(0)}%, var(--case))`;      // v entre −1 et 1
const barreC = (v, max = 100) => { const l = Math.min(50, Math.abs(v || 0) / max * 50); return `<span class="ps-axe"><i class="${v >= 0 ? "h" : "b"}" style="${v >= 0 ? "left:50%" : `right:50%`};width:${l}%"></i></span>`; };

// Petite courbe : surface au-dessus (verte) et au-dessous (rouge) d'un niveau de référence
let nCoupe = 0;
function aire(v, { w = 260, h = 60, base = 50, min = 0, max = 100, bandes = null, bout = true } = {}) {
  const p = v.map((x, i) => [i / (v.length - 1 || 1) * w, x == null ? null : h - (x - min) / (max - min || 1) * h]).filter(q => q[1] != null); if (p.length < 2) return "";
  const y0 = h - (base - min) / (max - min || 1) * h, t = p.map((q, i) => `${i ? "L" : "M"}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(""), s = `${t}L${p[p.length - 1][0].toFixed(1)},${y0}L${p[0][0].toFixed(1)},${y0}Z`, k = "cp" + ++nCoupe;
  return `<svg class="ps-aire" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><clipPath id="${k}a"><rect width="${w}" height="${Math.max(0, y0)}"/></clipPath><clipPath id="${k}b"><rect y="${y0}" width="${w}" height="${Math.max(0, h - y0)}"/></clipPath>
    ${bandes || ""}<path d="${s}" class="ah" clip-path="url(#${k}a)"/><path d="${s}" class="ab" clip-path="url(#${k}b)"/><line x1="0" x2="${w}" y1="${y0}" y2="${y0}" class="z"/><path d="${t}" class="l"/></svg>`;
}

// ---------------------------------------------------------------- Ouverture
const POSTES = { publications: ["Une publication approche. De combien le cours bouge-t-il d'habitude ?", "publications"], speculateurs: ["Tout le monde est-il déjà acheteur ?", "speculateurs"],
  saisons: ["Ce marché bouge-t-il souvent dans ce sens à cette époque de l'année ?", "saisons"], tendances: ["La tendance est-elle confirmée à tous les horizons ?", "tendances"] };
const qPoste = (t) => `/api/postes/${t}` + (po.action && t !== "speculateurs" ? `?ticker=${encodeURIComponent(po.action.ticker)}&nom=${encodeURIComponent(po.action.nom)}` : "");
async function lirePoste(t, url = qPoste(t)) {
  const c = po.d[url]; if (c && Date.now() - c.quand < 6e5) return c.d;
  const d = await (await fetch(url)).json(); if (d.erreur) throw new Error(d.erreur);
  po.d[url] = { quand: Date.now(), d }; return d;
}
async function ouvrirPoste(t) {
  const n = ++po.demande, z = $("poste"); po.type = t;
  if (t === "publications" && !po.action) po.action = lireRecents().find(a => estAction(a.ticker)) || { ticker: "AAPL", nom: "Apple" };
  z.innerHTML = `<div class="ps-tete"><h2>${POSTES[t][0]}</h2><p id="ps-chapo"></p></div><div id="ps-corps" class="ps-corps"><p class="ps-attente">La vigie relève les données. La première fois de la journée, cela peut prendre une vingtaine de secondes.</p></div>`;
  try { const d = await lirePoste(t), extra = t === "publications" ? await (await fetch("/api/calendrier")).json() : null; if (n !== po.demande) return; ({ publications: dessinerPublications, speculateurs: dessinerSpeculateurs, saisons: dessinerSaisons, tendances: dessinerTendances })[t](d, extra); }
  catch (e) { if (n === po.demande) $("ps-corps").innerHTML = `<p class="ps-attente">${echapper(e.message || "Données indisponibles.")} <button class="bouton secondaire" onclick="ouvrirPoste('${t}')">Réessayer</button></p>`; }
}
const redessiner = () => { const c = po.d[qPoste(po.type)]; if (c) ({ speculateurs: dessinerSpeculateurs, saisons: dessinerSaisons, tendances: dessinerTendances })[po.type]?.(c.d); };
function choisirPoste(a) { if (mode === "speculateurs") { allerMode("simple"); return lancerAnalyse(a, false); } po.action = { ticker: a.ticker, nom: a.nom }; po.choix[mode] = a.ticker; ouvrirPoste(mode); }
$("poste").addEventListener("click", (e) => {
  const b = e.target.closest("[data-po]"); if (!b) return; const [k, v] = [b.dataset.po, b.dataset.v];
  if (k === "ouvrir") return ouvrirGraphique(v, b.dataset.n);
  if (k === "jour") { po.jour = po.jour === v ? null : v; const c = po.d[qPoste("publications")]; return dessinerPublications(c.d, po.cal); }
  if (k === "choix") po.choix[po.type] = v; else po[k] = k === "duree" ? +v : v;
  const defile = $("poste").querySelector(".ps-liste"), haut = defile ? defile.scrollTop : 0; redessiner(); const l = $("poste").querySelector(".ps-liste"); if (l) l.scrollTop = haut;
});
const filtres = (l) => ["Tout", ...new Set(l.map(x => x.classe))].map(f => `<button data-po="filtre" data-v="${f}" class="${po.filtre === f ? "on" : ""}">${f} <span>${f === "Tout" ? l.length : l.filter(x => x.classe === f).length}</span></button>`).join("");
const choisi1 = (l, defaut) => l.find(x => x.code === po.choix[po.type]) || defaut;
const cases = (l) => `<div class="ps-cases">${l.map(([t, v, n, c]) => `<div><span>${t}</span><b class="${c || ""}">${v}</b><em>${n || ""}</em></div>`).join("")}</div>`;

// ---------------------------------------------------------------- Spéculateurs
const avisRang = (r) => r >= 90 ? "Presque tous acheteurs" : r >= 65 ? "Plutôt acheteurs" : r > 35 ? "Équilibrés" : r > 10 ? "Plutôt vendeurs" : "Presque tous vendeurs";
function dessinerSpeculateurs(d) {
  if (po.filtre !== "Tout" && !d.lignes.some(l => l.classe === po.filtre)) po.filtre = "Tout";
  const L = d.lignes.filter(l => po.filtre === "Tout" || l.classe === po.filtre), ext = d.lignes.filter(l => l.extreme), s = choisi1(d.lignes, d.lignes.find(l => l.court === "OR") || d.lignes[0]);
  $("ps-chapo").textContent = `Position des spéculateurs sur les marchés à terme américains, comparée à leurs trois dernières années. ${ext.length ? `${ext.length} marchés sur ${d.lignes.length} sont à un extrême.` : "Aucun marché n'est à un extrême."} Relevé du ${jourC(d.date)}, publié par le régulateur américain (CFTC).`;
  $("ps-corps").innerHTML = `<div class="ps-rang familles">${d.familles.map(f => `<button data-po="filtre" data-v="${f.nom}" class="${po.filtre === f.nom ? "on" : ""}"><span class="ps-t">${f.nom} ${f.n}</span><b>${f.rang}</b><em>${avisRang(f.rang)}</em>${aire(f.histoire, { h: 26, w: 150 })}<small>${f.extremes.map(e => `<i class="${e.sens === "haut" ? "hausse" : "baisse"}">${e.court}</i>`).join(" ")}</small></button>`).join("")}</div>
  <div class="ps-deux"><div class="ps-gauche"><div class="ps-barre">${filtres(d.lignes)}</div><div class="ps-liste"><table class="ps-table"><thead><tr><th>Marché</th><th class="nom"></th><th>52 semaines</th><th title="Place parmi les trois dernières années : 100, jamais aussi acheteurs">Rang</th><th title="Acheteurs moins vendeurs, en % des contrats ouverts">Net</th><th>1 sem.</th><th>4 sem.</th><th>13 sem.</th><th title="Semaines d'affilée dans le même sens">Suite</th><th>Cours, 4 sem.</th></tr></thead><tbody>${L.map(l => `
    <tr class="cliquable ${l === s ? "on" : ""}" data-po="choix" data-v="${l.code}"><th>${l.court}</th><td class="nom">${l.nom}</td><td><span class="bande">${l.bande.map(v => `<i style="background:${v == null ? "var(--case)" : teinte((v - 50) / 50, 85)}"></i>`).join("")}</span></td><td class="rg"><span class="ps-jauge"><i class="${l.rang >= 50 ? "h" : "b"}" style="width:${l.rang}%"></i></span><b class="${l.extreme ? "ext" : ""}">${l.rang}</b></td>
    <td>${signe(l.net, 1)}</td><td class="${sens(l.s1)}">${signe(l.s1, 1)}</td><td class="${sens(l.s4)}">${signe(l.s4, 1)}</td><td class="${sens(l.s13)}">${signe(l.s13, 1)}</td><td>${l.suite > 0 ? "▲" : "▼"} ${Math.abs(l.suite)}</td><td class="${sens(l.cours4)}">${pcS(l.cours4)}</td></tr>`).join("")}</tbody></table></div></div>
  <aside class="ps-droite">${detailSpeculateurs(s)}</aside></div>`;
}
function detailSpeculateurs(l) {
  const n = Math.min(po.duree, l.h_net.length), net = l.h_net.slice(-n), co = l.h_cours.slice(-n), rg = l.h_rang.slice(-n), dt = l.dates.slice(-n), W = 340;
  const zones = (h) => { let z = "", i = 0; while (i < n) { const e = rg[i] >= 90 ? "h" : rg[i] <= 10 && rg[i] != null ? "b" : ""; let j = i; while (j < n && (rg[j] >= 90 ? "h" : rg[j] <= 10 && rg[j] != null ? "b" : "") === e) j++; if (e) z += `<rect class="zone ${e}" x="${i / n * W}" width="${Math.max(2, (j - i) / n * W)}" height="${h}"/>`; i = j; } return z; };
  const borne = (v) => { const x = v.filter(k => k != null); return { min: Math.min(...x), max: Math.max(...x) }; }, bc = borne(co), bn = borne([...net, 0]);
  const phrase = (e, q, attendu) => e.n < 3 ? `Trop peu de cas depuis dix ans (${e.n}) pour en tirer une règle.` : `${e.n} cas en dix ans : le cours a ${attendu === "baisse" ? `reculé ${e.baisses} fois` : `monté ${e.n - e.baisses} fois`} dans les trois mois suivants, ${pcS(e.moyenne)} en moyenne.`;
  return `<div class="ps-fiche"><span class="ps-t">${l.classe}</span><h3>${l.nom} <small>${l.court}</small></h3><p class="ps-avis ${l.rang >= 65 ? "hausse" : l.rang <= 35 ? "baisse" : ""}">${avisRang(l.rang)}</p></div>
  ${cases([["Position nette", signe(l.net, 1, " %"), `rang ${l.rang} sur 100`, sens(l.net)], ["Sur la semaine", signe(l.s1, 1), "points", sens(l.s1)], ["Acheteurs", fr(l.longs, 0), signe(l.dlongs)], ["Vendeurs", fr(l.shorts, 0), signe(l.dshorts)]])}
  <div class="ps-t barre">Position et cours <span class="ps-choix">${[[52, "1 an"], [156, "3 ans"]].map(([v, t]) => `<button data-po="duree" data-v="${v}" class="${po.duree === v ? "on" : ""}">${t}</button>`).join("")}</span></div>
  <div class="ps-graphe"><small>Cours</small>${aire(co, { w: W, h: 96, base: bc.min, min: bc.min, max: bc.max, bandes: zones(96) }).replace("ps-aire", "ps-aire neutre")}<small>Position nette</small>${aire(net, { w: W, h: 84, base: 0, ...bn, bandes: zones(84) })}<div class="ps-ech"><span>${jourC(dt[0])} ${dt[0].slice(0, 4)}</span><span>${jourC(dt[n - 1])}</span></div></div>
  <div class="ps-t barre">Après les extrêmes passés</div><dl class="ps-faits"><dt>Tous acheteurs</dt><dd>${phrase(l.apres_haut, "haut", "baisse")}</dd><dt>Tous vendeurs</dt><dd>${phrase(l.apres_bas, "bas", "hausse")}</dd><dt>Comment lire</dt><dd>Quand presque tout le monde est déjà acheteur, il reste peu d'acheteurs pour pousser le cours. Bandes colorées : les périodes d'extrême.</dd></dl>`;
}

// ---------------------------------------------------------------- Saisons
const RARE = 90;
function dessinerSaisons(d) {
  if (po.filtre !== "Tout" && !d.lignes.some(l => l.classe === po.filtre)) po.filtre = "Tout";
  const L = d.lignes.filter(l => po.filtre === "Tout" || l.classe === po.filtre).sort((a, b) => b.rarete - a.rarete || b.force - a.force), rares = d.lignes.filter(l => l.rarete >= RARE), s = choisi1(d.lignes, L[0]);
  $("ps-chapo").textContent = `Pour chaque marché, la période la plus régulière des trois prochains mois, jugée sur quinze ans. ${rares.length ? `${rares.length} sur ${d.lignes.length} ${rares.length > 1 ? "dépassent" : "dépasse"} notre seuil de rareté. Attention : le hasard seul en donnerait environ ${Math.round(d.lignes.length * (100 - RARE) / 100)}.` : "Aucune ne dépasse notre seuil de rareté."}` + (d.absent ? " " + d.absent : "");
  // Frise : une barre par marché, rangée sur la première ligne libre
  const j0 = new Date(d.aujourdhui + "T12:00").getTime() - 7 * 864e5, total = 7 + d.horizon + 25, X = (t) => (new Date(t + "T12:00").getTime() - j0) / 864e5 / total * 100, rangs = [];
  const barres = [...d.lignes].sort((a, b) => a.debut < b.debut ? -1 : 1).map(l => { const a = Math.max(0, X(l.debut)), b = Math.min(100, X(l.fin)); let r = rangs.findIndex(f => f < a - .4); if (r < 0) r = rangs.push(0) - 1; rangs[r] = b;
    return `<button data-po="choix" data-v="${l.code}" class="${l.sens > 0 ? "h" : "b"} ${l.rarete >= RARE ? "" : "pale"} ${l === s ? "on" : ""}" style="left:${a}%;width:${b - a}%;top:${r * 19 + 22}px" title="${echapper(l.nom)}, du ${jourC(l.debut)} au ${jourC(l.fin)}">${echapper(l.court)}</button>`; }).join("");
  let mois = ""; for (let k = 0; k < 8; k++) { const t = new Date(j0 + (7 + k * 14) * 864e5); mois += `<span style="left:${(7 + k * 14) / total * 100}%" class="${k ? "" : "auj"}">${k ? t.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "Aujourd'hui"}</span>`; }
  $("ps-corps").innerHTML = `<div class="ps-rang horloge"><div class="frise" style="height:${rangs.length * 19 + 30}px">${mois}${barres}</div><div class="ps-compte"><span class="ps-t">À l'horloge</span><b>${rares.length}</b><p>${rares.length > 1 ? "périodes rares" : "période rare"} sur ${d.lignes.length}</p><p class="leg"><i class="h"></i>hausse <i class="b"></i>baisse <i class="pale"></i>peut être un hasard</p></div></div>
  <div class="ps-deux saison"><div class="ps-gauche etroit"><div class="ps-barre">${filtres(d.lignes)}</div><div class="ps-liste cartes">${L.map(l => `<button data-po="choix" data-v="${l.code}" class="${l === s ? "on" : ""}"><b>${echapper(l.court)}</b><span class="n">${l.rarete}</span><span>${jourC(l.debut)} au ${jourC(l.fin)}, ${l.jours} j</span><em class="${l.sens > 0 ? "hausse" : "baisse"}">${pcS(l.moyenne)}</em><small>${l.reussites} années sur ${l.annees}</small></button>`).join("")}</div></div><div class="ps-centre">${s ? detailSaison(s, d) : ""}</div></div>`;
}
function detailSaison(l, d) {
  const W = 720, H = 170, v = l.detail.map(x => x.v), M = Math.max(...v.map(Math.abs)) * 1.15 || 1, w = W / v.length, y = (x) => H / 2 - x / M * (H / 2 - 16), rare = l.rarete >= RARE;
  const bars = l.detail.map((x, i) => `<rect class="${x.v >= 0 ? "h" : "b"}" x="${i * w + w * .18}" width="${w * .64}" y="${Math.min(y(x.v), H / 2)}" height="${Math.max(1, Math.abs(y(x.v) - H / 2))}"/><text x="${(i + .5) * w}" y="${x.v >= 0 ? y(x.v) - 5 : y(x.v) + 14}">${signe(x.v * 100, 1)}</text><text class="an" x="${(i + .5) * w}" y="${H + 14}">${x.an}</text>`).join("");
  const c = l.chemin.map(x => x * 100), bc = { min: Math.min(0, ...c), max: Math.max(0, ...c) };
  return `<div class="ps-fiche"><span class="ps-t">${echapper(l.classe)}</span><h3>${echapper(l.nom)} <small>du ${jourC(l.debut)} au ${jourC(l.fin)}</small></h3><p class="ps-avis ${l.sens > 0 ? "hausse" : "baisse"}">${l.sens > 0 ? "Hausse" : "Baisse"} ${l.reussites} années sur ${l.annees}${rare ? ", régularité rare" : ", mais cela peut être un hasard"}</p></div>
  ${cases([["Moyenne", pcS(l.moyenne), "", sens(l.moyenne)], ["Médiane", pcS(l.mediane), "", sens(l.mediane)], ["Meilleure année", pcS(l.meilleure), ""], ["Pire année", pcS(l.pire), ""], ["Rareté", l.rarete + " / 100", "face au hasard", rare ? "hausse" : ""]])}
  <dl class="ps-faits"><dt>En chemin</dt><dd>Avant de donner raison, le marché est allé ${pcS(Math.abs(l.contre_moy)).replace("+", "")} dans le mauvais sens en moyenne, ${pcS(Math.abs(l.contre_pire)).replace("+", "")} au pire.</dd>
  <dt>Le hasard</dt><dd>${d ? `Nous avons essayé ${d.recherches} périodes. En cherchant autant, on finit toujours par trouver quelque chose. ` : ""}Sur 100 calendriers mélangés au hasard, ${l.rarete} ne donnent rien d'aussi régulier. ${rare ? "C'est inhabituel, sans être une garantie." : "Il ne faut pas s'y fier."}</dd>
  <dt>Cette année</dt><dd>${l.en_cours != null ? `La période a commencé, ${pcS(l.en_cours)} jusqu'ici.` : `La période s'ouvre le ${jourC(l.debut)}${jourC(l.debut).endsWith(".") ? "" : "."}`}</dd></dl>
  <div class="ps-t barre">Année par année</div><svg class="ps-annees" viewBox="0 0 ${W} ${H + 20}" role="img" aria-label="Rendement de la période, année par année"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/>${bars}</svg>
  <div class="ps-t barre">Trajet moyen, jour après jour</div><div class="ps-graphe">${aire(c, { w: 720, h: 90, base: 0, ...bc })}<div class="ps-ech"><span>${jourC(l.debut)}</span><span>${signe(c[c.length - 1], 1, " %")} le ${jourC(l.fin)}</span></div></div>`;
}

// ---------------------------------------------------------------- Tendances
const AXES = [["court", "1 mois"], ["moyen", "6 mois"], ["long", "Fond"], ["speculateurs", "Spécul."]], motNote = (n) => { const a = Math.abs(n); return a < 15 ? "Sans direction" : (a < 40 ? "Légère " : a < 70 ? "Nette " : "Forte ") + (n > 0 ? "hausse" : "baisse"); };
const accord = (l) => { const v = AXES.map(a => l.axes[a[0]]).filter(x => x != null); return `<span class="accord">${AXES.map(a => { const x = l.axes[a[0]]; return `<i class="${x == null ? "" : x > 10 ? "h" : x < -10 ? "b" : "n"}"></i>`; }).join("")}</span>`; };
const dAccord = (l) => { const v = AXES.map(a => l.axes[a[0]]).filter(x => x != null); return v.every(x => x > 10) || v.every(x => x < -10); };
function dessinerTendances(d) {
  if (po.filtre !== "Tout" && !d.lignes.some(l => l.classe === po.filtre)) po.filtre = "Tout";
  const L = d.lignes.filter(l => po.filtre === "Tout" || l.classe === po.filtre).sort((a, b) => b.note - a.note), s = choisi1(d.lignes, L[0]), h = d.lignes.filter(l => l.note >= 15).length, b = d.lignes.filter(l => l.note <= -15).length, moy = (k) => { const v = L.map(l => k ? l.axes[k] : l.note).filter(x => x != null); return v.length ? signe(v.reduce((x, y) => x + y, 0) / v.length) : "—"; };
  $("ps-chapo").textContent = `Chaque marché reçoit une note de −100 à +100, moyenne de trois horizons de cours et de la position des spéculateurs. ${h} marchés montent, ${b} baissent, ${d.lignes.length - h - b} n'ont pas de direction. ${d.lignes.filter(dAccord).length} ont tous leurs signaux d'accord.`;
  $("ps-corps").innerHTML = `<div class="ps-deux"><div class="ps-gauche"><div class="ps-barre">${filtres(d.lignes)}</div><div class="ps-liste"><table class="ps-table tend"><thead><tr><th>Marché</th><th class="nom"></th><th>Note<small>moy. ${moy()}</small></th><th></th><th>90 séances</th><th>5 séances</th><th>Accord</th>${AXES.map(([k, t]) => `<th>${t}<small>moy. ${moy(k)}</small></th>`).join("")}</tr></thead><tbody>${L.map(l => `
    <tr class="cliquable ${l === s ? "on" : ""}" data-po="choix" data-v="${l.code}"><th>${echapper(l.court)}</th><td class="nom">${echapper(l.nom)}</td><td class="${sens(l.note)}"><b>${signe(l.note)}</b></td><td>${barreC(l.note)}</td><td class="mini">${aire(l.histoire, { w: 110, h: 22, base: 0, min: -100, max: 100 })}</td><td class="${sens(l.bouge)}">${l.bouge > 0 ? "▲" : l.bouge < 0 ? "▼" : ""} ${fr(Math.abs(l.bouge), 1)}</td><td>${accord(l)}</td>${AXES.map(([k]) => { const x = l.axes[k], v = l.avant[k]; return x == null ? `<td class="vide">—</td>` : `<td class="${sens(x)} ax" style="background:${teinte(x / 100, 30)}">${signe(x)} <i>${x - v > 3 ? "↗" : x - v < -3 ? "↘" : ""}</i></td>`; }).join("")}</tr>`).join("")}</tbody></table></div></div>
  <aside class="ps-droite">${s ? detailTendance(s) : ""}</aside></div>`;
}
function detailTendance(l) {
  const axe = po.axe !== "total" && l.h_axes[po.axe] ? po.axe : "total", h = axe === "total" ? l.histoire : l.h_axes[axe];
  const EXPL = { court: "Le mois écoulé, rapporté à l'agitation normale du marché.", moyen: "Les six derniers mois, même méthode.", long: "Le cours comparé à sa moyenne de 200 séances.", speculateurs: "La position des spéculateurs, comparée à trois ans." };
  return `<div class="ps-fiche"><span class="ps-t">${echapper(l.classe)}</span><h3>${echapper(l.nom)}</h3><p class="ps-note ${sens(l.note)}">${signe(l.note)} <small>${motNote(l.note)}</small></p>${barreC(l.note)}</div>
  ${cases([["Sur 5 séances", signe(l.bouge, 1), l.bouge * l.note > 0 ? "se renforce" : "s'essouffle", sens(l.bouge)], ["Accord", accord(l), dAccord(l) ? "tous d'accord" : "signaux partagés"], ["Sur un an", pcS(l.un_an), "", sens(l.un_an)], ["Mer", etatMer(l.vol)[1], `${fr(l.vol * 100, 0)} % par an`]])}
  <div class="ps-t barre">90 séances <span class="ps-choix">${[["total", "Note"], ...AXES.filter(a => l.h_axes[a[0]])].map(([k, t]) => `<button data-po="axe" data-v="${k}" class="${axe === k ? "on" : ""}">${t}</button>`).join("")}</span></div>
  <div class="ps-graphe cent"><span>+100</span><span>0</span><span>−100</span>${aire(h, { w: 340, h: 150, base: 0, min: -100, max: 100 })}<div class="ps-ech"><span>${jourC(l.dates[0])}</span><span>${jourC(l.dates[l.dates.length - 1])}</span></div></div>
  <div class="ps-t barre">Ce qui fait la note</div><div class="ps-axes">${AXES.map(([k, t]) => `<div title="${EXPL[k]}"><span>${t}</span>${barreC(l.axes[k])}<b class="${sens(l.axes[k])}">${signe(l.axes[k])}</b><small>${l.axes[k] == null ? "Pas de donnée pour ce marché." : EXPL[k]}</small></div>`).join("")}</div>`;
}

// ---------------------------------------------------------------- Publications
const paysNu = (p) => echapper((p || "").replace(/^[^\p{L}]+/u, ""));
const NIV = { High: 3, Medium: 2, Low: 1 };
function dessinerPublications(d, cal) {
  po.cal = cal || po.cal; const E = (po.cal.evenements || []).filter(e => NIV[e.niveau]), RS = po.cal.resultats || [], auj = new Date().toLocaleDateString("sv"), r = d.resultats;
  const jours = [...new Set([...E.map(e => e.date), auj])].sort(), M = Math.max(1, ...jours.map(j => E.filter(e => e.date === j).length)), futurs = E.filter(e => e.date + e.heure >= auj + new Date().toTimeString().slice(0, 5)), gros = futurs.find(e => e.niveau === "High") || futurs[0];
  const vus = E.filter(e => po.jour ? e.date === po.jour : e.date >= auj && e.niveau !== "Low").slice(0, 60);
  $("ps-chapo").textContent = `${po.action.nom} : les publications passées et la réaction du cours. Tout autour, le calendrier de l'économie mondiale et des grandes entreprises.`;
  $("ps-corps").innerHTML = `<div class="ps-rang jours"><div class="histo">${jours.map(j => { const x = E.filter(e => e.date === j), f = x.filter(e => e.niveau === "High").length; return `<button data-po="jour" data-v="${j}" class="${j === auj ? "auj" : ""} ${po.jour === j ? "on" : ""} ${j < auj ? "passe" : ""}" title="${x.length} publications, dont ${f} importantes"><em>${x.length || ""}</em><i style="height:${(x.length - f) / M * 46}px"></i><i class="f" style="height:${f / M * 46}px"></i><span>${new Date(j + "T12:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })}</span></button>`; }).join("")}</div>
    <div class="ps-compte"><span class="ps-t">Prochain rendez-vous majeur</span>${gros ? `<h4>${echapper(gros.titre)}</h4><p>${paysNu(gros.pays)}, ${jourC(gros.date)} à ${gros.heure}</p><p>Prévision ${gros.prevision || "—"}, précédent ${gros.precedent || "—"}</p>` : "<p>Rien d'annoncé pour l'instant.</p>"}</div></div>
  <div class="ps-trois"><div class="ps-gauche etroit"><div class="ps-t barre">${po.jour ? jourC(po.jour) : "À venir"} <span>${vus.length}</span></div><div class="ps-liste"><table class="ps-table eco"><tbody>${vus.map((e, i) => `${!i || vus[i - 1].date !== e.date ? `<tr class="j"><td colspan="3">${new Date(e.date + "T12:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</td></tr>` : ""}<tr><td>${e.heure}</td><td><span class="niv n${NIV[e.niveau]}"><i></i><i></i><i></i></span>${echapper(e.titre)}<small>${paysNu(e.pays)}</small></td><td>${e.prevision || ""}<small>${e.precedent ? "avant " + e.precedent : ""}</small></td></tr>`).join("") || `<tr><td>Rien d'annoncé.</td></tr>`}</tbody></table></div></div>
  <div class="ps-centre">${detailPublications(d, po.action)}</div>
  <aside class="ps-droite mince"><div class="ps-t barre">Grandes entreprises</div><div class="ps-liste"><table class="ps-table"><tbody>${RS.filter(x => x.date >= auj).slice(0, 40).map(x => `<tr class="cliquable" data-po="ouvrir" data-v="${echapper(x.ticker)}" data-n="${echapper(x.nom || x.ticker)}"><th>${echapper(x.ticker)}</th><td class="nom">${echapper(x.nom || "")}</td><td>${jourC(x.date)}</td></tr>`).join("") || `<tr><td>Aucune annonce connue pour l'instant.</td></tr>`}</tbody></table></div></aside></div>`;
}
function detailPublications(d, a) {
  const r = d.resultats, pr = (r.prochaines && r.prochaines[0]) || d.agenda.find(e => e.type === "Résultats"), j = pr ? Math.round((new Date(pr.date + "T12:00") - Date.now()) / 864e5) : null;
  const tete = `<div class="ps-fiche"><span class="ps-t">Résultats d'entreprise</span><h3>${echapper(a.nom)} <small>${echapper(a.ticker)}</small></h3><p class="ps-avis">${pr ? `Prochains résultats le ${jourC(pr.date)}, dans ${j} jour${j > 1 ? "s" : ""}` : "Date des prochains résultats non annoncée"}</p></div>`;
  if (!r.applicable) return tete + `<p class="ps-attente">${echapper(r.raison)}</p>`;
  const P = r.publications, W = 720, H = 210, w = W / P.length, M = Math.max(...P.map(p => Math.abs(p.reaction_propre || 0)), .01) * 1.2, y = (v) => H / 2 - v / M * (H / 2 - 18), fois = d.seance ? r.mouvement_moyen / d.seance : null;
  const memes = P.filter(p => p.surprise && p.reaction_propre != null), ok = memes.filter(p => p.surprise * p.reaction_propre > 0).length;
  return tete + cases([["Bouge en moyenne de", "±" + fr(r.mouvement_moyen * 100, 1) + " %", fois ? `${fr(fois, 1)} fois une séance normale` : ""], ["Attentes dépassées", `${Math.round(r.taux_battues * r.nb)} sur ${r.nb}`, "publications"], ["Quand c'est mieux que prévu", pcS(r.reaction_battues), "face à l'indice", sens(r.reaction_battues)], ["Quand c'est moins bien", pcS(r.reaction_ratees), "face à l'indice", sens(r.reaction_ratees)]])
  + `<div class="ps-t barre">Réaction du cours le jour même, face à ${echapper(d.indice)}</div><svg class="ps-annees" viewBox="0 0 ${W} ${H + 34}" role="img" aria-label="Réaction du cours à chaque publication"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/>${P.map((p, i) => { const v = p.reaction_propre || 0, x = (i + .5) * w; return `<rect class="${v >= 0 ? "h" : "b"}" x="${i * w + w * .22}" width="${w * .56}" y="${Math.min(y(v), H / 2)}" height="${Math.max(1, Math.abs(y(v) - H / 2))}"/><text x="${x}" y="${v >= 0 ? y(v) - 5 : y(v) + 14}">${signe(v * 100, 1)}</text><path class="${p.surprise >= 0 ? "th" : "tb"}" d="${p.surprise >= 0 ? `M${x} ${H + 4}l5 8h-10z` : `M${x} ${H + 12}l5 -8h-10z`}"/><text class="an" x="${x}" y="${H + 28}">${new Date(p.date).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" })}</text>`; }).join("")}</svg>
  <p class="ps-legende">Barre : réaction du cours. Triangle vers le haut : bénéfice supérieur aux attentes ; vers le bas : inférieur.</p>
  <dl class="ps-faits"><dt>Le réflexe</dt><dd>${memes.length ? `Le cours est allé dans le sens de la surprise ${ok} fois sur ${memes.length}. ${ok / memes.length < .6 ? "Une bonne nouvelle ne suffit donc pas : les prévisions comptent souvent plus que le chiffre publié." : "Le chiffre publié compte vraiment pour cette action."}` : "Pas assez de publications chiffrées."}</dd>
  ${r.paradoxes.length ? `<dt>À retenir</dt><dd>${r.paradoxes.length} fois, l'action a perdu plus de 2 % malgré des résultats meilleurs que prévu.</dd>` : ""}</dl>`;
}

// =====================================================================
// PAGE D'UNE ACTION : bilan en tête, marchés liés, colonne de veille
// =====================================================================
const dansJ = (s) => Math.round((new Date(s + "T12:00") - new Date().setHours(12, 0, 0, 0)) / 864e5);
const depuis = (n) => { const c = fi.d.cours, i = fi.d.cours_indice, k = c.length - 1; return k < n ? null : [c[k] / c[k - n] - 1, i[k] && i[k - n] ? i[k] / i[k - n] - 1 : null]; };
function bilanFiche() {
  const z = $("fi-bilan"); if (!fi.d) { z.innerHTML = `<h3>${fi.erreur ? echapper(fi.erreur) : "La vigie prend ses repères…"}</h3>`; $("fi-bande").innerHTML = ""; return; }
  const R = fi.d.risque, an = depuis(252) || depuis(126), dur = depuis(252) ? "un an" : "six mois", nom = echapper(fi.a.nom), ind = echapper(fi.d.nom_indice), repli = R.repli_actuel, m = etatMer(R.vol.actuelle);
  const ecart = an && an[1] != null ? (an[0] - an[1]) * 100 : null;
  z.innerHTML = `<h3>${nom} ${an ? (an[0] >= 0 ? `gagne ${fr(an[0] * 100, 0)} %` : `perd ${fr(-an[0] * 100, 0)} %`) + ` en ${dur}` : ""}${ecart == null ? "" : Math.abs(ecart) < 1 ? `, comme son marché` : `, ${fr(Math.abs(ecart), 0)} points de ${ecart > 0 ? "mieux" : "moins"} que son marché`}</h3>
    <p>${repli > -.01 ? "Le cours est à son plus haut." : `Le cours est ${fr(-repli * 100, 0)} % sous son plus haut.`} La mer est ${m[1]} : ${fr(R.vol.actuelle * 100, 0)} % de volatilité, ${R.vol.rang > .66 ? "plus agitée que d'habitude" : R.vol.rang < .33 ? "plus calme que d'habitude" : "un niveau habituel pour l'action"}. Une séance sur cent environ, elle peut perdre plus de ${fr(R.var.demain * 100, 1)} %.</p>`;
  const seg = [.1, .15, .2, .28, .4, .6].filter(x => R.vol.actuelle >= x).length + 1;
  $("fi-bande").innerHTML = `<span class="seg" title="Échelle de la mer, de calme à grosse">${[1, 2, 3, 4, 5, 6, 7].map(k => `<i class="${k <= seg ? (seg > 5 ? "r" : seg > 4 ? "o" : "h") : ""}"></i>`).join("")}</span><b>Mer ${m[1]}</b>
    <span>▲ ${R.var.depassements} dépassement${R.var.depassements > 1 ? "s" : ""} de la limite de perte sur ${R.var.jours} séances, ${fr(R.var.attendus, 1)} attendus</span><span class="d">Mesures du ${dateFR(fi.d.dates[fi.d.dates.length - 1])}</span><button id="fi-replier">${$("panneau-graphique").classList.contains("replie") ? "Afficher le bilan" : "Replier le bilan"}</button>`;
}
async function veilleFiche() {
  const n = fi.demande, a = fi.a, z = $("fi-veille"); if (fi.seul) return;
  $("fi-tuiles").innerHTML = `<p class="note-a">Recherche des marchés liés…</p>`;
  z.innerHTML = `<section><h4 class="ps-t">Sur la carte</h4><button class="ve-carte" id="ve-carte" aria-label="Ouvrir la carte des places"><canvas id="ca-mini"></canvas><span id="ca-mini-t">Repérage des places…</span></button></section><section><h4 class="ps-t">À surveiller</h4><div id="ve-agenda"><p class="note-a">Lecture du calendrier…</p></div></section><section><h4 class="ps-t">Depuis</h4><div id="ve-depuis"></div></section><section><h4 class="ps-t">Risque</h4><div id="ve-risque"></div></section><section><h4 class="ps-t">Dépêches</h4><div id="ve-news"><p class="note-a">Lecture de la presse…</p></div></section>`;
  carteFiche();
  const lire = (u) => fetch(u).then(r => r.json()).catch(() => ({ erreur: "Indisponible" })), t = encodeURIComponent(a.ticker), ici = () => n === fi.demande && !fi.seul;
  lire(`/api/actualites/${t}?nom=${encodeURIComponent(a.nom)}`).then(d => { if (!ici()) return; const l = d.erreur ? [] : [...d.fr, ...(d.fr.length < 5 ? d.en : [])].slice(0, 7);
    $("ve-news").innerHTML = l.map(x => `<a href="${echapper(x.lien)}" target="_blank" rel="noopener">${echapper(x.titre)}<small>${echapper(x.source || "")}${x.date ? ", " + ilYa(x.date) : ""}</small></a>`).join("") || `<p class="note-a">Aucune dépêche récente.</p>`; });
  const [v, cal] = await Promise.all([lire(`/api/postes/voisins?ticker=${t}`), lire("/api/calendrier")]); if (!ici()) return;
  $("fi-tuiles").innerHTML = v.erreur ? `<p class="note-a">${echapper(v.erreur)}</p>` : v.groupes.map(g => `<div><span class="ps-t">${g.nom}</span><div>${g.tuiles.map(x => `<button data-c="${echapper(x.code)}" data-n="${echapper(x.nom)}" class="${Math.abs(x.lien || 0) >= .45 ? "fort" : Math.abs(x.lien || 0) >= .25 ? "" : "eteint"}" style="background:${teinte((x.var || 0) / .025, 62)}" title="${echapper(x.nom)} : ${pcS(x.var, 2)} à la dernière séance. Lien avec ${echapper(a.nom)} : ${x.lien == null ? "inconnu" : signe(x.lien * 100, 0, " sur 100")}">${echapper(x.court)}</button>`).join("")}</div></div>`).join("") + `<p class="note-a">Couleur : dernière séance. Contour clair : les marchés qui bougent le plus avec l'action.</p>`;
  const auj = new Date().toLocaleDateString("sv"), E = [...(v.agenda || []).map(e => ({ ...e, titre: e.type, soi: true })), ...((cal.evenements || []).filter(e => e.niveau === "High" && e.date >= auj).slice(0, 5).map(e => ({ date: e.date, titre: e.titre, detail: paysNu(e.pays) + (e.prevision ? ", prévision " + e.prevision : "") })))].sort((x, y) => x.date < y.date ? -1 : 1);
  const max = Math.max(14, ...E.map(e => dansJ(e.date))), ech = max > 60 ? 90 : max > 20 ? 45 : 14;
  $("ve-agenda").innerHTML = E.length ? `<div class="ve-axe">${[0, 1, 2, 3].map(k => `<span style="left:${k / 3 * 100}%">J${k ? "+" + Math.round(ech * k / 3) : ""}</span>`).join("")}${E.map(e => `<i class="${e.soi ? "soi" : ""}" style="left:${Math.min(100, dansJ(e.date) / ech * 100)}%" title="${echapper(e.titre)}"></i>`).join("")}</div>${E.map(e => `<div class="ve-ev ${e.soi ? "soi" : ""}"><b>J+${dansJ(e.date)}</b><span>${echapper(e.titre)}<small>${jourC(e.date)}${e.detail ? ", " + echapper(e.detail) : ""}</small></span></div>`).join("")}` : `<p class="note-a">Aucune date annoncée.</p>`;
}
function veilleRisque() {
  if (!$("ve-depuis") || !fi.d) return; const R = fi.d.risque, L = [["1 séance", 1], ["1 semaine", 5], ["1 mois", 21], ["3 mois", 63], ["6 mois", 126], ["1 an", 252]].map(([t, n]) => [t, depuis(n)]).filter(x => x[1]), M = Math.max(.02, ...L.map(x => Math.abs(x[1][0])));
  $("ve-depuis").innerHTML = L.map(([t, [v, i]]) => `<div class="ve-l" title="${echapper(fi.d.nom_indice)} : ${pcS(i)}"><span>${t}</span>${barreC(v, M)}<b class="${sens(v)}">${pcS(v)}</b></div>`).join("");
  $("ve-risque").innerHTML = [["Un très mauvais jour", "−" + pcF(R.var.demain), "Perte dépassée une séance sur 100 environ"], ["Un très mauvais mois", pcF(R.mois_noir), "Perte dépassée un mois sur 100 environ"], ["Pire baisse, " + fr(R.annees, 0) + " ans", pcF(R.repli_max, 0), "Du plus haut au plus bas"],
    ["Bêta sur 5 ans", R.marche.beta == null ? "—" : fr(R.marche.beta, 2), "Sensibilité à l'indice, mesurée semaine par semaine. Le rapport la mesure jour par jour : les deux chiffres peuvent différer."]].map(([l, v, t]) => `<div class="ve-l r" title="${t}"><span>${l}</span><b>${v}</b></div>`).join("");
}
$("fi-tuiles").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) ouvrirGraphique(b.dataset.c, b.dataset.n); });
$("fi-bande").addEventListener("click", (e) => { if (e.target.id !== "fi-replier") return; const r = $("panneau-graphique").classList.toggle("replie"); localStorage.setItem("bilan-replie", r ? "1" : ""); bilanFiche(); });
$("panneau-graphique").classList.toggle("replie", !!localStorage.getItem("bilan-replie"));
async function posteFiche(t) {
  if (t === "carte") return grandeCarte();
  if (DOSSIERS[t]) return ouvrirDossier(t);
  const n = fi.demande, z = $("fi-section"), ancien = po.action; z.innerHTML = `<p class="ps-attente">La vigie relève les données…</p>`; po.action = { ticker: fi.a.ticker, nom: fi.a.nom };
  try { const d = await lirePoste(t, qPoste(t) + "&seul=1"); if (n !== fi.demande || fi.choix[1] !== t) return; const l = t === "publications" ? null : d.lignes.find(x => x.code === fi.a.ticker);
    z.innerHTML = `<div class="ps-inclus">${t === "publications" ? detailPublications(d, po.action) : !l ? `<p class="ps-attente">${echapper(d.absent || "Historique trop court.")}</p>` : t === "saisons" ? detailSaison(l, d) : detailTendance(l)}</div>`;
  } catch (e) { if (n === fi.demande && fi.choix[1] === t) z.innerHTML = `<p class="ps-attente">${echapper(e.message || "Données indisponibles.")}</p>`; }
}
$("fi-section").addEventListener("click", (e) => { const b = e.target.closest("[data-po=axe]"); if (b) { po.axe = b.dataset.v; posteFiche("tendances"); } });

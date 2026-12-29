// VIGIE SUR TÉLÉPHONE : lecture seule. Les chiffres viennent de Vigie, ouverte sur l'ordinateur.
"use strict";
const $ = (i) => document.getElementById(i), vue = $("vue"), ech = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fr = (x, d = 2) => x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }), pct = (x, d = 1) => x == null ? "—" : (Math.abs(x) * 100 < .5 / 10 ** d ? "" : x > 0 ? "+" : "−") + fr(Math.abs(x) * 100, d) + " %", sens = (x) => Math.abs(x) < 5e-4 ? "" : x > 0 ? "plus" : x < 0 ? "moins" : "";
const jourFR = (s, o = { day: "numeric", month: "long" }) => new Date(s.length > 10 ? s : s + "T12:00").toLocaleDateString("fr-FR", o), euros = (x) => fr(x, 0) + " €", signe = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + euros(Math.abs(x));
const e = { onglet: "globe", pl: "portefeuille", univers: "cac", donnees: null, garde: {}, demande: 0, fiche: null, periode: 252, noms: {}, q: "" };
const ABSENT = "Vigie ne répond pas. Vérifie que ton Mac est allumé, que Vigie est ouverte et que ton iPhone est sur le même Wi-Fi.";

async function lire(url, corps) {
  let r; try { r = await fetch(url, corps ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : {}); } catch { return { erreur: ABSENT }; }
  if (r.status === 401) { entree(); return null; } return r.json().catch(() => ({ erreur: ABSENT }));
}
function panne(texte, refaire) { vue.insertAdjacentHTML("beforeend", `<div class="panne" role="alert"><p>${ech(texte)}</p><button class="lien">Réessayer</button></div>`); vue.querySelector(".panne button").onclick = refaire; }

// ---------- Code d'accès
function entree() {
  e.demande++; $("onglets").hidden = true; const installe = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  vue.innerHTML = `<form class="entree"><div class="marque">VIGIE</div><h1>Entre le code affiché sur ton Mac</h1><p class="doux">Dans Vigie : Réglages, puis Vigie sur iPhone.${installe ? "" : " Ajoute d'abord Vigie à l'écran d'accueil (bouton Partager, puis « Sur l'écran d'accueil ») et ouvre-la depuis là : le code y sera demandé une seule fois."}</p>
    <p><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" aria-label="Code à six chiffres" required></p><button class="bouton">Entrer</button><p id="refus" class="moins" role="alert"></p></form>`;
  vue.querySelector("form").onsubmit = async (ev) => { ev.preventDefault(); const b = vue.querySelector(".bouton"); b.disabled = true; const r = await lire("/m/entrer", { code: $("code").value }); b.disabled = false; if (r && r.ok) { aller("globe"); } else if (r) { $("refus").textContent = r.erreur; $("code").value = ""; $("code").focus(); } };
}

// ---------- Écrans
function aller(o) { e.onglet = o; e.fiche = null; $("onglets").hidden = false; document.querySelectorAll("nav button").forEach((b) => b.dataset.o === o ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")); return ({ globe, placements, marches, actus, chercher }[o] || globe)(); }
function route(s) { if (s.t) return action(s.t); if (s.r) return relier(); if (s.v) { e.fiche = "_vue"; return sousVue(s.v); } if (s.pl) e.pl = s.pl; return aller(s.o || "globe"); }
function entrer(s) { history.replaceState({ ...history.state, y: scrollY }, ""); history.pushState({ o: e.onglet, ...s }, ""); scrollTo(0, 0); route(s); }
const rangee = (l, droite) => { e.noms[l.ticker] = l; return `<li><button data-t="${ech(l.ticker)}"><b>${ech(l.nom)}</b><span class="nb d">${droite[0]}</span><small>${droite[2]}</small><small class="nb d">${droite[1]}</small></button></li>`; };
const varJour = (l) => l.var_jour == null ? "cours indisponible" : `<span class="${sens(l.var_jour)}">${pct(l.var_jour)}</span>`;
async function cours(dessin) {
  const n = ++e.demande; if (e.donnees) dessin(e.donnees); else vue.innerHTML = segment() + `<p class="attente">Lecture des cours…</p>`;
  const d = await lire("/m/cours"); if (!d || n !== e.demande) return; if (d.erreur) { if (!e.donnees) vue.innerHTML = segment() + `<h1>Pas de cours</h1>`; return panne(d.erreur, () => cours(dessin)); } e.donnees = d; dessin(d);
}
const portefeuille = () => cours((d) => {
  if (!d.lignes.length) { vue.innerHTML = segment() + `<h1>Ton portefeuille est vide</h1><p class="doux">Ajoute tes actions et leurs montants dans Vigie, sur ton Mac : elles apparaîtront ici.</p>`; return; }
  vue.innerHTML = segment() + `<h1>${d.variation == null ? "Ton portefeuille" : Math.abs(d.variation) < .0005 ? "Une séance stable" : d.variation > 0 ? "Ton portefeuille monte" : "Ton portefeuille recule"}</h1><p class="nb gros">${euros(d.total)}</p>${d.variation == null ? "" : `<p><span class="nb ${sens(d.effet)}">${signe(d.effet)} (${pct(d.variation)})</span> <span class="doux">${d.aujourdhui ? "aujourd'hui" : "à la dernière séance"}</span></p>`}
    <ul class="liste">${d.lignes.map((l) => l.ticker === "SANS_RISQUE" ? `<li class="fixe"><b>${ech(l.nom)}</b><span class="nb d">${euros(l.montant)}</span><small>${fr(l.poids * 100, 0)} % du total</small></li>` : rangee(l, [euros(l.montant), varJour(l), fr(l.poids * 100, 0) + " % du total"])).join("")}</ul><p class="doux">Le total est la somme des montants que tu as saisis dans Vigie. L'effet du jour est calculé sur ces montants, hors change.</p>`;
});
const suivi = () => cours((d) => { vue.innerHTML = segment() + `<h1>Ta liste de suivi</h1>${d.suivi.length ? `<ul class="liste">${d.suivi.map((l) => rangee(l, [l.dernier == null ? "—" : fr(l.dernier), varJour(l), ech(l.place)])).join("")}</ul>` : `<p class="doux">Elle est vide. Ajoute des actions à suivre dans Vigie, sur ton Mac.</p>`}`; });
async function actus() {
  const n = ++e.demande; vue.innerHTML = `<p class="attente">Lecture de la presse…</p>`; const d = await lire("/m/actus"); if (!d || n !== e.demande) return; vue.innerHTML = `<h1>Actus et alertes</h1>`; if (d.erreur) return panne(d.erreur, actus);
  const quand = (s) => new Date(s).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  vue.innerHTML += `<h2>Tes dernières alertes</h2>${d.alertes.length ? `<ul class="liste">${d.alertes.map((a) => `<li class="simple"><small>${quand(a.quand)}</small><div class="alerte">${ech(a.texte)}</div></li>`).join("")}</ul>` : `<p class="doux">Aucune alerte envoyée pour l'instant.</p>`}
    <p><button class="lien" data-relier>Relier Vigie alertes</button></p>
    ${d.agenda.length ? `<h2>Grandes annonces à venir</h2><ul class="liste">${d.agenda.map((a) => `<li class="simple"><small>${jourFR(a.date)}${a.heure ? ", " + a.heure.replace(":", " h ") : ""}</small><div>${ech(a.titre)} <span class="doux">${ech(a.pays)}</span></div></li>`).join("")}</ul>` : ""}
    <h2>La presse éco</h2><ul class="liste">${d.titres.filter((a) => /^https:/.test(a.lien || "")).map((a) => `<li><a href="${ech(a.lien)}" target="_blank" rel="noopener noreferrer"><b class="titre">${ech(a.titre)}</b><small>${ech(a.source)}${a.date ? ", " + quand(a.date) : ""}</small></a></li>`).join("")}</ul>`;
}
// ---------- Notifications au nom de Vigie : le code vient de la page « Vigie alertes »
async function relier() {
  const n = ++e.demande; e.fiche = "_relier"; const tete = `<button class="lien" id="retour">Retour</button><h1>Relier Vigie alertes</h1>`, retour = () => { $("retour").onclick = () => history.back(); };
  vue.innerHTML = tete + `<p class="attente">Lecture des réglages…</p>`; retour(); const d = await lire("/m/notifications"); if (!d || n !== e.demande) return; vue.innerHTML = tete; retour(); if (d.erreur) return panne(d.erreur, relier);
  if (!d.possible || !d.actif) { vue.insertAdjacentHTML("beforeend", `<p class="doux">${d.possible ? "Active d'abord les notifications dans Vigie, sur ton Mac : Réglages, puis Vigie sur iPhone." : "Il manque un composant à Vigie sur ton Mac. Réinstalle-la, puis réessaie."}</p>`); return; }
  vue.insertAdjacentHTML("beforeend", `<p class="doux">${d.relies ? "Un téléphone est déjà relié. Tu peux coller un nouveau code pour le remplacer." : "Ouvre Vigie alertes, active les notifications, touche « Copier le code », puis reviens le coller ici."}</p><form><p><textarea id="liaison" rows="4" placeholder="Colle le code ici" aria-label="Code de liaison" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" required></textarea></p><button class="bouton">Relier</button><p id="suite" role="status"></p></form>
    <h2>Vigie alertes demande une clé ?</h2><p class="doux">Copie celle-ci et colle-la là-bas.</p><p><textarea id="cle" rows="4" readonly aria-label="Clé de ton Mac">${ech(d.cle)}</textarea></p><button class="lien" id="copier" type="button">Copier la clé</button>`);
  vue.querySelector("form").onsubmit = async (ev) => { ev.preventDefault(); const b = vue.querySelector(".bouton"); b.disabled = true; $("suite").className = "doux"; $("suite").textContent = "Vigie envoie une première notification…"; const r = await lire("/m/notifications", { code: $("liaison").value }); if (!r || !$("suite")) return; b.disabled = false; $("suite").className = r.ok ? "" : "moins"; $("suite").textContent = r.ok ? "C'est relié. Une notification de Vigie vient de partir vers ton iPhone." : r.erreur; if (r.ok) $("liaison").value = ""; };
  $("copier").onclick = () => { $("cle").focus(); $("cle").setSelectionRange(0, 999); $("copier").textContent = document.execCommand("copy") ? "Clé copiée" : "Sélectionne la clé et copie-la"; };
}
function chercher() {
  ++e.demande; vue.innerHTML = `<h1>Chercher une action</h1><p><input id="q" type="search" placeholder="Nom ou ticker" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Nom ou ticker"></p><ul class="liste" id="res"></ul>`; const c = $("q"); let t; c.value = e.q;
  const go = async () => { const q = e.q = c.value.trim(), n = ++e.demande; if (!q) { $("res").innerHTML = ""; return; } const r = await lire("/m/chercher?q=" + encodeURIComponent(q)); if (!r || n !== e.demande) return; if (r.erreur) { $("res").innerHTML = `<li class="simple">${ech(r.erreur)}</li>`; return; }
    $("res").innerHTML = r.length ? r.map((l) => rangee(l, [ech(l.ticker), "", ech(l.place)])).join("") : `<li class="simple doux">Aucune action trouvée.</li>`; };
  c.oninput = () => { clearTimeout(t); t = setTimeout(go, 220); }; if (e.q) go();
}

// ---------- Une action
async function action(t) {
  const n = ++e.demande, l = e.noms[t] || { nom: t }, societeOk = !/[=^]|-USD$/.test(t); e.fiche = t;
  const tete = `<button class="lien" id="retour">Retour</button><h1>${ech(l.nom)}</h1>`, retour = () => { $("retour").onclick = () => history.back(); };
  vue.innerHTML = tete + `<p class="attente">Lecture de l'historique…</p>`; retour(); const d = await lire("/m/action/" + encodeURIComponent(t)); if (!d || n !== e.demande) return;
  if (d.erreur) { vue.innerHTML = tete; retour(); return panne(d.erreur, () => action(t)); }
  const N = d.cours.length, der = d.cours[N - 1], v = N > 1 ? der / d.cours[N - 2] - 1 : null; e.donneesFiche = d;
  vue.innerHTML = `${tete}<p class="nb gros">${fr(der)}</p><p><span class="nb ${sens(v)}">${pct(v)}</span> <span class="doux">séance du ${jourFR(d.dates[N - 1])}</span></p>
    <div class="periodes" role="group" aria-label="Période">${[[21, "1 mois"], [126, "6 mois"], [252, "1 an"], [1300, "5 ans"]].map(([k, x]) => `<button data-p="${k}">${x}</button>`).join("")}</div><p id="lu" class="doux"></p><svg id="courbe" role="img" aria-label="Cours de l'action"></svg><p class="doux">${societeOk ? "Cours ajusté des dividendes. " : ""}Glisse le doigt sur la courbe pour lire une date.</p>
    <h2>Son risque</h2><div class="cases"><div><span>Volatilité sur un an</span><b class="nb">${fr(d.vol * 100, 0)} %</b><small>${ech(d.nom_indice)} : ${fr(d.vol_indice * 100, 0)} %</small></div><div><span>Mauvaise séance</span><b class="nb">−${fr(d.perte * 100, 1)} %</b><small>dépassée 1 fois sur 100</small></div><div><span>Sous son plus haut</span><b class="nb">${pct(d.repli, 0)}</b><small>aujourd'hui</small></div><div><span>Pire chute</span><b class="nb">${pct(d.repli_max, 0)}</b><small>en ${fr(d.annees, 0)} ans</small></div></div><div id="avis"></div><div id="societe"></div>`;
  retour(); tracer(); if (!societeOk) return; societe(t, n); const a = await lire("/m/analystes/" + encodeURIComponent(t)); if (!a || a.erreur || n !== e.demande) return; const x = a.avis, tot = x ? x.achat + x.neutre + x.vente : 0, c = a.cible; if (!tot && !c) return;
  $("avis").innerHTML = `<h2>Les analystes</h2><div class="cases">${c && c.current ? `<div><span>Objectif moyen</span><b class="nb">${fr(c.mean, c.mean < 10 ? 2 : 0)}</b><small>${pct(c.mean / c.current - 1, 0)} par rapport au cours</small></div>` : ""}${tot ? `<div><span>Avis à l'achat</span><b class="nb">${fr(x.achat / tot * 100, 0)} %</b><small>sur ${tot} avis</small></div>` : ""}</div>${a.derniers.length ? `<ul class="liste">${a.derniers.map((z) => `<li class="simple">${ech(z.maison)} : ${ech(z.avis)}${z.sens ? z.sens > 0 ? " (relevé)" : " (abaissé)" : ""}<br><small>${jourFR(z.date, { day: "numeric", month: "long", year: "numeric" })}</small></li>`).join("")}</ul>` : ""}`;
}
function tracer() {
  const d = e.donneesFiche, s = $("courbe"); if (!d || !s) return; const n = Math.min(e.periode, d.cours.length - 1) + 1, C = d.cours.slice(-n), D = d.dates.slice(-n), W = s.clientWidth, H = 210, lo = Math.min(...C), hi = Math.max(...C), X = (i) => i / (n - 1) * W, Y = (v) => 22 + (hi - v) / ((hi - lo) || 1) * (H - 48);
  document.querySelectorAll(".periodes button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.p === e.periode)); s.setAttribute("viewBox", `0 0 ${W} ${H}`); const an = { month: "short", year: "numeric" }, court = n < 40 ? { day: "numeric", month: "short" } : an;
  s.innerHTML = `<g style="stroke:var(--bord)"><path d="M0 ${Y(hi)}H${W}M0 ${Y(lo)}H${W}"/></g><path d="${C.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("")}" fill="none" style="stroke:var(--trait);stroke-width:2;stroke-linejoin:round"/><g style="fill:var(--doux);font:12px 'IBM Plex Mono',monospace"><text x="0" y="${Y(hi) - 6}">${fr(hi)}</text><text x="0" y="${Y(lo) - 6}">${fr(lo)}</text><text x="0" y="${H - 6}">${jourFR(D[0], court)}</text><text x="${W}" y="${H - 6}" text-anchor="end">${jourFR(D[n - 1], court)}</text></g><g id="croix"></g>`;
  const ecrire = (i) => { $("lu").innerHTML = i == null ? `<span class="nb ${sens(C[n - 1] / C[0] - 1)}">${pct(C[n - 1] / C[0] - 1)}</span> sur la période` : `${jourFR(D[i], { day: "numeric", month: "long", year: "numeric" })} : <span class="nb">${fr(C[i])}</span>`; $("croix").innerHTML = i == null ? "" : `<path d="M${X(i)} 10V${H - 24}" style="stroke:var(--doux)"/><circle cx="${X(i)}" cy="${Y(C[i])}" r="5" style="fill:var(--trait);stroke:var(--fond);stroke-width:2"/>`; };
  const lireDoigt = (ev) => ecrire(Math.max(0, Math.min(n - 1, Math.round((ev.clientX - s.getBoundingClientRect().left) / W * (n - 1))))); s.onpointerdown = s.onpointermove = lireDoigt; s.onpointerleave = s.onpointercancel = s.onpointerup = () => ecrire(null); ecrire(null);
}

document.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; if (b.dataset.o) { history.replaceState({ o: b.dataset.o }, ""); scrollTo(0, 0); aller(b.dataset.o); } else if ("retour" in b.dataset) history.back(); else if ("relier" in b.dataset) entrer({ r: 1 }); else if (b.dataset.t) entrer({ t: b.dataset.t }); else if (b.dataset.v) entrer({ v: b.dataset.v }); else if (b.dataset.pl) { e.pl = b.dataset.pl; history.replaceState({ o: "placements", pl: e.pl }, ""); placements(); } else if (b.dataset.u) { e.univers = b.dataset.u; sousVue("carte"); } else if (b.dataset.p) { e.periode = +b.dataset.p; tracer(); } });
addEventListener("popstate", (ev) => { const s = ev.state || { o: "globe" }, y = s.y || 0; if (s.o) e.onglet = s.o; const fini = route(s); scrollTo(0, y); Promise.resolve(fini).then(() => { if (scrollY < y && history.state === ev.state) scrollTo(0, y); }); });
addEventListener("resize", () => $("courbe") && tracer());
document.addEventListener("visibilitychange", () => { if (!document.hidden && !e.fiche && !$("onglets").hidden && e.onglet === "placements") placements(); else if (!document.hidden && $("globe") && !$("onglets").hidden) chargerCouche(); });
history.replaceState({ o: "globe" }, ""); aller("globe");

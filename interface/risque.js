// =====================================================================
// RISQUE : contrôle des modèles de VaR, stress tests, mouvements inhabituels
// (chargé après outils2.js : utilise $, fr, pctTxt, sens, echapper, pcA, nbA, allerMode, couleur…)
// =====================================================================
const rq = { r: null, modele: null, debut: 0, fin: 0, survol: null, demande: 0, minuteur: null, numScenario: 0 };
const PERIODES_RQ = [["Tout", null, null], ["2008", "2008-07-01", "2009-06-30"], ["2011", "2011-06-01", "2012-01-31"],
                     ["2020", "2020-01-15", "2020-07-31"], ["2022", "2021-12-01", "2022-12-31"], ["12 derniers mois", "an", null]];
const EXPLICATIONS_RQ = {
  historique: "Regarde les 500 derniers jours et prend la 5e pire perte environ. Simple, mais un krach n'y pèse qu'une fois arrivé.",
  normale: "Suppose que les rendements suivent une courbe en cloche. Sous-estime les krachs.",
  ewma: "Donne plus de poids aux jours récents : réagit vite, mais garde la courbe en cloche.",
  garch: "Fait varier la volatilité d'un jour à l'autre et admet des chocs plus violents que la courbe en cloche.",
  filtree: "Prend les vrais chocs du passé et les remet à l'échelle de la volatilité du jour.",
  extremes: "Modélise uniquement la queue de la distribution, là où se trouvent les krachs.",
};
const eurosRq = (x) => x == null ? "—" : fr(x, 0).replace("-", "−") + " €";
const jourFr = (d) => new Date(d + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

window.ouvertureRisque = function (m) {
  if (m !== "risque") return;
  const pret = portefeuille.some(l => +l.montant > 0 && l.ticker !== "SANS_RISQUE");
  const b = document.querySelector('.rq-choix [data-source="portefeuille"]');
  b.disabled = !pret;
  b.title = pret ? "" : "Ajoute d'abord des actions et des montants dans l'onglet Portefeuille";
  if (rq.r) setTimeout(dessinerRisque, 30);
  else if (!rq.demande) mesurerRisque(pret ? "portefeuille" : "exemple");      // la page ne s'ouvre jamais vide
};
function ongletRisque(o) {
  $("rq-onglets").querySelectorAll("button").forEach(b => { const on = b.dataset.o === o; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  $("rq-mesure").hidden = o !== "mesure"; $("rq-vigie").hidden = o !== "vigie";
  if (o === "vigie") chargerVigie(); else if (rq.r) setTimeout(dessinerRisque, 30);
}
$("rq-onglets").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) ongletRisque(b.dataset.o); });
document.querySelector(".rq-choix").addEventListener("click", (e) => { const b = e.target.closest("[data-source]"); if (b) mesurerRisque(b.dataset.source); });

async function mesurerRisque(source) {
  const n = ++rq.demande, etat = $("rq-etat"), boutons = document.querySelectorAll(".rq-choix button");
  boutons.forEach(b => b.disabled = true);
  const fin = (texte) => { if (n === rq.demande) { etat.textContent = texte; boutons.forEach(b => b.disabled = false); ouvertureRisque("risque"); } };
  try {
    const { id, erreur } = await (await fetch("/api/risque", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source }) })).json();
    if (!id) return fin(erreur || "Demande impossible.");
    for (;;) {
      const s = await (await fetch(`/api/statut/${id}`)).json();
      if (n !== rq.demande) return;
      if (s.statut === "erreur") return fin(s.message);
      if (s.statut === "termine") { afficherRisque(s.risque); return fin(""); }
      etat.textContent = s.etape;
      await new Promise(r => setTimeout(r, 500));
    }
  } catch { fin("Impossible de joindre le serveur local."); }
}

function lectureRisque(r) {
  const h = r.controles.find(c => c.cle === "historique"), m = r.controles.find(c => c.cle === r.recommandation.cle);
  const l = [];
  l.push(r.recommandation.valide
    ? `Sur ${fr(m.jours, 0)} séances, <b>${r.recommandation.nb_valides} modèle${r.recommandation.nb_valides > 1 ? "s" : ""} sur 6</b> passe${r.recommandation.nb_valides > 1 ? "nt" : ""} les deux tests. Le plus précis est <b>${m.nom}</b> : ${m.depassements} dépassements pour ${fr(m.attendus, 0)} attendus.`
    : `<b>Aucun modèle ne passe les deux tests</b> sur ce portefeuille. Le moins mauvais est ${m.nom} (${m.depassements} dépassements pour ${fr(m.attendus, 0)} attendus) : ses chiffres sont à prendre avec prudence.`);
  if (m.cle !== "historique") l.push(h.ok_nombre && h.ok_grappes
    ? `La VaR historique passe aussi les tests ici, avec ${h.depassements} dépassements.`
    : `La VaR historique, la plus répandue, est rejetée : ${h.depassements} dépassements${h.ok_grappes ? "" : ", et ils arrivent <b>en grappes</b> : elle continue de regarder un passé calme alors que la crise a commencé"}.`);
  if (m.jours < 1000) l.push(`<b>Attention, peu de recul</b> : seulement ${fr(m.jours, 0)} séances testées. Avec si peu de données, un mauvais modèle peut réussir les tests par chance${r.controles[0].crises.every(k => k.depassements == null) ? ", et aucune grande crise n'est couverte" : ""}.`);
  const p = r.contributions[0];
  l.push(`Les pires jours, <b>${echapper(p.nom)}</b> pèse ${pcA(p.part_risque, 0)} des pertes pour ${pcA(p.poids, 0)} du portefeuille.`);
  return l;
}

function afficherRisque(r) {
  rq.r = r; rq.modele = r.recommandation.cle === "historique" ? "garch" : r.recommandation.cle;
  rq.debut = 0; rq.fin = r.serie.dates.length;
  const m = r.controles.find(c => c.cle === r.recommandation.cle), o = r.opcvm;
  const test = (ok) => `<span class="rq-test ${ok ? "oui" : "non"}">${ok ? "Réussi" : "Échoué"}</span>`;
  const feu = (f, n) => `<span class="rq-feu ${f}">${f[0].toUpperCase() + f.slice(1)}</span> <span class="note-a">${n}</span>`;
  const crises = r.controles[0].crises;
  $("rq-contenu").innerHTML = `
    <div class="kpis-s">
      <div><div class="l">VaR à un jour, seuil 99 %</div><div class="v">${eurosRq(m.var_demain * r.total)}</div><div class="note-a">${pcA(m.var_demain, 2)} du portefeuille, dépassée environ un jour sur 100</div></div>
      <div><div class="l">Perte moyenne des pires jours</div><div class="v">${eurosRq(m.es_demain * r.total)}</div><div class="note-a">moyenne des 2,5 % pires jours (expected shortfall)</div></div>
      <div><div class="l">Limite d'un fonds OPCVM</div><div class="v">${pcA(o.utilisation, 0)} utilisés</div>
        <div class="rq-jauge" role="img" aria-label="${pcA(o.utilisation, 0)} de la limite"><i class="${o.utilisation > 1 ? "trop" : ""}" style="width:${Math.min(o.utilisation * 100, 100)}%"></i></div>
        <div class="note-a">VaR à 20 jours de ${pcA(o.var_20j)}, maximum ${pcA(o.limite, 0)}</div></div>
      <div><div class="l">Modèle retenu</div><div class="v rq-nom">${m.nom}</div><div class="note-a">sur ${eurosRq(r.total)}, ${r.nb} lignes</div></div>
    </div>
    <div class="lecture-s">${lectureRisque(r).map(x => `<p>${x}</p>`).join("")}</div>

    <h3>Quel modèle a tenu ?</h3>
    <div class="dcf-defile"><table class="t-dcf t-risque"><thead><tr><th>Modèle</th><th>Dépassements</th><th title="Test de Kupiec : le nombre de dépassements est-il compatible avec 1 % ?">Bon nombre</th>
      <th title="Test de Christoffersen : les dépassements sont-ils indépendants, ou arrivent-ils les uns après les autres ?">Pas de grappes</th>
      ${crises.map(c => `<th title="${c.nom} : environ ${nbA(c.attendus)} attendus">${c.nom.slice(-4)}</th>`).join("")}
      <th title="Feux tricolores de Bâle : dépassements sur les 250 dernières séances">Feu actuel</th><th title="Le plus grand nombre de dépassements sur 250 séances de suite">Pire période</th><th>VaR moyenne</th></tr></thead><tbody>
      ${r.controles.map(c => `<tr data-modele="${c.cle}" class="cliquable${c.cle === r.recommandation.cle ? " rq-retenu" : ""}" title="${EXPLICATIONS_RQ[c.cle]}">
        <th scope="row">${c.nom}${c.cle === r.recommandation.cle ? ' <span class="note-a">retenu</span>' : ""}</th><td>${c.depassements} <span class="note-a">/ ${fr(c.attendus, 0)}</span></td>
        <td>${test(c.ok_nombre)}</td><td>${test(c.ok_grappes)}</td>${c.crises.map(k => `<td>${k.depassements ?? "—"}</td>`).join("")}
        <td>${feu(c.feu, c.recents)}</td><td>${feu(c.feu_pire, c.pire_annee)}</td><td>${pcA(c.var_moyenne, 2)}</td></tr>`).join("")}
      <tr class="total"><th scope="row">Attendus</th><td>${fr(r.controles[0].attendus, 0)}</td><td></td><td></td>${crises.map(k => `<td>${nbA(k.attendus)}</td>`).join("")}<td>2,5</td><td></td><td></td></tr>
    </tbody></table></div>
    <p class="note-a">Test du ${jourFr(r.debut)} au ${jourFr(r.fin)}. Chaque prévision n'utilise que les données connues la veille. Un test est réussi quand sa p-value
      dépasse 5 %. Feu de Bâle : vert jusqu'à 4 dépassements, orange de 5 à 9, rouge à partir de 10. Parmi les modèles qui réussissent les deux tests, l'app retient
      celui dont l'erreur de prévision est la plus faible. Clique sur un modèle pour le voir sur le graphique.</p>

    <h3>Les pertes face aux prévisions</h3>
    <div class="rq-barre"><div class="presets" id="rq-periodes">${PERIODES_RQ.map((p, i) => `<button data-p="${i}" class="${i ? "" : "on"}">${p[0]}</button>`).join("")}</div>
      <label class="note-a">Comparer à l'historique : <select id="rq-modele">${r.controles.filter(c => c.cle !== "historique").map(c => `<option value="${c.cle}" ${c.cle === rq.modele ? "selected" : ""}>${c.nom}</option>`).join("")}</select></label></div>
    <div class="legende rq-legende" id="rq-legende"></div>
    <div class="rq-zone"><canvas id="rq-canvas" role="img" aria-label="Rendement quotidien du portefeuille et limites de perte prévues par deux modèles"></canvas><div class="rq-bulle" id="rq-bulle" hidden></div></div>
    <p class="note-a" id="rq-explication"></p>

    <div class="dcf-grille">
      <div><h3>Et si une crise revenait demain ?</h3>
        ${r.stress.length ? `<div class="rq-stress">${barresStress(r)}</div>` : ""}
        <p class="note-a">Pertes du portefeuille actuel entre le plus haut et le plus bas de chaque crise.${r.stress.some(s => s.estimes.length)
          ? " Estimé avec le bêta et l'indice de leur place pour les lignes pas encore cotées : " + r.stress.filter(s => s.estimes.length).map(s => `${s.nom} (${s.estimes.map(echapper).join(", ")})`).join(" ; ") + "." : ""}</p></div>
      <div><h3>Ton propre scénario</h3>
        <label class="rq-curseur">Marchés actions <output id="rq-o-marche"></output><input type="range" id="rq-marche" min="-60" max="30" step="1" value="${r.scenario.marche * 100}"></label>
        <label class="rq-curseur">Dollar face à l'euro <output id="rq-o-dollar"></output><input type="range" id="rq-dollar" min="-30" max="30" step="1" value="${r.scenario.dollar * 100}"></label>
        <label class="rq-curseur">Pétrole (Brent) <output id="rq-o-baril"></output><input type="range" id="rq-baril" min="-50" max="50" step="5" value="0"></label>
        <div id="rq-scenario" aria-live="polite"></div></div>
    </div>

    <h3>Qui fait perdre de l'argent les mauvais jours ?</h3>
    <div class="legende"><span style="--c:var(--doux)">Poids dans le portefeuille</span><span style="--c:var(--or)">Part des pertes les 2,5 % pires jours</span></div>
    <div class="rq-contrib">${barresContributions(r)}</div>

    <h3>Limites de la mesure</h3>
    <ul class="rq-limites">
      <li>Le passé est rejoué avec les <b>poids d'aujourd'hui</b>, comme si le portefeuille n'avait jamais changé.</li>
      <li>L'historique commence quand la ligne la plus récente a été cotée : ici ${echapper(r.limitante)}, avec des données depuis le ${jourFr(r.debut_donnees)}.</li>
      <li>La VaR à 20 jours est la VaR d'un jour × √20, une approximation admise par le régulateur mais fausse quand les pertes s'enchaînent.</li>
      <li>Wall Street ferme après l'Europe, ce qui brouille le risque quotidien d'un portefeuille mixte. ${r.vol_hebdo > r.vol_quotidienne * 1.05
        ? `Ici, la volatilité mesurée par semaine (${pcA(r.vol_hebdo)}) dépasse celle mesurée par jour (${pcA(r.vol_quotidienne)}) : <b>la VaR est probablement un peu trop basse</b>.`
        : `Ici l'effet est faible : ${pcA(r.vol_quotidienne)} de volatilité mesurée par jour, ${pcA(r.vol_hebdo)} par semaine.`}</li>
    </ul>`;
  majScenario(r.scenario);
  brancherRisque();
  dessinerRisque();
}

function barresStress(r) {
  const mx = Math.max(...r.stress.map(s => Math.abs(s.perte)), 0.01);
  return r.stress.map(s => `<div class="rq-ligne" title="Ligne la plus touchée : ${echapper(s.pire.nom)}, ${pctTxt(s.pire.variation, 0)}"><span>${s.nom}</span>
    <i class="${s.perte < 0 ? "perte" : "gain"}" style="width:${Math.abs(s.perte) / mx * 100}%"></i><b>${pctTxt(s.perte)}</b><em>${eurosRq(s.perte * r.total)}</em></div>`).join("");
}
function barresContributions(r) {
  const mx = Math.max(...r.contributions.flatMap(c => [c.poids, Math.abs(c.part_risque)]), 0.01), L = x => `${Math.abs(x) / mx * 100}%`;
  return r.contributions.map(c => `<div class="rq-contr"><span>${echapper(c.nom)}</span><div><i class="poids" style="width:${L(c.poids)}"></i><i class="risque${c.part_risque < 0 ? " protege" : ""}" style="width:${L(c.part_risque)}"></i></div>
    <b>${pcA(c.poids, 0)}</b><b>${c.part_risque < 0 ? "protège " : ""}${pcA(c.part_risque, 0)}</b></div>`).join("");
}
function rqBouge(s) {      // les trois lignes qui pèsent le plus sur le résultat, en laissant de côté celles qui ne bougent pas
  const L = s.lignes.filter(l => Math.abs(l.variation) >= .005), signe = s.perte < 0 ? 1 : -1, T = L.filter(l => l.variation * signe < 0).sort((a, b) => (a.effet - b.effet) * signe).slice(0, 3), autres = L.filter(l => l.variation * signe > 0).sort((a, b) => (b.effet - a.effet) * signe).slice(0, 1), nom = (l) => `${echapper(l.nom)} (${pctTxt(l.variation, 0)})`;
  return !L.length ? "Aucune ligne ne bouge nettement. " : (T.length ? `${signe > 0 ? "Le plus touché" : "Ce qui gagne le plus"} : ${T.map(nom).join(", ")}. ` : "") + (autres.length ? `Dans l'autre sens : ${autres.map(nom).join(", ")}. ` : "");
}
function majScenario(s) {
  $("rq-o-marche").textContent = pctTxt(s.marche, 0); $("rq-o-dollar").textContent = pctTxt(s.dollar, 0); $("rq-o-baril").textContent = pctTxt(s.baril || 0, 0);
  $("rq-scenario").innerHTML = `<p class="rq-total ${sens(s.perte)}">${pctTxt(s.perte)} <span>${eurosRq(s.perte * rq.r.total)}</span></p>
    <p class="note-a">${rqBouge(s)}Chaque action suit l'indice de sa place selon son bêta, et le Brent quand le lien est net depuis cinq ans ;
      les obligations et l'or réagissent donc très peu ici, alors qu'une vraie crise peut les faire bouger dans les deux sens.</p>`;
}

function brancherRisque() {
  $("rq-periodes").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("rq-periodes").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    let [, d, f] = PERIODES_RQ[+b.dataset.p]; const D = rq.r.serie.dates;
    if (d === "an") { rq.debut = Math.max(0, D.length - 252); rq.fin = D.length; }
    else { const i = d ? D.findIndex(x => x >= d) : 0, j = f ? D.findIndex(x => x > f) : D.length; rq.debut = Math.max(i, 0); rq.fin = j < 0 ? D.length : j; }
    rq.survol = null; dessinerRisque();
  });
  // Périodes antérieures à l'historique du portefeuille : inutile de les proposer
  $("rq-periodes").querySelectorAll("button").forEach(b => { const d = PERIODES_RQ[+b.dataset.p][2]; if (d && d < rq.r.serie.dates[0]) b.disabled = true; });
  const choisirModele = (m) => { if (m === "historique") return; rq.modele = m; $("rq-modele").value = m; dessinerRisque(); };
  $("rq-modele").addEventListener("change", (e) => choisirModele(e.target.value));
  document.querySelector(".t-risque").addEventListener("click", (e) => { const t = e.target.closest("tr[data-modele]"); if (t) choisirModele(t.dataset.modele); });
  ["rq-marche", "rq-dollar", "rq-baril"].forEach(id => $(id).addEventListener("input", () => {
    $("rq-o-marche").textContent = pctTxt(+$("rq-marche").value / 100, 0); $("rq-o-dollar").textContent = pctTxt(+$("rq-dollar").value / 100, 0); $("rq-o-baril").textContent = pctTxt(+$("rq-baril").value / 100, 0);
    clearTimeout(rq.minuteur);
    rq.minuteur = setTimeout(async () => {
      const n = ++rq.numScenario;
      const s = await (await fetch("/api/risque/scenario", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: rq.r.source, marche: +$("rq-marche").value / 100, dollar: +$("rq-dollar").value / 100, baril: +$("rq-baril").value / 100 }) })).json();
      if (n !== rq.numScenario) return;
      if (s.erreur) $("rq-scenario").innerHTML = `<p class="note-a">${echapper(s.erreur)}</p>`; else majScenario(s);
    }, 120);
  }));
  const cv = $("rq-canvas");
  cv.addEventListener("pointermove", (e) => { rq.survol = e.offsetX; dessinerRisque(); });
  cv.addEventListener("pointerleave", () => { rq.survol = null; dessinerRisque(); });
}

// Rendements du jour (barres) et limites prévues la veille par deux modèles (lignes)
function dessinerRisque() {
  const cv = $("rq-canvas"); if (!cv || !rq.r || !cv.clientWidth) return;
  const S = rq.r.serie, W = cv.clientWidth, H = cv.clientHeight, k = devicePixelRatio || 1, c = cv.getContext("2d");
  cv.width = W * k; cv.height = H * k; c.setTransform(k, 0, 0, k, 0, 0);
  const C = { doux: couleur("--doux"), bord: couleur("--bord"), or: couleur("--g-or"), bleu: couleur("--g-bleu"), rouge: couleur("--rouge"), carte: couleur("--carte") };
  const g = 52, d = 12, h = 10, b = 24, n = rq.fin - rq.debut, pas = (W - g - d) / n;
  const nom = rq.r.controles.find(m => m.cle === rq.modele).nom;
  const dep = (m) => { let x = 0; for (let i = rq.debut; i < rq.fin; i++) if (S.r[i] < -S[m][i]) x++; return x; };
  const nbDep = (m) => { const x = dep(m); return `${x} dépassement${x > 1 ? "s" : ""}`; };
  $("rq-legende").innerHTML = `<span style="--c:${C.bleu}">Historique : ${nbDep("historique")}</span><span style="--c:${C.or}">${nom} : ${nbDep(rq.modele)}</span><span style="--c:${C.rouge}">Jour au-delà de ${nom}</span>
    <em class="note-a">${nbA(n * 0.01)} attendus sur la période</em>`;
  $("rq-explication").textContent = `${nom} : ${EXPLICATIONS_RQ[rq.modele]}`;
  let mn = 0, mx = 0;
  for (let i = rq.debut; i < rq.fin; i++) { mn = Math.min(mn, S.r[i], -S.historique[i], -S[rq.modele][i]); mx = Math.max(mx, S.r[i]); }
  mn *= 1.05; mx *= 1.05;
  const X = i => g + (i - rq.debut + 0.5) * pas, Y = v => h + (mx - v) / (mx - mn) * (H - h - b);
  c.font = "12px 'IBM Plex Sans', sans-serif"; c.textAlign = "right"; c.textBaseline = "middle";
  const e = [0.01, 0.02, 0.05, 0.1].find(x => (mx - mn) / x <= 7) || 0.1;
  for (let v = Math.ceil(mn / e) * e; v <= mx; v += e) {
    c.strokeStyle = C.bord; c.lineWidth = 1; c.beginPath(); c.moveTo(g, Y(v)); c.lineTo(W - d, Y(v)); c.stroke();
    c.fillStyle = C.doux; c.fillText(fr(v * 100, 0).replace("-", "−") + " %", g - 8, Y(v));
  }
  c.fillStyle = C.doux; c.globalAlpha = 0.55;
  for (let i = rq.debut; i < rq.fin; i++) { const y = Y(S.r[i]), z = Y(0); c.fillRect(X(i) - Math.max(pas * 0.35, 0.4), Math.min(y, z), Math.max(pas * 0.7, 0.8), Math.abs(y - z)); }
  c.globalAlpha = 1;
  for (const [m, col] of [["historique", C.bleu], [rq.modele, C.or]]) {
    c.strokeStyle = col; c.lineWidth = n > 1500 ? 1.4 : 2; c.lineJoin = "round"; c.beginPath();
    for (let i = rq.debut; i < rq.fin; i++) i === rq.debut ? c.moveTo(X(i), Y(-S[m][i])) : c.lineTo(X(i), Y(-S[m][i]));
    c.stroke();
  }
  for (let i = rq.debut; i < rq.fin; i++) if (S.r[i] < -S[rq.modele][i]) {
    c.beginPath(); c.arc(X(i), Y(S.r[i]), n > 1500 ? 3 : 4, 0, 7); c.fillStyle = C.rouge; c.fill(); c.strokeStyle = C.carte; c.lineWidth = 1.5; c.stroke();
  }
  c.fillStyle = C.doux; c.textBaseline = "alphabetic";
  for (let j = 0; j < 6; j++) { const i = Math.min(rq.debut + Math.round(j / 5 * (n - 1)), rq.fin - 1); c.textAlign = j === 0 ? "left" : j === 5 ? "right" : "center";
    c.fillText(new Date(S.dates[i] + "T12:00").toLocaleDateString("fr-FR", { month: "short", year: "numeric" }), X(i), H - 6); }
  const bulle = $("rq-bulle");
  if (rq.survol == null || rq.survol < g || rq.survol > W - d) { bulle.hidden = true; return; }
  const i = Math.min(Math.max(rq.debut + Math.floor((rq.survol - g) / pas), rq.debut), rq.fin - 1);
  c.strokeStyle = C.doux; c.lineWidth = 1; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(X(i), h); c.lineTo(X(i), H - b); c.stroke(); c.setLineDash([]);
  const etat = (m) => S.r[i] < -S[m][i] ? " · dépassée" : "";
  bulle.innerHTML = `<b>${jourFr(S.dates[i])}</b><br>Portefeuille : <b class="${sens(S.r[i])}">${pctTxt(S.r[i], 2)}</b><br>Limite historique : ${pcA(-S.historique[i], 2)}${etat("historique")}<br>Limite ${nom} : ${pcA(-S[rq.modele][i], 2)}${etat(rq.modele)}`;
  bulle.hidden = false;
  bulle.style.left = (X(i) + 14 + bulle.offsetWidth > W ? X(i) - 14 - bulle.offsetWidth : X(i) + 14) + "px";
}
window.addEventListener("resize", () => { if (mode === "risque") dessinerRisque(); });
new MutationObserver(() => { if (mode === "risque") dessinerRisque(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ---------------------------------------------------------------------
// MOUVEMENTS INHABITUELS
// ---------------------------------------------------------------------
const sigma = (x) => (x >= 0 ? "+" : "−") + fr(Math.abs(x), 1) + " σ";
const uneSur = (x) => x < 1.5 ? "chaque jour ou presque" : `1 séance sur ${fr(x, 0)}`;
async function chargerVigie() {
  const z = $("vg-contenu");
  if (!z.innerHTML) z.innerHTML = `<p class="note-a" role="status">Lecture de dix ans de marchés…</p>`;
  let r;
  try { r = await (await fetch("/api/vigie")).json(); } catch { r = { erreur: "Impossible de joindre le serveur local." }; }
  if (r.erreur) { z.innerHTML = `<p class="note-a">${echapper(r.erreur)}</p>`; return; }
  const groupes = [...new Set(r.actifs.map(a => a.groupe))];
  const n = r.mouvements.length, at = Math.round(r.attendus);
  z.innerHTML = `<div class="lecture-s"><p><b>${n || "Aucun"} mouvement${n > 1 ? "s" : ""} inhabituel${n > 1 ? "s" : ""}</b> sur les ${r.jours} dernières séances, parmi ${r.suivis} actifs suivis.
      Le hasard seul en donnerait environ ${at} : ${n > at * 1.8 ? "la période est nettement plus agitée que la normale." : n < at * 0.6 ? "la période est plutôt calme." : "rien d'anormal dans l'ensemble."}</p></div>
    <h3>Mouvements inhabituels récents</h3>
    ${n ? `<div class="vg-liste">${r.mouvements.map(m => `<article class="vg-carte"><div class="vg-tete"><b>${echapper(m.nom)}</b><span class="note-a">${jourFr(m.date)}</span></div>
      <p class="vg-chiffre ${sens(m.variation)}">${pctTxt(m.variation, 2)} <span>${sigma(m.sigmas)}</span></p>
      <p>${m.record ? `Le mouvement le plus anormal en ${fr(m.seances, 0)} séances.` : `Arrive ${uneSur(m.une_sur)}.`}</p>
      <p class="note-a">${m.ensemble.length ? "Le même jour : " + m.ensemble.map(e => `${echapper(e.nom)} ${sigma(e.sigmas)}`).join(", ") : "Aucun autre actif suivi n'a bougé de façon inhabituelle : le mouvement lui est propre."}</p>
      ${m.annonces.length ? `<p class="note-a">Annonces du jour : ${m.annonces.map(echapper).join(", ")}</p>` : ""}</article>`).join("")}</div>`
      : `<p class="note-a">Aucun actif suivi n'a fait un mouvement qu'il ne fait qu'une séance sur cent.</p>`}
    <h3>Dernière séance et régime de volatilité</h3>
    <div class="dcf-defile"><table class="t-dcf t-vigie"><thead><tr><th>Actif</th><th>Séance</th><th>Variation</th><th>Écart</th><th>Rareté</th><th>Volatilité</th><th>Régime</th></tr></thead><tbody>
    ${groupes.map(g => `<tr class="vg-groupe"><th colspan="7" scope="colgroup">${echapper(g)}</th></tr>` + r.actifs.filter(a => a.groupe === g).map(a => `<tr class="cliquable" data-t="${echapper(a.ticker)}" data-n="${echapper(a.nom)}">
      <th scope="row">${echapper(a.nom)}</th><td>${jourFr(a.date).replace(/ \d{4}$/, "")}</td><td class="${sens(a.variation)}">${pctTxt(a.variation, 2)}</td><td>${sigma(a.sigmas)}</td><td>${uneSur(a.une_sur)}</td>
      <td>${a.regime ? pcA(a.regime.volatilite, 0) : "—"}</td><td>${a.regime ? `<span class="vg-regime" title="Plus agité que ${pcA(a.regime.rang, 0)} de son historique ; médiane ${pcA(a.regime.mediane, 0)}"><i><em style="left:${a.regime.rang * 100}%"></em></i>${a.regime.nom}</span>` : "—"}</td></tr>`).join("")).join("")}
    </tbody></table></div>
    <p class="note-a">Écart : variation divisée par la volatilité prévue la veille. Régime : volatilité des 20 dernières séances comparée à dix ans d'historique de l'actif
      (calme sous le premier quart, agité au-dessus du dernier quart, crise dans les 5 % les plus hauts). Clique sur un actif pour ouvrir son graphique.
      Ajoute des actions à ton portefeuille ou à ta liste de suivi pour les voir ici.</p>`;
}
$("vg-contenu").addEventListener("click", (e) => { const t = e.target.closest("tr[data-t]"); if (t) ouvrirGraphique(t.dataset.t, t.dataset.n); });

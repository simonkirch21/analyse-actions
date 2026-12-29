// =====================================================================
// PORTEFEUILLE OPTIMAL : profil, capital, nombre d'actions et marchés ; le calcul est fait par optimal.py
// =====================================================================
(() => {
  const op = { profil: "calme", marches: ["fr"], r: null, demande: 0 }, CLE = "vigie-optimal", eur = (x, d = 0) => fr(x, d) + "\u00a0€", pc = (x, d = 1) => moins(fr(x * 100, d)) + "\u00a0%";
  const PROFILS = [["risque", "Risque", "Vise la hausse la plus forte, accepte de grosses baisses"], ["dividende", "Dividende", "Vise le revenu versé chaque année"], ["calme", "Calme", "Vise les plus petites variations"]];
  const MARCHES = [["fr", "Françaises"], ["us", "Américaines"], ["euronext", "Tout Euronext"], ["nl", "Pays-Bas"], ["be", "Belgique"], ["it", "Italie"], ["no", "Norvège"], ["de", "Allemagne"], ["gb", "Royaume-Uni"], ["es", "Espagne"], ["ch", "Suisse"], ["se", "Suède"]], EURONEXT = ["fr", "nl", "be", "it", "no"];
  try { const m = JSON.parse(localStorage.getItem(CLE)); if (m && PROFILS.some(p => p[0] === m.profil) && m.marches?.length) { Object.assign(op, { profil: m.profil, marches: m.marches.filter(x => MARCHES.some(y => y[0] === x)) }); $("op-capital").value = m.capital; $("op-nombre").value = m.nombre; $("op-entieres").checked = m.entieres !== false; } } catch {}
  if (!op.marches.length) op.marches = ["fr"];
  const choix = () => ({ profil: op.profil, marches: op.marches, capital: +$("op-capital").value, nombre: +$("op-nombre").value, entieres: $("op-entieres").checked });
  function reglages() {
    $("op-profils").innerHTML = PROFILS.map(([c, n, d]) => `<button type="button" data-p="${c}" aria-pressed="${c === op.profil}"><b>${n}</b><span>${d}</span></button>`).join("");
    $("op-marches").innerHTML = MARCHES.map(([c, n]) => `<button type="button" data-m2="${c}" aria-pressed="${op.marches.includes(c)}">${n}</button>`).join(""); $("op-nb").textContent = $("op-nombre").value;
  }
  $("op-profils").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (!b) return; op.profil = b.dataset.p; reglages(); $("op-profils").querySelector(`[data-p="${op.profil}"]`).focus(); });
  $("op-marches").addEventListener("click", (e) => {
    const b = e.target.closest("[data-m2]"); if (!b) return; const c = b.dataset.m2; let m = op.marches.includes(c) ? op.marches.filter(x => x !== c) : [...op.marches, c];
    if (m.includes(c)) m = c === "euronext" ? m.filter(x => !EURONEXT.includes(x)) : EURONEXT.includes(c) ? m.filter(x => x !== "euronext") : m;      // « Tout Euronext » contient déjà chaque pays
    if (m.length) op.marches = m; reglages(); $("op-marches").querySelector(`[data-m2="${c}"]`).focus();
  });
  $("op-nombre").addEventListener("input", () => { $("op-nb").textContent = $("op-nombre").value; });
  $("op-form").addEventListener("submit", (e) => { e.preventDefault(); calculer(); });
  $("op-revoir").addEventListener("click", () => { if (!op.occupe) Taureau.jouer(); });

  async function calculer() {
    const c = choix(), n = ++op.demande, etat = $("op-etat"), b = $("op-lancer"), t0 = performance.now(); op.occupe = true; b.disabled = true; $("op-resultat").classList.add("attend"); etat.textContent = "Tri des entreprises…"; etat.classList.remove("faute");
    try { localStorage.setItem(CLE, JSON.stringify(c)); } catch {}
    const fin = (texte, faute) => { if (n !== op.demande) return; op.occupe = false; b.disabled = false; $("op-resultat").classList.remove("attend"); etat.textContent = texte; etat.classList.toggle("faute", !!faute); if (faute) Taureau.etat.mode = "arret"; };
    Taureau.galoper();
    try {
      const { id, erreur } = await (await fetch("/api/optimal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) })).json(); if (!id) return fin(erreur || "Demande impossible.", true);
      for (;;) {
        const s = await (await fetch(`/api/statut/${id}`)).json(); if (n !== op.demande) return;
        if (s.statut === "erreur") return fin(s.message, true);
        if (s.statut === "termine") { op.r = s.optimal; await new Promise(r => setTimeout(r, Math.max(0, 900 - (performance.now() - t0)))); await Promise.race([Taureau.charger(), new Promise(r => setTimeout(r, 4500))]); if (n !== op.demande) return; afficher(op.r);      // fenêtre cachée ou page défilée : l'animation est en pause, pas les résultats
          return fin(""); }
        etat.textContent = s.etape; await new Promise(r => setTimeout(r, 350));
      }
    } catch { fin("Impossible de joindre le serveur local.", true); }
  }

  function lecture(r) {
    const m = r.passe.monde, p = r.passe.portefeuille, l = [], g = r.lignes[0], s = r.secteurs[0], q = [...r.lignes].sort((a, b) => b.risque - a.risque)[0], an = r.debut.slice(0, 4) === "2021" && r.debut.slice(5, 7) === "12" ? "2022" : r.debut.slice(0, 4);
    l.push(`Ce portefeuille bouge en général de <b>${pc(r.vol, 0)}</b> sur un an : environ ${eur(r.investi * r.vol)} de plus ou de moins, deux années sur trois.`);
    if (m) l.push(`Depuis ${an}, ces actions ont varié ${p.vol < m.vol * .93 ? "moins" : p.vol > m.vol * 1.07 ? "plus" : "autant"} que les grandes entreprises mondiales (${pc(p.vol, 0)} contre ${pc(m.vol, 0)}), avec une pire baisse de <b>${pc(p.pire, 0)}</b> contre ${pc(m.pire, 0)}.`);
    l.push(q.risque > q.poids * 1.25 ? `${echapper(q.nom)} pèse ${pc(q.poids, 0)} du portefeuille mais apporte <b>${pc(q.risque, 0)} du risque</b> : c'est la ligne à surveiller.` : `La plus grosse ligne est ${echapper(g.nom)} (${pc(g.poids, 0)}) et le premier secteur est « ${echapper(s[0])} » (${pc(s[1], 0)}).`);
    if (r.trop_cheres) l.push(`${r.trop_cheres > 1 ? `${r.trop_cheres} entreprises ont été écartées car une seule de leurs actions dépasserait` : "Une entreprise a été écartée car une seule de ses actions dépasserait"} une part égale de ton capital (${eur(r.capital / r.nombre)}).`);
    return l;
  }
  function afficher(r) {
    const max = Math.max(...r.lignes.map(l => Math.max(l.poids, l.risque))), p = r.passe.portefeuille, qte = (q) => r.entieres ? fr(q, 0) : fr(q, 3);
    $("op-resultat").innerHTML = `<div class="op-tete"><h3>${r.nom_profil}, ${r.nombre} actions</h3><p class="note-a">${r.etudiees} entreprises comparées, cours du ${new Date(r.date).toLocaleDateString("fr-FR")}</p></div>
      <dl class="op-chiffres"><div><dt>Investi</dt><dd>${eur(r.investi)}</dd><small>${eur(r.reste, r.reste < 10 ? 2 : 0)} non placés</small></div><div><dt>Dividendes par an</dt><dd>${eur(r.dividendes)}</dd><small>${pc(r.dividendes / r.investi)}, avant impôt</small></div>
        <div><dt>Variation sur un an</dt><dd>${pc(r.vol)}</dd><small>± ${eur(r.investi * r.vol)}</small></div><div><dt>Pire baisse passée</dt><dd class="${sens(p.pire)}">${pc(p.pire)}</dd><small>${moins(eur(r.investi * p.pire))}</small></div></dl>
      <div class="op-table"><table class="t-pf"><thead><tr><th>Entreprise</th><th>Secteur</th><th class="n">Actions</th><th class="n">Prix</th><th class="n">Montant</th><th>Part du capital et du risque</th><th class="n">Dividende</th></tr></thead><tbody>${r.lignes.map(l => `<tr data-t="${echapper(l.ticker)}"><td><button type="button" class="op-nom">${logoActif(l.ticker, l.nom)}<span><b>${echapper(l.nom)}</b><small>${echapper(l.ticker)}, ${echapper(l.place)}</small></span></button></td><td>${echapper(l.secteur)}</td><td class="n">${qte(l.quantite)}</td><td class="n">${eur(l.prix, 2)}</td><td class="n">${eur(l.montant)}</td>
        <td><div class="op-barres"><i style="width:${(l.poids / max * 100).toFixed(1)}%"></i><em>${pc(l.poids)}</em><i class="r" style="width:${(l.risque / max * 100).toFixed(1)}%"></i><em>${pc(l.risque)}</em></div></td><td class="n">${pc(l.rdt_div)}</td></tr>`).join("")}</tbody></table></div>
      <p class="op-legende"><span>Part du capital</span><span class="r">Part du risque</span></p>
      <div class="op-lecture">${lecture(r).map(x => `<p>${x}</p>`).join("")}</div>
      <div class="pf-actions"><button class="bouton" type="button" id="op-fictif" ${r.entieres ? "" : "disabled title=\"La Bourse fictive n'accepte que des actions entières\""}>Tester en Bourse fictive</button><button class="bouton secondaire" type="button" id="op-ajouter">Copier dans mon portefeuille</button><span class="note-a" id="op-suite" role="status"></span></div>
      <details class="op-methode"><summary>Comment c'est calculé, et ce que ça ne dit pas</summary><p>L'app garde les entreprises des marchés choisis qui collent au profil, mesure 5 ans de variations en euros, puis cherche la combinaison qui répond le mieux à l'objectif (méthode de Markowitz). Aucun secteur ne vise plus de 40 % ; l'arrondi à des actions entières peut dépasser un peu cette limite.</p>
        <p><b>Risque</b> cherche le rendement attendu le plus élevé, estimé avec le bêta (${pc(r.taux, 0)} sans risque, plus ${pc(r.prime, 0)} par point de bêta). C'est une hypothèse : ici elle donne ${pc(r.rendement_attendu)} par an. <b>Dividende</b> cherche le revenu, en écartant les rendements au-delà de 9 %, souvent signe d'une coupe à venir. <b>Calme</b> cherche la variation la plus faible.</p>
        <p>« Optimal » veut dire optimal sur le passé. Les actions calmes d'hier sont choisies parce qu'elles l'ont été : la suite sera presque toujours un peu moins bonne que ces chiffres. C'est un calcul pour apprendre, pas un conseil d'achat.</p></details>`;
    $("op-ajouter").addEventListener("click", copier); $("op-fictif").addEventListener("click", tester);
  }
  $("op-resultat").addEventListener("click", (e) => { const tr = e.target.closest(".op-nom") && e.target.closest("tr"); if (!tr) return; const l = op.r.lignes.find(x => x.ticker === tr.dataset.t); allerMode("simple"); lancerAnalyse({ ticker: l.ticker, nom: l.nom, place: l.place }, false); });
  function copier() {
    const deja = op.r.lignes.filter(l => portefeuille.some(x => x.ticker === l.ticker)), neuves = op.r.lignes.filter(l => !deja.includes(l)); neuves.forEach(l => portefeuille.push({ ticker: l.ticker, nom: l.nom, place: l.place, montant: Math.round(l.montant) })); sauverPf(); afficherPf();
    $("op-suite").textContent = `${neuves.length} ligne${neuves.length > 1 ? "s ajoutées" : " ajoutée"} à ton portefeuille.` + (deja.length ? ` ${deja.length} y ${deja.length > 1 ? "étaient déjà : montants inchangés" : "était déjà : montant inchangé"}.` : ""); $("op-ajouter").disabled = true;
  }
  async function tester() {
    const r = op.r, b = $("op-fictif"), z = $("op-suite"); b.disabled = true; z.textContent = "Achats fictifs aux derniers cours…";
    try {
      const f = await (await fetch("/api/fictifs/compose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nom: `${r.nom_profil}, ${r.nombre} actions`, capital: r.capital, lignes: r.lignes.map(l => ({ ticker: l.ticker, nom: l.nom, quantite: l.quantite })) }) })).json(); if (f.erreur) throw new Error(f.erreur);
      fxCourant = f.id; z.innerHTML = `Portefeuille fictif créé, sans frais.${f.absentes.length ? ` Non achetées : ${echapper(f.absentes.join(", "))}.` : ""} <button type="button" class="lien" id="op-voir">Le voir</button>`; $("op-voir").addEventListener("click", () => allerMode("fictifs"));
    } catch (e) { z.textContent = e instanceof TypeError ? "Impossible de joindre le serveur local." : e.message; b.disabled = false; }
  }
  reglages(); let scene = null;
  window.ouvertureOptimal = () => { if (!scene) { scene = S3.poser("taureau", $("op-scene"), Taureau.image); if (scene) { const T = Taureau.etat, essai = () => { if (T.absent || op.occupe) return; T.corps && T.vu ? Taureau.jouer() : setTimeout(essai, 120); }; setTimeout(essai, 250); } } };
})();

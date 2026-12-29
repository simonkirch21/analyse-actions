// =====================================================================
// OÙ PART L'ARGENT ? Cent pièces de laiton pour cent euros de ventes. Chaque dépense emporte sa pile ; ce qui reste est le bénéfice.
// Quand les ventes ne suffisent pas, les pièces qui manquent sont rouges.
// =====================================================================
(() => {
  const { MAT, Maille, m4, suite, projeter, CALME } = Atelier, { doux } = S3;
  const CHARGES = {      // nom court sous la pile, nom complet, explication
    cout: ["Coût des ventes", "Coût des ventes", "Matières, fabrication, taxes sur les produits"], commercial: ["Commerce", "Commerce et administration", "Boutiques, publicité, sièges, salaires de bureau"], recherche: ["Recherche", "Recherche et développement", "Inventer les produits de demain"],
    autres: ["Autres frais", "Autres frais d'exploitation", "Amortissements et frais divers"], finance: ["Intérêts", "Intérêts et exceptionnel", "Coût de la dette, ventes d'actifs, dépréciations"], sinistres: ["Indemnités", "Indemnités versées aux assurés", "Le cœur du métier d'assureur"],
    fonctionnement: ["Charges", "Charges de fonctionnement", "Salaires, risques et autres charges"], impot: ["Impôt", "Impôt sur les bénéfices", "La part de l'État"], minoritaires: ["Associés", "Autres ayants droit", "Associés minoritaires, activités cédées"],
  };
  const pi = { d: null, i: 0, P: [], phases: [], t: 0, fin: 1 }, VOL = 520, COULE = 24, PAUSE = 420, DEBUT = 900;

  // Le trajet de chaque pièce. Tout part de la dernière pile ; un arrondi cumulé garde le total juste.
  function trajets(ex) {
    const n = ex.etages.length, pile = [], P = [], haut = Array(n + 1).fill(0); for (let i = 0; i < 100; i++) { const p = { e: [], c0: n, i0: i, rouge: false }; pile.push(p); P.push(p); }
    let t = DEBUT, reste = ex.ventes, avant = 100; pi.phases = [];
    ex.etages.forEach((e, k) => { reste -= e.montant; const apres = Math.round(reste / ex.ventes * 100), q = avant - apres; avant = apres; const debut = t, pas = Math.min(COULE, 1100 / Math.max(1, Math.abs(q)));
      for (let j = 0; j < Math.abs(q); j++, t += pas) {
        if (q > 0) { let p = pile.pop(); if (!p) { p = { e: [], c0: k, i0: 120, rouge: true, nait: t }; P.push(p); } p.e.push([t, k, haut[k]++]); }
        else { const p = { e: [[t, n, pile.length]], c0: k, i0: 0, rouge: false, nait: t - 300 }; pile.push(p); P.push(p); }      // un gain ajoute des pièces
      }
      t += VOL; pi.phases.push([debut, t, reste + e.montant, reste]); t += PAUSE; });
    pi.P = P; pi.fin = t; pi.max = Math.max(100, ...haut);
  }
  function image(M, h, dt, e) {
    if (!pi.d) return; const ex = pi.d.exercices[pi.i], n = ex.etages.length + 1; if (pi.neuf) { trajets(ex); pi.neuf = false; pi.vu = null; pi.t = CALME.matches ? pi.fin : 0; } pi.t = Math.min(pi.fin, pi.t + dt);
    const jour = document.documentElement.dataset.theme === "light", [W, H] = M.taille(), cle = [W, H, jour, pi.t.toFixed(0), e.sx.toFixed(4), e.sy.toFixed(4), pi.survol, n].join(); if (cle === pi.vu) return; pi.vu = cle;      // rien n'a bougé : rien à redessiner
    // les piles tombent pile au-dessus des colonnes de chiffres
    const v = { oeil: [e.sx * .5, 2.5 - e.sy * .5, 9.2], cible: [0, 1.62, 0], fov: .43, sol: -.05, centreOmbre: [0, 1.2, 0], rayonOmbre: 4.6 }, u = projeter([1, 0, 0], v, W, H)[0] - projeter([0, 0, 0], v, W, H)[0], s = W / n / u, r = Math.min(.40, s * .37), ep = 3.05 / pi.max, X = (k) => (k - (n - 1) / 2) * s;
    v.rayonOmbre = Math.max(2.6, s * n / 2 + .4);
    if (pi.forme !== r + "," + ep) { pi.forme = r + "," + ep; ["laiton", "rouge", "coupe"].forEach(k => pi[k] && M.liberer(pi[k])); const piece = (m) => new Maille().revol(0, 0, [[0, 0], [r * .95, 0], [r, ep * .16], [r, ep * .80], [r * .95, ep * .96], [r * .84, ep * .96], [r * .81, ep * .86], [0, ep * .86]], 40, m); pi.laiton = M.charger(piece(MAT.laiton), false); pi.rouge = M.charger(piece(MAT.pierre), false); const c = new Maille(); c.revol(0, 0, [[0, -.05], [r * 1.16, -.05], [r * 1.16, -.01], [r * 1.13, 0], [0, 0]], 56, MAT.socle); pi.coupe = M.charger(S3.cercle(c, r * 1.16, -.025, .008, 56), false); }
    const L = []; for (let k = 0; k < n; k++) L.push({ o: pi.coupe, M: m4.depl(X(k), 0, 0), reflet: true });
    pi.P.forEach((p, j) => { if (p.nait != null && pi.t < p.nait) return; let c = p.c0, i = p.i0, x = X(c), y = i * ep, pose = i; for (const [t, c2, i2] of p.e) { if (pi.t < t) break; const f = Math.min(1, (pi.t - t) / VOL), g = doux(f), y2 = i2 * ep; x = x + (X(c2) - x) * g; y = f < 1 ? y + (y2 - y) * g * g + Math.sin(f * Math.PI) * (p.rouge ? 0 : .45) : y2; pose = f < 1 ? 99 : i2; c = c2; }
      const jx = Math.sin(j * 12.9) * r * .022, jz = Math.sin(j * 7.3) * r * .022; L.push({ o: p.rouge ? pi.rouge : pi.laiton, M: m4.depl(x + jx, y, jz), teinte: jour ? [.70, .12, .08] : [.62, .10, .07], reflet: pose < 14 }); });
    M.dessiner(L, v);
    // chiffres : chaque colonne s'allume quand sa dépense passe, le compteur suit les pièces
    let reste = ex.ventes; pi.z.querySelectorAll(".pi-c").forEach((c, k) => { const f = pi.phases[k]; c.classList.toggle("vu", !f || pi.t > f[0]); if (f && pi.t > f[0]) reste = f[2] + (f[3] - f[2]) * Math.min(1, (pi.t - f[0]) / (f[1] - f[0])); }); ecrireReste(reste / ex.ventes * 100, pi.t >= pi.fin - PAUSE);
  }
  function ecrireReste(x, fini) { const t = moins(fr(x, 1)) + " €"; if (pi.txt === t + fini) return; pi.txt = t + fini; const c = pi.z.querySelector(".pi-reste b"); c.textContent = t; c.className = x < 0 ? "baisse" : fini ? "hausse" : ""; pi.z.querySelector(".pi-reste").classList.toggle("fini", fini); }
  function detail(k) {
    const ex = pi.d.exercices[pi.i], e = ex.etages[k], v = (x) => grosMontant(Math.abs(x), pi.d.devise), z = pi.z.querySelector(".pi-detail");
    z.innerHTML = !e ? (ex.net < 0 ? `<b>Perte de l'année.</b> Les ventes ne couvrent pas les dépenses. Les pièces rouges sont l'argent qui manque : ${v(ex.net)}.` : `<b>Bénéfice net.</b> Ce qui revient aux actionnaires : ${v(ex.net)}.`)
      : e.montant < 0 ? `<b>${CHARGES[e.cle][1]}.</b> Cette année, c'est un gain de ${v(e.montant)} : il ajoute des pièces.` : `<b>${CHARGES[e.cle][1]}.</b> ${CHARGES[e.cle][2]}. ${fr(e.montant / ex.ventes * 100, 1)} € sur 100, soit ${v(e.montant)}.`;
    pi.z.querySelectorAll(".pi-c").forEach((c, i) => c.classList.toggle("on", i === k));
  }
  DOSSIERS.argent = function (d, nom, z) {
    Object.assign(pi, { d, i: d.exercices.length - 1, survol: null, txt: null }); dos.redessiner = null;
    z.innerHTML = `<div class="s3 pi"><div class="pi-tete"><div><h3>Où part l'argent de ${nom} ?</h3><p class="pi-sous"></p></div><div class="im-ans" role="group" aria-label="Exercice"></div></div><div class="pi-scene"></div><div class="pi-cols"></div><p class="pi-detail" aria-live="polite"></p></div><div class="im-pied"></div>`;
    pi.z = z.querySelector(".pi"); const cols = pi.z.querySelector(".pi-cols");
    const ecrire = () => { const ex = d.exercices[pi.i], p = (x) => x / ex.ventes, v = (x) => grosMontant(x, d.devise), pre = d.exercices[pi.i - 1], m = p(ex.net), n = ex.etages.length;
      pi.z.querySelector(".pi-sous").innerHTML = `Cent pièces pour 100 € de ventes. Chaque dépense emporte sa pile, ce qui reste est le bénéfice.`;
      pi.z.querySelector(".im-ans").innerHTML = d.exercices.map((x, i) => `<button data-an="${i}" class="${i === pi.i ? "on" : ""}" aria-pressed="${i === pi.i}">${x.exercice.slice(0, 4)}</button>`).join("") + `<button class="im-rejouer">Rejouer</button>`;
      cols.style.gridTemplateColumns = `repeat(${n + 1}, minmax(0, 1fr))`;
      cols.innerHTML = ex.etages.map((e, i) => `<button class="pi-c" data-i="${i}"><span>${CHARGES[e.cle][0]}</span><b class="${e.montant < 0 ? "hausse" : ""}">${e.montant < 0 ? "+" : ""}${fr(Math.abs(p(e.montant)) * 100, 1)} €</b><small>${v(Math.abs(e.montant))}</small></button>`).join("") + `<button class="pi-c pi-reste vu" data-i="${n}"><span>${ex.net < 0 ? "Il manque" : "Il reste"}</span><b></b><small>${moins(v(ex.net))}</small></button>`;
      const gros = [...ex.etages].sort((a, b) => b.montant - a.montant)[0], a = pre && pre.net / pre.ventes, ec = pre ? (m - a) * 100 : 0;
      z.querySelector(".im-pied").innerHTML = `<p>${nom} a vendu pour <b>${v(ex.ventes)}</b>. ${gros ? `Le plus gros poste, « ${CHARGES[gros.cle][1].toLowerCase()} », prend <b>${fr(p(gros.montant) * 100, 0)} €</b> sur 100.` : ""} ${pre ? `Il reste ${moins(fr(m * 100, 1))} € à la fin, contre ${moins(fr(a * 100, 1))} € l'année d'avant${Math.abs(ec) < .5 ? " : c'est stable." : ec > 0 ? " : l'entreprise garde plus de ce qu'elle vend." : " : l'entreprise garde moins de ce qu'elle vend."}` : ""}</p><p class="do-note">Source : ${d.source}, exercice clos le ${deLa(ex.exercice)}. Une pièce vaut 1 € sur 100 € de ventes, arrondi ; les montants écrits sont exacts.</p>`;
      detail(n); pi.neuf = true; if (pi.plat) { cols.querySelectorAll(".pi-c").forEach(c => c.classList.add("vu")); ecrireReste(m * 100, true); } };
    pi.z.onclick = (e) => { const b = e.target.closest("[data-an]"), c = e.target.closest(".pi-c"); if (b) { pi.i = +b.dataset.an; pi.txt = null; ecrire(); } else if (e.target.closest(".im-rejouer")) pi.neuf = true; else if (c) detail(+c.dataset.i); };
    const vise = (e) => { const c = e.target.closest?.(".pi-c"); if (c) detail(+c.dataset.i); }; cols.addEventListener("pointerover", vise); cols.addEventListener("focusin", vise);
    pi.plat = !S3.poser("argent", pi.z.querySelector(".pi-scene"), image); if (pi.plat) pi.z.querySelector(".pi-scene").hidden = true; ecrire();
  };
})();

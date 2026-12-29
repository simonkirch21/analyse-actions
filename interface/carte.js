// =====================================================================
// CARTE D'UNE ACTION : sa Bourse, et les grandes places qui montent et baissent avec elle.
// Petit globe dans la colonne de droite, planisphère complet au centre (menu « Carte des places »).
// =====================================================================
const ca = { d: null, ticker: null, survol: null, pos: [] };

const lienTxt = (p) => fr(p.lien, 2).replace("-", "−");
async function lireCarte() {
  const t = fi.a.ticker; if (ca.ticker === t && ca.d) return ca.d;
  if (!gl.terre) { const m = await fetch("tiers/monde-110m.json").then(r => r.json()); gl.terre = topojson.feature(m, m.objects.land); gl.frontieres = topojson.mesh(m, m.objects.countries, (a, b) => a !== b); }
  const d = await fetch(`/api/postes/carte?ticker=${encodeURIComponent(t)}`).then(r => r.json());
  if (d.erreur) throw new Error(d.erreur);
  if (fi.a.ticker === t) { ca.d = d; ca.ticker = t; } return d;
}
// Les autres places, de la plus liée à la moins liée. La Bourse du titre est mise à part : elle est liée d'office.
const placesLiees = (d) => d.places.filter(p => p.code !== d.siege?.code).sort((a, b) => b.lien - a.lien);

async function carteFiche() {
  const n = fi.demande; ca.d = null; ca.ticker = null; ca.survol = null;
  try { const d = await lireCarte(); if (n !== fi.demande || !$("ca-mini")) return; const l = placesLiees(d);
    $("ca-mini-t").innerHTML = `${d.siege ? `Cotée à <b>${echapper(d.siege.ville)}</b>. ` : ""}Place la plus liée : <b>${echapper(l[0].ville)}</b> (${lienTxt(l[0])}).`; dessinerCartes();
  } catch (e) { if (n === fi.demande && $("ca-mini-t")) { $("ca-mini").hidden = true; $("ca-mini-t").textContent = e.message || "Carte indisponible."; } }
}

async function grandeCarte() {
  const n = fi.demande, z = $("fi-section"); z.innerHTML = `<p class="ps-attente">La vigie relève les données…</p>`;
  try {
    const d = await lireCarte(); if (n !== fi.demande || fi.choix[1] !== "carte") return;
    const l = placesLiees(d), nom = echapper(fi.a.nom), bas = l[l.length - 1], fort = l[0].lien >= .55 ? "nettement" : l[0].lien >= .35 ? "en partie" : "à peine";
    z.innerHTML = `<div class="ps-inclus"><div class="ca-tete"><h3>Avec quelles places ${nom} bouge-t-elle ?</h3>
      <p>${d.siege ? `L'action est cotée à ${echapper(d.siege.ville)}. ` : ""}Hors de sa propre Bourse, elle suit ${fort} ${echapper(l[0].ville)} (lien ${lienTxt(l[0])}). La place la moins liée est ${echapper(bas.ville)} (${lienTxt(bas)}) : c'est là que tu diversifies le plus. Un lien de 1 veut dire que les deux bougent toujours ensemble, 0 qu'il n'y a aucun rapport, et en dessous de 0 qu'ils vont plutôt en sens contraire.</p></div>
      <div class="ca-scene"><canvas id="ca-grande"></canvas><div class="ca-bulle" id="ca-bulle" hidden></div></div>
      <h4 class="ps-t ps-barre">Toutes les places, de la plus liée à la moins liée</h4>
      <div class="ca-liste">${l.map(p => `<button data-c="${echapper(p.code)}" data-n="${echapper(p.indice)}" title="${echapper(p.indice)}, dernière séance le ${p.date}"><span>${echapper(p.ville)} <span class="note-a">${echapper(p.indice)}</span></span><i style="--l:${Math.max(0, p.lien) * 100}%"></i><b>${lienTxt(p)}</b><b class="${sens(p.var)}">${pctTxt(p.var, 2)}</b></button>`).join("")}</div>
      <p class="note-a" style="padding:0 20px 18px">Lien : corrélation des variations hebdomadaires sur deux ans. Dernière colonne : dernière séance de l'indice. La carte montre où l'action est cotée, pas où l'entreprise vend.</p></div>`;
    dessinerCartes();
  } catch (e) { if (n === fi.demande && fi.choix[1] === "carte") z.innerHTML = `<p class="ps-attente">${echapper(e.message || "Carte indisponible.")}</p>`; }
}

function dessinerCartes() { [["ca-mini", false], ["ca-grande", true]].forEach(([id, plan]) => { const c = $(id); if (c && c.clientWidth && ca.d && gl.terre) tracerCarte(c, plan); }); }
function tracerCarte(cv, plan) {
  const W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio || 1, x = cv.getContext("2d"), d = ca.d, s = d.siege, clair = document.documentElement.dataset.theme === "light";
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const C = Object.fromEntries(["fond", "texte", "doux", "eu", "rouge", "accent", "sable", "mer", "haut-fond", "s1"].map(k => [k, couleur("--" + k)])), trait = clair ? "#8A7640" : "#060B0E";
  const R = H * .8, proj = plan ? d3.geoNaturalEarth1().rotate([-12, 0]).fitExtent([[14, 16], [W - 14, H - 12]], { type: "MultiPoint", coordinates: [[-155, 5], [178, 5], [10, 74], [10, -46]] })
    : d3.geoOrthographic().scale(R).translate([W / 2, R + 12]).rotate([-(s ? s.lon : 10), -Math.max(-20, Math.min(26, (s ? s.lat : 45) - 24))]).clipAngle(90);
  const chemin = d3.geoPath(proj, x), g = (o) => { x.beginPath(); chemin(o); }, centre = plan ? null : proj.invert([W / 2, R + 12]), vu = (p) => plan || d3.geoDistance(centre, [p.lon, p.lat]) < Math.PI / 2 - .04;
  if (!plan) { const a = x.createRadialGradient(W / 2, R + 12, R * .9, W / 2, R + 12, R * 1.3); a.addColorStop(0, C["haut-fond"]); a.addColorStop(1, "transparent"); x.globalAlpha = .3; x.fillStyle = a; x.fillRect(0, 0, W, H); }
  x.globalAlpha = 1; g({ type: "Sphere" }); x.fillStyle = C.mer; x.fill(); x.save(); g({ type: "Sphere" }); x.clip(); x.lineJoin = "round";
  (plan ? [[12, .14], [5, .32]] : [[8, .18], [3, .4]]).forEach(([l, a]) => { x.globalAlpha = a; g(gl.terre); x.strokeStyle = C["haut-fond"]; x.lineWidth = l; x.stroke(); });
  x.globalAlpha = .45; g(d3.geoGraticule10()); x.lineWidth = .4; x.stroke();
  x.globalAlpha = clair ? 1 : .82; g(gl.terre); x.fillStyle = C.sable; x.fill(); x.globalAlpha = .4; g(gl.frontieres); x.strokeStyle = trait; x.lineWidth = .6; x.stroke(); x.globalAlpha = 1;
  const o = plan ? x.createRadialGradient(W * .45, H * .35, H * .2, W * .5, H * .5, W * .62) : x.createRadialGradient(W / 2 - R * .4, R * .5, R * .1, W / 2, R + 12, R);
  o.addColorStop(0, "rgba(0,0,0,0)"); o.addColorStop(1, clair ? "rgba(18,48,61,.22)" : "rgba(2,8,12,.7)"); x.fillStyle = o; x.fillRect(0, 0, W, H); x.restore();
  // traits : plus le lien est fort, plus le trait est épais
  const P = d.places.filter(vu).map(p => { const q = proj([p.lon, p.lat]); return { p, x: q[0], y: q[1] }; }), soi = s && proj([s.lon, s.lat]);
  if (s) P.forEach(({ p }) => { if (p.code === s.code || p.lien < .2) return; const vif = ca.survol === p.code; x.globalAlpha = vif ? 1 : ca.survol ? .12 : Math.min(.95, p.lien * 1.25); x.strokeStyle = vif ? C.accent : clair ? "#1F5F8F" : "#CFE6F2"; x.lineWidth = .6 + p.lien * p.lien * 5; g({ type: "LineString", coordinates: [[s.lon, s.lat], [p.lon, p.lat]] }); x.stroke(); });
  P.forEach(q => { const f = x.createRadialGradient(q.x, q.y, 0, q.x, q.y, plan ? 22 : 13); f.addColorStop(0, q.p.var >= 0 ? C.eu : C.rouge); f.addColorStop(1, "transparent"); x.globalAlpha = .38; x.fillStyle = f; x.beginPath(); x.arc(q.x, q.y, plan ? 22 : 13, 0, 7); x.fill(); });
  x.globalAlpha = 1; P.forEach(q => { x.beginPath(); x.arc(q.x, q.y, plan ? 4.6 : 3, 0, 7); x.fillStyle = q.p.var >= 0 ? C.eu : C.rouge; x.fill(); x.strokeStyle = trait; x.lineWidth = 1.2; x.stroke(); });
  if (soi) { x.strokeStyle = C.accent; x.lineWidth = 2; [plan ? 9 : 6.5].forEach(r => { x.beginPath(); x.arc(soi[0], soi[1], r, 0, 7); x.stroke(); }); if (!s.code) { x.beginPath(); x.arc(soi[0], soi[1], 3.4, 0, 7); x.fillStyle = C.accent; x.fill(); } }
  // noms : la Bourse du titre d'abord, puis les places les plus liées, sans chevauchement
  const poses = [], ecrire = (t, px, py, r, gras) => { x.font = `${gras ? 600 : 500} ${plan ? 13 : 11.5}px 'IBM Plex Sans', sans-serif`; const w = x.measureText(t).width;
    for (const [bx, by] of [[px + r, py], [px - r - w, py], [px - w / 2, py - r - 7], [px - w / 2, py + r + 7]]) { if (bx < 4 || bx + w > W - 4 || by < 9 || by > H - 8 || poses.some(o => bx < o[0] + o[2] + 4 && o[0] < bx + w + 4 && Math.abs(by - o[1]) < 15) || P.some(q => (q.x !== px || q.y !== py) && q.x > bx - 5 && q.x < bx + w + 5 && Math.abs(q.y - by) < 9)) continue;
      poses.push([bx, by, w]); x.lineJoin = "round"; x.lineWidth = 3.6; x.strokeStyle = C.fond; x.strokeText(t, bx, by); x.fillStyle = C.texte; x.fillText(t, bx, by); return; } };
  x.textBaseline = "middle"; x.textAlign = "left"; if (soi) ecrire(s.ville, soi[0], soi[1], plan ? 14 : 11, true);
  const reste = P.filter(q => q.p.code !== s?.code).sort((a, b) => b.p.lien - a.p.lien); (plan ? reste : reste.slice(0, 5)).forEach(q => ecrire(q.p.ville, q.x, q.y, plan ? 9 : 7));
  if (plan) ca.pos = P;
}

$("fi-veille").addEventListener("click", (e) => { if (e.target.closest("#ve-carte") && ca.d) montrer("p", "carte"); });
$("fi-section").addEventListener("click", (e) => { const b = e.target.closest(".ca-liste button"), p = e.target.id === "ca-grande" && ca.survol && ca.d.places.find(z => z.code === ca.survol); if (b) ouvrirGraphique(b.dataset.c, b.dataset.n); else if (p) ouvrirGraphique(p.code, p.indice); });
$("fi-section").addEventListener("pointermove", (e) => {
  const cv = $("ca-grande"); if (!cv || !ca.d) return; const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let m = null, dm = 14;
  if (e.target === cv) ca.pos.forEach(q => { const k = Math.hypot(q.x - mx, q.y - my); if (k < dm) { dm = k; m = q; } });
  const c = m ? m.p.code : null, b = $("ca-bulle"); if (c === ca.survol) return; ca.survol = c; cv.style.cursor = m ? "pointer" : "default"; b.hidden = !m; tracerCarte(cv, true); if (!m) return;
  b.innerHTML = `<b>${echapper(m.p.ville)}</b>, ${echapper(m.p.indice)} <b class="${sens(m.p.var)}">${pctTxt(m.p.var, 2)}</b><br><span class="note-a">${m.p.code === ca.d.siege?.code ? "Bourse de l'action, lien" : "Lien avec l'action :"} ${lienTxt(m.p)}</span>`;
  b.style.left = Math.max(4, Math.min(r.width - 220, m.x + 14)) + "px"; b.style.top = (m.y > r.height - 80 ? m.y - 66 : m.y + 14) + "px";
});
$("fi-section").addEventListener("pointerleave", () => { if (ca.survol && $("ca-grande")) { ca.survol = null; $("ca-bulle").hidden = true; dessinerCartes(); } });
new ResizeObserver(dessinerCartes).observe($("fi-section")); new ResizeObserver(dessinerCartes).observe($("fi-veille"));
new MutationObserver(dessinerCartes).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
document.fonts?.ready.then(dessinerCartes);

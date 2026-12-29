// LE GLOBE AU DOIGT : places financières, bateaux, avions, pays du portefeuille. Les routes maritimes viennent de routes.js, partagé avec le Mac.
"use strict";
const gl = { rot: [-15, -28], k: 1, couche: "places", sel: null, vise: null, doigts: new Map(), touche: 0, anim: 0, dernier: 0, sale: true, scene: null, fond: null, terre: null, frontieres: null, pos: [] };
const fx = { d: null, a: null, p: null, places: null, sel: null, points: [] };
const fxSem = (l) => l.sept, GL_CALME = matchMedia("(prefers-reduced-motion: reduce)");
const GC = { fond: "#060B0E", texte: "#E9EDE6", doux: "#9DB2B8", h: "#46B881", b: "#EE6A5F", feu: "#BFE3DD", terre: "#D9C58A", mer: "#0E2A36", haut: "#2C6479", trait: "#8F7F4E", navire: "#86BBF2" };
const COUCHES = { places: ["Places", "places", "places"], detroits: ["Bateaux", "detroits", "d"], avions: ["Avions", "avions", "a"], pays: ["Mes actions", "pays", "p"] };
const MER = [[.10, "calme"], [.15, "belle"], [.20, "peu agitée"], [.28, "agitée"], [.40, "forte"], [.60, "très forte"], [9, "grosse"]], etatMer = (v) => MER.find((m) => v < m[0])[1];
const IMPORTANTES = ["^GSPC", "^FCHI", "^FTSE", "^N225", "^HSI", "^GDAXI", "^BSESN", "^AXJO", "^BVSP", "^STI"], glMin = (m) => m == null ? "" : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h${m % 60 && m < 600 ? " " + String(m % 60).padStart(2, "0") : ""}` : `${Math.round(m / 1440)} jours`;
const glEcart = (l) => l.normale > .5 ? l.sept / l.normale - 1 : null, glCourt = (n) => n.replace(/^(Détroit|Canal|Cap|Passage) (de la |de |du |d')/, ""), glSens = (v) => v == null || Math.abs(v) < .1 ? "" : v > 0 ? "plus" : "moins";

async function globe() {
  const n = ++e.demande;
  vue.innerHTML = `<h1 id="gl-titre">Vigie</h1><p class="doux" id="gl-texte">Lecture des marchés…</p><div class="segment" role="group" aria-label="Couche du globe">${Object.entries(COUCHES).map(([k, c]) => `<button data-c="${k}" aria-pressed="${k === gl.couche}">${c[0]}</button>`).join("")}</div>
    <canvas id="globe" role="img" aria-label="Globe : fais-le tourner au doigt, touche un point pour le lire"></canvas><div class="gl-bas"><button id="gl-entier" hidden>Globe entier</button></div><div id="gl-carte" aria-live="polite"></div><div id="gl-liste"></div>`;
  brancherGlobe(); gl.sale = true; cancelAnimationFrame(gl.anim); gl.anim = requestAnimationFrame(boucleGlobe);
  if (!gl.terre) try { const m = await fetch("outils/monde-110m.json").then((r) => r.json()); gl.terre = topojson.feature(m, m.objects.land); gl.frontieres = topojson.mesh(m, m.objects.countries, (a, b) => a !== b); gl.sale = true; } catch { /* les listes restent lisibles sans la carte */ }
  if (n === e.demande) await chargerCouche();
}
async function chargerCouche() {
  const c = gl.couche, [, url, champ] = COUCHES[c], n = ++e.demande; if (fx[champ]) montrerCouche(); else { $("gl-liste").innerHTML = `<p class="attente">${c === "avions" ? "Lecture des positions…" : "Chargement…"}</p>`; $("gl-carte").innerHTML = ""; }
  const d = await lire("/m/vue/" + url); if (!d || n !== e.demande || !$("gl-liste")) return; if (d.erreur) { if (!fx[champ]) { $("gl-liste").innerHTML = ""; panne(d.erreur, globe); } return; }
  if (c === "avions") fx.recu = Date.now(); fx[champ] = d; if (c === "detroits") rt.l = null;
  if (gl.sel) { const s = gl.sel; gl.sel = c === "places" ? d.places.find((p) => p.code === s.code) : c === "detroits" ? d.lieux.find((l) => l.id === s.id) : c === "pays" ? d.pays.find((p) => p.pays === s.pays) : null; fx.sel = gl.sel || null; }
  montrerCouche();
}
function choisirCouche(c) { gl.couche = c; gl.sel = fx.sel = null; gl.vise = null; document.querySelectorAll("[data-c]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.c === c)); gl.sale = true; $("gl-carte").innerHTML = ""; chargerCouche(); }

function montrerCouche() {
  gl.sale = true; carteGlobe(); const c = gl.couche, z = $("gl-liste"), T = $("gl-titre"), X = $("gl-texte");
  if (c === "places") {
    const P = fx.places.places.filter((p) => p.vol != null), tri = [...P].sort((a, b) => a.vol - b.vol), o = fx.places.places.filter((p) => p.ouvert); if (!P.length) return; const h = P.filter((p) => p.var > 0).length, part = h / P.length, fort = tri[tri.length - 1];
    T.textContent = `Mer ${etatMer(tri[Math.floor(tri.length / 2)].vol)} sur les marchés, ${part >= .7 ? "vent portant" : part >= .55 ? "petite brise portante" : part >= .45 ? "vent variable" : part >= .3 ? "vent contraire" : "vent debout"}`;
    X.textContent = `${h} places sur ${P.length} en hausse à leur dernière séance. Le plus agité : ${fort.ville} (${fr(fort.vol * 100, 0)} % de volatilité). ${o.length ? `${o.length} Bourse${o.length > 1 ? "s" : ""} ouverte${o.length > 1 ? "s" : ""}.` : "Aucune Bourse n'est ouverte."}`;
    const l = [...fx.places.places].sort((a, b) => b.ouvert - a.ouvert || (a.minutes ?? 1e6) - (b.minutes ?? 1e6));
    z.innerHTML = `<ul class="liste">${l.map((p) => `<li><button data-g="${ech(p.code)}"><b>${ech(p.ville)}</b><span class="nb d ${sens(p.var)}">${pct(p.var, 2)}</span><small>${ech(p.indice)}</small><small class="d">${p.ouvert ? "ferme" : "ouvre"} dans ${glMin(p.minutes)}</small></button></li>`).join("")}</ul>`;
  } else if (c === "detroits") {
    const d = fx.d, L = [...d.lieux].sort((a, b) => (a.majeur ?? 99) - (b.majeur ?? 99) || b.normale - a.normale), bas = d.lieux.filter((l) => (glEcart(l) ?? 0) < -.25).length; T.textContent = bas ? `${bas} passage${bas > 1 ? "s" : ""} loin du trafic habituel` : "Le trafic maritime est normal";
    X.textContent = `Semaine au ${jourFR(d.fin)}, comparée à la moyenne 2023-2025.${d.brent.dernier ? ` Brent : ${fr(d.brent.dernier, 0)} $ (${pct(d.brent.un_an, 0)} sur un an).` : ""}`;
    z.innerHTML = `<ul class="liste">${L.map((l) => { const v = glEcart(l); return `<li><button data-g="${l.id}"><b>${ech(l.nom)}</b><span class="nb d ${glSens(v)}">${v == null ? "n.d." : pct(v, 0)}</span><small>${fr(l.sept, l.sept < 10 ? 1 : 0)} navires par jour</small><small class="d">d'habitude ${fr(l.normale, l.normale < 10 ? 1 : 0)}</small></button></li>`; }).join("")}</ul><p class="doux">Les anneaux montrent des passages mesurés. Les points sur les routes sont une estimation tirée de ces mesures : ce ne sont pas des navires suivis un par un.</p>`;
  } else if (c === "avions") {
    const a = fx.a, par = a.compagnies.map((n, i) => [n, a.vols.filter((v) => v[7] === i).length]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]).slice(0, 12); T.textContent = `${fr(a.vols.length, 0)} avions en vol`;
    X.textContent = `Positions relevées à ${new Date(a.heure * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Écarte deux doigts pour zoomer, touche un avion pour le lire.`;
    z.innerHTML = `<h2>Compagnies cotées en vol</h2><ul class="liste">${par.map(([n, k]) => `<li class="fixe"><b>${ech(n)}</b><span class="nb d">${fr(k, 0)}</span></li>`).join("")}</ul><p class="doux">Seuls les avions captés par des antennes bénévoles apparaissent : les océans sont peu couverts.</p>`;
  } else {
    const p = fx.p, L = [...p.pays].sort((a, b) => b.poids - a.poids); T.textContent = p.exemple ? "Un portefeuille d'exemple" : L.length ? `${ech(L[0].pays)} : ${fr(L[0].poids * 100, 0)} % de tes actions` : "Tes actions dans le monde"; X.textContent = p.exemple ? "Ajoute tes actions dans Vigie, sur ton Mac, pour voir les tiennes." : "Le pays est celui du siège de chaque entreprise.";
    z.innerHTML = `<ul class="liste">${L.map((l) => `<li><button data-g="${ech(l.pays)}"><b>${ech(l.pays)}</b><span class="nb d">${fr(l.poids * 100, 0)} %</span><small>${ech(l.lignes.map((x) => x.nom).join(", "))}</small></button></li>`).join("")}${(p.hors || []).map((l) => `<li class="fixe"><b>${ech(l.nom)}</b><span class="nb d">${fr(l.poids * 100, 0)} %</span><small>${ech(l.raison || "pays inconnu")}</small></li>`).join("")}</ul>`;
  }
}
function glChoisir(o, viser) {
  gl.sel = fx.sel = o; gl.touche = Date.now(); gl.sale = true; carteGlobe(); if (!o || !viser) return; const [lon, lat] = o.pos || [o.lon, o.lat];
  gl.vise = [-lon, -Math.max(-50, Math.min(50, lat))]; $("globe").scrollIntoView({ behavior: GL_CALME.matches ? "auto" : "smooth", block: "center" });
}
function carteGlobe() {
  const z = $("gl-carte"), s = gl.sel; if (!z) return; if (!s) { z.innerHTML = ""; return; } let h = "";
  if (gl.couche === "places") { const v = fx.places.liens.filter((l) => l.a === s.code || l.b === s.code).sort((a, b) => b.c - a.c)[0], w = v && fx.places.places.find((p) => p.code === (v.a === s.code ? v.b : v.a)); e.noms[s.code] = { ticker: s.code, nom: s.indice };
    h = `<b>${ech(s.ville)}</b><span class="nb d ${sens(s.var)}">${pct(s.var, 2)}</span><p>${ech(s.indice)} à <span class="nb">${fr(s.dernier, 0)}</span>. ${s.ouvert ? "Ouverte, ferme" : "Fermée, ouvre"} dans ${glMin(s.minutes)}.${s.vol != null ? ` Mer ${etatMer(s.vol)}, ${fr(s.vol * 100, 0)} % de volatilité.` : ""}${w ? ` Bouge surtout avec ${ech(w.ville)}.` : ""}</p><button class="lien" data-t="${ech(s.code)}">Voir la courbe</button>`;
  } else if (gl.couche === "detroits") { const v = glEcart(s); h = `<b>${ech(s.nom)}</b><span class="nb d ${glSens(v)}">${v == null ? "n.d." : pct(v, 0)}</span><p>${s.role ? ech(s.role.replace(/\.?$/, ". ")) : ""}${fr(s.sept, s.sept < 10 ? 1 : 0)} navires par jour cette semaine, ${fr(s.normale, s.normale < 10 ? 1 : 0)} d'habitude.</p>${etincelle(s.serie, 330, 54, GC.navire)}<p>Passages par jour sur un an.</p>`;
  } else if (gl.couche === "avions") h = `<b>${ech(s[5] || "Sans indicatif")}</b><span class="nb d">${fr(s[2], 0)} m</span><p>${ech(s[7] != null && fx.a.compagnies[s[7]] ? fx.a.compagnies[s[7]] + ", " : "")}${fr(s[3] * 3.6, 0)} km/h${s[6] ? `, immatriculé : ${ech(s[6])}` : ""}.</p>`;
  else h = `<b>${ech(s.pays)}</b><span class="nb d">${fr(s.poids * 100, 0)} %</span><p>${s.lignes.map((l) => `${ech(l.nom)} ${fr(l.poids * 100, 0)} %`).join(", ")}</p>`;
  z.innerHTML = `<div class="gl-carte">${h}</div>`;
}

// ---------- Dessin
function dessinerGlobe() {
  const cv = $("globe"), W = cv.clientWidth, H = cv.clientHeight; if (!W || !gl.terre) return; const dpr = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const f = gl.fond ||= document.createElement("canvas"); if (f.width !== cv.width || f.height !== cv.height) { f.width = cv.width; f.height = cv.height; }
  const x = f.getContext("2d"), R = Math.min(W, H) * .43 * gl.k, cx = W / 2, cy = H / 2; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, W, H);
  const proj = d3.geoOrthographic().scale(R).translate([cx, cy]).rotate(gl.rot).clipAngle(90).clipExtent([[-20, -20], [W + 20, H + 20]]), chemin = d3.geoPath(proj, x), g = (o) => { x.beginPath(); chemin(o); }, boule = { type: "Sphere" };
  const aura = x.createRadialGradient(cx, cy, R * .9, cx, cy, R * 1.25); aura.addColorStop(0, GC.haut); aura.addColorStop(1, "transparent"); x.globalAlpha = .32; x.fillStyle = aura; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
  g(boule); x.fillStyle = GC.mer; x.fill(); x.save(); g(boule); x.clip(); x.lineJoin = "round"; [[12, .2], [4, .5]].forEach(([l, a]) => { x.globalAlpha = a; g(gl.terre); x.strokeStyle = GC.haut; x.lineWidth = l; x.stroke(); });
  x.globalAlpha = .5; g(d3.geoGraticule10()); x.strokeStyle = GC.haut; x.lineWidth = .4; x.stroke(); x.globalAlpha = 1; g(gl.terre); x.fillStyle = GC.terre; x.fill(); x.strokeStyle = GC.fond; x.lineWidth = .8; x.stroke(); x.globalAlpha = .35; g(gl.frontieres); x.lineWidth = .6; x.stroke(); x.globalAlpha = 1;
  const d = new Date(), j = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, so = [-15 * (d.getUTCHours() + d.getUTCMinutes() / 60 - 12), -23.44 * Math.cos(2 * Math.PI * (j + 10) / 365.25)]; g(d3.geoCircle().center([so[0] + 180, -so[1]]).radius(90)()); x.fillStyle = "rgba(4,12,17,.36)"; x.fill();
  const v = x.createRadialGradient(cx - R * .38, cy - R * .45, R * .1, cx, cy, R); v.addColorStop(0, "rgba(255,248,220,.15)"); v.addColorStop(.5, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(2,8,12,.72)"); g(boule); x.fillStyle = v; x.fill(); x.restore();
  if (gl.k < 1.1) { x.strokeStyle = GC.trait; x.lineWidth = 1; [R + 5, R + 10].forEach((r) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); }); x.lineWidth = 5; for (let k = 0; k < 36; k += 2) { x.beginPath(); x.arc(cx, cy, R + 7.5, k * Math.PI / 18, (k + 1) * Math.PI / 18); x.stroke(); } }      // cadre gradué
  $("gl-entier").hidden = gl.k < 1.1; gl.scene = [W, H, R, cx, cy, dpr, chemin]; dessinerCouche();
}
function dessinerCouche() {
  const cv = $("globe"), x = cv.getContext("2d"), [W, H, R, cx, cy, dpr] = gl.scene; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, cv.width, cv.height); x.drawImage(gl.fond, 0, 0); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const l0 = -gl.rot[0] * Math.PI / 180, p0 = -gl.rot[1] * Math.PI / 180, s0 = Math.sin(p0), c0 = Math.cos(p0), P = (lon, lat) => { const l = lon * Math.PI / 180 - l0, p = lat * Math.PI / 180, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l); return s0 * sp + c0 * cp * cl < .02 ? null : [cx + R * cp * Math.sin(l), cy - R * (c0 * sp - s0 * cp * cl)]; };
  const sans = "'IBM Plex Sans', sans-serif", mono = "'IBM Plex Mono', monospace", rond = (p, r, c) => { x.beginPath(); x.arc(p[0], p[1], Math.max(.1, r), 0, 7); x.fillStyle = c; x.fill(); }, cercle = (p, r, c, l) => { x.beginPath(); x.arc(p[0], p[1], r, 0, 7); x.strokeStyle = c; x.lineWidth = l; x.stroke(); }, poses = [];
  const nom = (p, r, a, b, vu) => { x.font = "500 13px " + sans; const w1 = x.measureText(a).width; x.font = "12.5px " + mono; const w = w1 + (b ? 6 + x.measureText(b).width : 0); let bx = p[0] + r + 7; if (bx + w > W - 6) bx = p[0] - r - 7 - w; if (bx < 4 || (!vu && poses.some((o) => bx < o[0] + o[2] + 9 && o[0] < bx + w + 9 && Math.abs(p[1] - o[1]) < 21))) return; poses.push([bx, p[1], w]);
    x.fillStyle = "rgba(6,11,14,.8)"; x.fillRect(bx - 4, p[1] - 10, w + 8, 20); x.textBaseline = "middle"; x.fillStyle = GC.texte; if (b) x.fillText(b, bx + w1 + 6, p[1] + .5); x.font = "500 13px " + sans; x.fillText(a, bx, p[1]); };
  gl.pos = []; fx.points = []; const devant = (a, b) => (b.o === gl.sel) - (a.o === gl.sel);
  if (gl.couche === "places" && fx.places) {
    const S = gl.sel, ix = new Map(fx.places.places.map((p) => [p.code, p])); x.setLineDash([5, 3]);
    fx.places.liens.forEach((l) => { const a = ix.get(l.a), b = ix.get(l.b), vu = S && (l.a === S.code || l.b === S.code); if (!a || !b) return; x.globalAlpha = vu ? .95 : S ? .07 : .14 + (l.c - .55) * 1.2; x.strokeStyle = vu ? GC.feu : GC.texte; x.lineWidth = vu ? 1.8 : 1; const f = d3.geoInterpolate([a.lon, a.lat], [b.lon, b.lat]); let trace = false; x.beginPath(); for (let i = 0; i <= 24; i++) { const p = P(...f(i / 24)); if (p) trace ? x.lineTo(...p) : x.moveTo(...p); trace = !!p; } x.stroke(); }); x.setLineDash([]); x.globalAlpha = 1;
    const L = fx.places.places.map((o) => ({ o, p: P(o.lon, o.lat), r: 4 + Math.min(3.4, Math.abs(o.var || 0) * 160) })).filter((q) => q.p);
    L.forEach((q) => { const c = q.o.var >= 0 ? GC.h : GC.b, l = 14 + Math.min(30, (q.o.vol || .15) * 70), f = x.createRadialGradient(...q.p, 0, ...q.p, l); f.addColorStop(0, c); f.addColorStop(1, "transparent"); x.globalAlpha = .4; rond(q.p, l, f); x.globalAlpha = 1; });
    L.forEach((q) => { rond(q.p, q.r, q.o.var >= 0 ? GC.h : GC.b); cercle(q.p, q.r, GC.fond, 1.4); if (q.o.ouvert || q.o === S) cercle(q.p, q.r + 3.5, GC.feu, q.o === S ? 2.4 : 1.6); gl.pos.push(q); });
    const rang = (o) => { const i = IMPORTANTES.indexOf(o.code); return i < 0 ? 99 : i; }; [...L].sort((a, b) => devant(a, b) || rang(a.o) - rang(b.o)).forEach((q) => nom(q.p, q.r, q.o.ville, "", q.o === S));
  } else if (gl.couche === "detroits" && fx.d) {
    rtDessiner(x, W, H, P, GC, 1); const L = fx.d.lieux.map((o) => ({ o, p: P(...o.pos), v: glEcart(o), r: 3 + Math.sqrt(o.normale) * .62 })).filter((q) => q.p).sort((a, b) => b.r - a.r);
    L.forEach((q) => { const s = glSens(q.v), c = s === "plus" ? GC.h : s === "moins" ? GC.b : GC.doux; rond(q.p, q.r, "rgba(6,11,14,.72)"); rond(q.p, Math.max(1.2, Math.min(q.r * Math.sqrt(Math.max(0, 1 + (q.v ?? 0))), q.r * 1.6)), c); cercle(q.p, q.r, q.o === gl.sel ? GC.feu : GC.texte, q.o === gl.sel ? 2.4 : 1.1); gl.pos.push(q); });
    [...L].sort((a, b) => devant(a, b) || (a.o.majeur ?? 99) - (b.o.majeur ?? 99)).forEach((q) => { if (q.o.majeur != null || q.o === gl.sel || gl.k > 1.8) nom(q.p, q.r, glCourt(q.o.nom), q.v == null ? "" : pct(q.v, 0), q.o === gl.sel); });
  } else if (gl.couche === "avions" && fx.a) {
    const age = Math.min(240, Math.max(0, Date.now() / 1000 - fx.a.heure)), t = gl.k > 3 ? 4 : gl.k > 1.6 ? 2.6 : 1.7, tous = new Path2D(); let vu = null;
    fx.a.vols.forEach((o) => { const cap = o[4] * Math.PI / 180, m = o[3] * age / 111320, p = P(o[0] + m * Math.sin(cap) / Math.max(.1, Math.cos(o[1] * Math.PI / 180)), o[1] + m * Math.cos(cap)); if (!p || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H) return; tous.rect(p[0] - t / 2, p[1] - t / 2, t, t); gl.pos.push({ o, p, r: t }); if (o === gl.sel) vu = p; });
    x.fillStyle = GC.feu; x.globalAlpha = .92; x.fill(tous); x.globalAlpha = 1; if (vu) { cercle(vu, 11, GC.texte, 2); nom(vu, 12, gl.sel[5] || "Sans indicatif", "", true); }
  } else if (gl.couche === "pays" && fx.p) {
    const L = fx.p.pays.map((o) => ({ o, p: P(...o.pos), r: 5 + Math.sqrt(o.poids) * 26 })).filter((q) => q.p).sort((a, b) => b.r - a.r); L.forEach((q) => { x.globalAlpha = .85; rond(q.p, q.r, GC.navire); x.globalAlpha = 1; cercle(q.p, q.r, q.o === gl.sel ? GC.feu : GC.fond, q.o === gl.sel ? 2.4 : 1.4); gl.pos.push(q); }); L.sort(devant).forEach((q) => nom(q.p, q.r, q.o.pays, fr(q.o.poids * 100, 0) + " %", q.o === gl.sel));
  }
}
function boucleGlobe(h) {
  if (!$("globe")) { gl.anim = 0; return; } gl.anim = requestAnimationFrame(boucleGlobe); if (document.hidden || h - gl.dernier < 33) return; const dt = Math.min(100, h - gl.dernier), calme = GL_CALME.matches; gl.dernier = h;
  const r = $("globe").getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
  if (gl.vise) { const dl = ((gl.vise[0] - gl.rot[0] + 540) % 360 + 360) % 360 - 180, dp = gl.vise[1] - gl.rot[1], a = calme ? 1 : Math.min(1, dt / 160); gl.rot = [gl.rot[0] + dl * a, gl.rot[1] + dp * a]; if (Math.abs(dl) + Math.abs(dp) < .3) gl.vise = null; gl.sale = true; }
  else if (!calme && !gl.sel && !gl.doigts.size && gl.k < 1.05 && Date.now() - gl.touche > 6000) { gl.rot = [gl.rot[0] + dt * .0035, gl.rot[1]]; gl.sale = true; }
  if (gl.couche === "detroits" && !calme) rt.heure += dt / 1000 * 42 / Math.pow(gl.k, .75);
  if (gl.sale) { gl.sale = false; dessinerGlobe(); } else if (gl.scene && !calme && (gl.couche === "detroits" || (gl.couche === "avions" && h - (gl.avance || 0) > 1000))) { gl.avance = h; dessinerCouche(); }
}
function brancherGlobe() {
  const cv = $("globe"), D = gl.doigts; let bouge = false, multi = false; D.clear(); gl.scene = null;
  const tourner = (dx, dy) => { const pas = 57.3 / (Math.min(cv.clientWidth, cv.clientHeight) * .43 * gl.k); gl.rot = [gl.rot[0] + dx * pas, Math.max(-80, Math.min(80, gl.rot[1] - dy * pas))]; };
  cv.onpointerdown = (ev) => { if (!D.size) bouge = multi = false; D.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY }); if (D.size > 1) multi = true; gl.vise = null; gl.touche = Date.now(); try { cv.setPointerCapture(ev.pointerId); } catch { /* sans capture, le geste s'arrête au bord */ } };
  cv.onpointermove = (ev) => { const p = D.get(ev.pointerId); if (!p) return; const dx = ev.clientX - p.x, dy = ev.clientY - p.y;
    if (D.size === 2) { const q = [...D.entries()].find(([i]) => i !== ev.pointerId)[1], av = Math.hypot(p.x - q.x, p.y - q.y), ap = Math.hypot(ev.clientX - q.x, ev.clientY - q.y); if (av > 10) gl.k = Math.max(1, Math.min(7, gl.k * ap / av)); tourner(dx / 2, dy / 2); }
    else if (D.size === 1) { if (Math.hypot(ev.clientX - p.x0, ev.clientY - p.y0) > 8) bouge = true; if (bouge) tourner(dx, dy); else return; }
    p.x = ev.clientX; p.y = ev.clientY; gl.touche = Date.now(); gl.sale = true; };
  cv.onpointerup = (ev) => { const p = D.get(ev.pointerId); D.delete(ev.pointerId); if (!p || bouge || multi) return; const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top; let m = null, dm = gl.couche === "avions" ? 18 : 26; gl.pos.forEach((q) => { const d = Math.max(0, Math.hypot(q.p[0] - mx, q.p[1] - my) - (gl.couche === "avions" ? 0 : q.r)); if (d < dm) { dm = d; m = q.o; } }); glChoisir(m, false); };
  cv.onpointercancel = (ev) => D.delete(ev.pointerId);
  $("gl-entier").onclick = () => { gl.k = 1; gl.sale = true; };
}
document.addEventListener("click", (ev) => { const b = ev.target.closest("[data-c], [data-g]"); if (!b || !$("globe")) return; if (b.dataset.c) return choisirCouche(b.dataset.c); const g = b.dataset.g, o = gl.couche === "places" ? fx.places.places.find((p) => p.code === g) : gl.couche === "detroits" ? fx.d.lieux.find((l) => l.id === +g) : fx.p.pays.find((p) => p.pays === g); if (o) glChoisir(o, true); });
addEventListener("resize", () => { gl.sale = true; });

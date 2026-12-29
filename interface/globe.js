// =====================================================================
// GLOBE DES PLACES FINANCIÈRES (d3-geo, world-atlas) : un point par place, un lien quand deux indices bougent ensemble.
// La vue « Réseau » montre les mêmes places rangées par ressemblance, comme le graphe de notes d'Obsidian.
// =====================================================================
const gl = { places: [], liens: [], terre: null, frontieres: null, vue: "globe", t: 0, rot: [-15, -28], survol: null, glisse: null, pos: new Map(), dernier: 0, anim: 0, k: 1, vise: null, couche: "places" };
const GL_CALME = matchMedia("(prefers-reduced-motion: reduce)");
const dureeMin = (m) => m == null ? "" : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h${m % 60 && m < 600 ? " " + String(m % 60).padStart(2, "0") : ""}` : `${Math.round(m / 1440)} jours`;

async function chargerGlobe() {
  try {
    const cours = fetch("/api/places").then(r => r.json()), monde = gl.terre ? null : await fetch("tiers/monde-110m.json").then(r => r.json());
    if (monde) { gl.terre = topojson.feature(monde, monde.objects.land); gl.frontieres = topojson.mesh(monde, monde.objects.countries, (a, b) => a !== b); }
    if (monde) dessinerGlobe();      // le globe s'affiche tout de suite, les places s'allument quand les cours arrivent
    const d = await cours;
    if (d.erreur) throw new Error(d.erreur);
    gl.places = d.places; gl.liens = d.liens; gl.seuil = d.seuil; gl.houle = d.houle; rangerReseau(); listePlaces(); bulletin(d); bandeauCours(d.places); aideGlobe(); dessinerGlobe();
  } catch { $("gl-places").innerHTML = "<tr><td>Places indisponibles pour l'instant. Nouvel essai dans une minute.</td></tr>"; clearTimeout(gl.essai); gl.essai = setTimeout(chargerGlobe, 60000); }
}
function aideGlobe() {
  $("gl-aide").textContent = gl.vue === "globe" ? "Les feux allumés sont les Bourses ouvertes. Un trait relie deux places dont les indices bougent ensemble. Clique sur une ville pour voir ses entreprises en relief."
    : "Plus deux places se ressemblent, plus elles sont proches. Un point isolé suit sa propre route : c'est là que la diversification est la plus utile.";
}
function listePlaces() {
  const l = [...gl.places].sort((a, b) => b.ouvert - a.ouvert || (a.minutes ?? 1e6) - (b.minutes ?? 1e6)), n = l.filter(p => p.ouvert).length;
  $("gl-places").innerHTML = l.map((p, i) => (i === 0 && n ? `<tr class="gl-g"><th colspan="4">Ouvertes</th></tr>` : i === n ? `<tr class="gl-g"><th colspan="4">Fermées</th></tr>` : "") +
    `<tr class="indice" data-c="${echapper(p.code)}" data-n="${echapper(p.indice)}" title="Horaires habituels : ${echapper(p.horaires)}, heure locale"><td>${echapper(p.ville)} <span class="note-a">${echapper(p.indice)}</span></td><td class="note-a">${p.heure}</td>
     <td class="note-a">${p.ouvert ? "ferme" : "ouvre"} dans ${dureeMin(p.minutes)}</td><td class="${sens(p.var)}">${pctTxt(p.var, 2)}</td></tr>`).join("");
}

// Position des places dans le réseau : les liens rapprochent, les points se repoussent
function rangerReseau() {
  const P = gl.places, n = P.length, x = P.map((_, i) => Math.cos(i / n * 2 * Math.PI) * .7), y = P.map((_, i) => Math.sin(i / n * 2 * Math.PI) * .7), ix = new Map(P.map((p, i) => [p.code, i]));
  for (let k = 0; k < 500; k++) {
    const pas = .02 * (1 - k / 500), fx = new Array(n).fill(0), fy = new Array(n).fill(0);
    for (let i = 0; i < n; i++) { fx[i] -= x[i] * 1.1; fy[i] -= y[i] * 1.1; for (let j = 0; j < n; j++) if (i !== j) { const dx = x[i] - x[j], dy = y[i] - y[j], r2 = dx * dx + dy * dy + .002; fx[i] += dx / r2 * .055; fy[i] += dy / r2 * .055; } }
    gl.liens.forEach(l => { const a = ix.get(l.a), b = ix.get(l.b), f = (l.c - .4) * 1.5; fx[a] += (x[b] - x[a]) * f; fy[a] += (y[b] - y[a]) * f; fx[b] += (x[a] - x[b]) * f; fy[b] += (y[a] - y[b]) * f; });
    for (let i = 0; i < n; i++) { x[i] += Math.max(-1, Math.min(1, fx[i])) * pas * 3; y[i] += Math.max(-1, Math.min(1, fy[i])) * pas * 3; }
  }
  const borne = (v) => [Math.min(...v), Math.max(...v)], [x0, x1] = borne(x), [y0, y1] = borne(y);
  P.forEach((p, i) => { p.rx = (x[i] - x0) / (x1 - x0) * 2 - 1; p.ry = (y[i] - y0) / (y1 - y0) * 2 - 1; });
}

function soleil() {      // point de la Terre où le soleil est au zénith
  const d = new Date(), j = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  return [-15 * (d.getUTCHours() + d.getUTCMinutes() / 60 - 12), -23.44 * Math.cos(2 * Math.PI * (j + 10) / 365.25)];
}

const MERS = [["Océan Atlantique", -38, 27], ["Atlantique Sud", -18, -24], ["Océan Pacifique", -150, 6], ["Pacifique Ouest", 160, 14], ["Océan Indien", 78, -18], ["Océan Austral", 60, -56]];
const BANDES = 66;      // hauteur des bandeaux posés au bas du tableau
function dessinerGlobe() {
  const cv = $("globe"), W = cv.clientWidth, H = cv.clientHeight; if (!W || !gl.terre) return;
  const dpr = devicePixelRatio || 1; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext("2d"), t = gl.t, R0 = Math.min(W * .36, (H - BANDES) * .62), vol = gl.vol, zo = vol ? vol.zoom : 0, kz = Math.pow(gl.k, (1 - zo) * (1 - gl.t)), pres = Math.min(1, (kz - 1) / 1.6), R = R0 * kz * (vol ? Math.exp(VOL * zo) : 1), cy1 = R0 + 46 + ((H - BANDES) / 2 - R0 - 46) * pres, but = vol && cadreVille(W, H), cx = W * .69 + (vol ? (but.ox - W * .69) * vol.tourne : 0), cy = cy1 + (vol ? (but.oy - cy1) * vol.tourne : 0), net = vol ? 1 - vBorne((vol.t - .22) / .16) : 1, C = { fond: couleur("--fond"), carte: couleur("--carte"), bord: couleur("--bord"), doux: couleur("--doux"), texte: couleur("--texte"), h: couleur("--eu"), b: couleur("--rouge"), feu: couleur("--accent"), terre: couleur("--sable"), trait: couleur("--terre"), mer: couleur("--mer"), haut: couleur("--haut-fond"), navire: document.documentElement.dataset.theme === "light" ? couleur("--s1") : "#86BBF2" };
  const clair = document.documentElement.dataset.theme === "light", police = "'IBM Plex Sans', sans-serif";
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const proj = d3.geoOrthographic().scale(R).translate([cx, cy]).rotate([gl.rot[0], gl.rot[1]]).clipAngle(90).clipExtent([[-30, -30], [W + 30, H + 30]]), chemin = d3.geoPath(proj, x), g = (o) => { x.beginPath(); chemin(o); };
  const centre = proj.invert([cx, cy]), visible = (lon, lat) => d3.geoDistance(centre, [lon, lat]) < Math.PI / 2 - .02;
  if (window.dessinerCiel && !clair && t < 1) { x.globalAlpha = 1; dessinerCiel(x, W, H, gl.rot[0] / 360); }
  if (t < 1) {
    const op = 1 - t; x.globalAlpha = op;
    const aura = x.createRadialGradient(cx, cy, R * .92, cx, cy, R * 1.42); aura.addColorStop(0, C.haut); aura.addColorStop(1, "transparent"); x.globalAlpha = op * (clair ? .35 : .3); x.fillStyle = aura; x.fillRect(0, 0, W, H); x.globalAlpha = op;
    g({ type: "Sphere" }); x.fillStyle = C.mer; x.fill();
    x.save(); g({ type: "Sphere" }); x.clip(); x.lineJoin = "round";      // lignes de sonde : l'eau s'éclaircit vers la côte
    (zo > .25 || kz > 2 ? [[9, .3], [4, .5]] : [[16, .16], [9, .24], [4, .5]]).forEach(([l, a]) => { x.globalAlpha = op * a; g(gl.terre); x.strokeStyle = C.haut; x.lineWidth = l; x.stroke(); });
    x.globalAlpha = op * .5; if (zo < .6) g(d3.geoGraticule10()); else x.beginPath(); x.strokeStyle = C.haut; x.lineWidth = .4; x.stroke();
    x.globalAlpha = op; g(gl.terre); x.fillStyle = C.terre; x.fill(); x.strokeStyle = clair ? "#8A7640" : "#060B0E"; x.lineWidth = .8; x.stroke();
    x.globalAlpha = op * .35; g(gl.frontieres); x.strokeStyle = clair ? "#8A7640" : "#060B0E"; x.lineWidth = .6; x.stroke(); x.globalAlpha = op;
    const s = soleil(); g(d3.geoCircle().center([s[0] + 180, -s[1]]).radius(90)()); x.fillStyle = clair ? "rgba(18,48,61,.16)" : "rgba(4,12,17,.36)"; x.fill();
    const relief = x.createRadialGradient(cx - R * .38, cy - R * .45, R * .1, cx, cy, R); relief.addColorStop(0, `rgba(255,248,220,${clair ? .3 : .15})`); relief.addColorStop(.5, "rgba(0,0,0,0)"); relief.addColorStop(1, clair ? "rgba(18,48,61,.34)" : "rgba(2,8,12,.72)"); g({ type: "Sphere" }); x.fillStyle = relief; x.fill();      // volume : lumière en haut à gauche
    x.font = "italic 13.5px " + police; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = clair ? "#3F7F95" : "#6FAEC4";
    MERS.forEach(([n, lon, lat]) => { const d = d3.geoDistance(centre, [lon, lat]); if (d < 1.05) { const p = proj([lon, lat]); x.globalAlpha = op * Math.min(.9, (1.05 - d) * 3); x.fillText(n, p[0], p[1]); } });
    x.restore(); x.textAlign = "left";
    // cadre gradué et rose des vents
    if (zo < .5 && kz < 4) { x.globalAlpha = op; x.strokeStyle = C.trait; x.lineWidth = 1; [R + 5, R + 10].forEach(r => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); });
    x.lineWidth = 5; for (let k = 0; k < 36; k += 2) { x.beginPath(); x.arc(cx, cy, R + 7.5, k * Math.PI / 18, (k + 1) * Math.PI / 18); x.stroke(); }
    x.lineWidth = 1; x.fillStyle = C.doux; x.font = "11px " + police; x.textAlign = "center";
    for (let a = 0; a < 360; a += 10) { const r = (a - 90) * Math.PI / 180, c = Math.cos(r), z = Math.sin(r), long = a % 30 === 0; x.beginPath(); x.moveTo(cx + c * (R + 12), cy + z * (R + 12)); x.lineTo(cx + c * (R + (long ? 18 : 15)), cy + z * (R + (long ? 18 : 15))); x.stroke();
      if (long) { x.fillStyle = a % 90 ? C.doux : C.trait; x.fillText({ 0: "N", 90: "E", 180: "S", 270: "O" }[a] ?? String(a).padStart(3, "0"), cx + c * (R + 28), cy + z * (R + 28)); } } }
    x.textAlign = "left";
  }
  gl.pos.clear(); if (gl.couche !== "places") {      // le fond est gardé : entre deux mouvements du globe, seuls les navires et les avions sont redessinés
    const f = gl.fond ||= document.createElement("canvas"); if (f.width !== cv.width || f.height !== cv.height) { f.width = cv.width; f.height = cv.height; } const y = f.getContext("2d"); y.clearRect(0, 0, f.width, f.height); y.drawImage(cv, 0, 0);
    gl.scene = [W, H, proj, C, clair, 1 - t, dpr]; dessinerFlux(x, W, H, proj, C, clair, 1 - t); return; }
  gl.places.forEach(p => {
    const a = proj([p.lon, p.lat]), rx = cx + p.rx * W * .24, ry = (H - BANDES) / 2 + 14 + p.ry * ((H - BANDES) / 2 - 46);
    gl.pos.set(p.code, { x: a[0] + (rx - a[0]) * t, y: a[1] + (ry - a[1]) * t, o: (visible(p.lon, p.lat) ? 1 : t) * net, p });
  });
  const lies = gl.survol && new Set(gl.liens.flatMap(l => l.a === gl.survol ? [l.b] : l.b === gl.survol ? [l.a] : []));
  if (net > 0) gl.liens.forEach(l => {
    const actif = gl.survol && (l.a === gl.survol || l.b === gl.survol), a = gl.pos.get(l.a), b = gl.pos.get(l.b);
    x.globalAlpha = (actif ? .95 : gl.survol ? .08 : .16 + (l.c - .55) * 1.3) * net; x.strokeStyle = actif ? C.feu : t > .5 ? C.doux : C.texte; x.lineWidth = actif ? 1.8 : 1; x.setLineDash(t > .5 ? [] : [5, 3]); x.beginPath();
    if (t === 0) chemin({ type: "LineString", coordinates: [[a.p.lon, a.p.lat], [b.p.lon, b.p.lat]] }); else { x.globalAlpha *= t; x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); }
    x.stroke();
  });
  x.setLineDash([]);
  const angle = GL_CALME.matches ? -.7 : performance.now() / 1400;
  gl.pos.forEach(q => { if (!q.p.ouvert || q.o < .05) return;      // place ouverte : le feu tourne
    const f = x.createRadialGradient(q.x, q.y, 0, q.x, q.y, 74); f.addColorStop(0, "rgba(255,236,170,.75)"); f.addColorStop(1, "rgba(255,236,170,0)"); x.fillStyle = f; x.globalAlpha = q.o * (clair ? .9 : .8);
    [0, Math.PI].forEach(k => { x.beginPath(); x.moveTo(q.x, q.y); x.arc(q.x, q.y, 74, angle + k - .2, angle + k + .2); x.fill(); }); });
  gl.pos.forEach(q => { if (q.o < .05) return;      // lueur de chaque place, plus large quand la mer est forte
    const l = 14 + Math.min(34, (q.p.vol || .15) * 80), f = x.createRadialGradient(q.x, q.y, 0, q.x, q.y, l), c = q.p.var >= 0 ? C.h : C.b; f.addColorStop(0, c); f.addColorStop(1, "transparent"); x.globalAlpha = q.o * (clair ? .3 : .42); x.fillStyle = f; x.beginPath(); x.arc(q.x, q.y, l, 0, 7); x.fill(); });
  // la place la plus agitée est signalée en grand
  const gros = gl.places.reduce((m, p) => (p.vol || 0) > (m ? m.vol : 0) ? p : m, null), qg = gros && gl.pos.get(gros.code), signale = qg && t < .1 && qg.o > .9 && !gl.survol && qg.x < W - 40;
  if (signale) { const dx = qg.x > W - 250 ? -1 : 1, x1 = qg.x + 34 * dx, y1 = Math.max(40, qg.y - 44), texte = `Mer ${etatMer(gros.vol)[1]}, ${fr(gros.vol * 100, 0)} %`;
    x.globalAlpha = 1; x.strokeStyle = C.feu; x.lineWidth = 1.2; x.beginPath(); x.moveTo(qg.x + 6 * dx, qg.y - 8); x.lineTo(x1, y1); x.lineTo(x1 + 16 * dx, y1); x.stroke();
    x.textAlign = dx > 0 ? "left" : "right"; x.textBaseline = "middle"; x.lineJoin = "round"; x.strokeStyle = C.fond; x.lineWidth = 5; [["24px 'Vigie Titre', ", gros.ville, C.texte, -2], ["500 14px ", texte, C.feu, 22]].forEach(([taille, mot, c, dy]) => { x.font = taille + police; x.strokeText(mot, x1 + 22 * dx, y1 + dy); x.fillStyle = c; x.fillText(mot, x1 + 22 * dx, y1 + dy); }); x.textAlign = "left"; }
  x.globalAlpha = 1; x.font = "500 13px " + police; x.textBaseline = "middle";
  const poses = [], ordre = [...gl.pos.values()].filter(q => q.o > .05).sort((a, b) => (b.p.code === gl.survol) - (a.p.code === gl.survol) || IMPORTANTES.indexOf(b.p.code) - IMPORTANTES.indexOf(a.p.code));
  const flou = (p) => gl.survol && p.code !== gl.survol && !lies.has(p.code), rayon = (p) => 3.6 + Math.min(3.4, Math.abs(p.var) * 160);
  ordre.forEach(q => { const p = q.p, r = rayon(p);
    x.globalAlpha = q.o * (flou(p) ? .3 : 1); x.beginPath(); x.arc(q.x, q.y, r, 0, 7); x.fillStyle = p.var >= 0 ? C.h : C.b; x.fill(); x.strokeStyle = clair ? "#fff" : "#060B0E"; x.lineWidth = 1.4; x.stroke();
    if (p.ouvert) { x.beginPath(); x.arc(q.x, q.y, r + 3.5, 0, 7); x.strokeStyle = C.feu; x.lineWidth = 1.8; x.stroke(); } });
  ordre.forEach(q => {      // les noms après tous les points, pour rester lisibles
    if (signale && q === qg) return;
    const p = q.p, r = rayon(p), w = x.measureText(p.ville).width, bt = { x: q.x + r + 6, y: q.y - 7, w };
    x.globalAlpha = q.o * (flou(p) ? .3 : 1); if (bt.x + w > W) bt.x = q.x - r - 6 - w;
    if (flou(p) || poses.some(o => bt.x < o.x + o.w + 4 && o.x < bt.x + w + 4 && bt.y < o.y + 14 && o.y < bt.y + 14)) return;
    poses.push(bt); x.lineWidth = 3.6; x.strokeStyle = C.fond; x.lineJoin = "round"; x.strokeText(p.ville, bt.x, q.y); x.fillStyle = C.texte; x.fillText(p.ville, bt.x, q.y); });
  x.globalAlpha = 1;
}
function dessinerCouche() { const cv = $("globe"), x = cv.getContext("2d"), [W, H, proj, C, clair, op, dpr] = gl.scene; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, cv.width, cv.height); x.drawImage(gl.fond, 0, 0); x.setTransform(dpr, 0, 0, dpr, 0, 0); dessinerFlux(x, W, H, proj, C, clair, op); }
const IMPORTANTES = ["^STI", "^BVSP", "^AXJO", "^BSESN", "^GDAXI", "^HSI", "^N225", "^FTSE", "^FCHI", "^GSPC"];

function boucleGlobe(h) {
  gl.anim = requestAnimationFrame(boucleGlobe);
  if (document.hidden || !gl.visible || !window.glAvance || !$("globe").offsetParent || gl.ville || h - gl.dernier < 33) return;
  const dt = Math.min(100, h - gl.dernier); gl.dernier = h;
  const but = gl.vue === "reseau" ? 1 : 0, bouge = Math.abs(gl.t - but) > .002;
  if (bouge) gl.t = GL_CALME.matches ? but : gl.t + (but - gl.t) * Math.min(1, dt / 140); else gl.t = but;
  if (gl.couche === "detroits" && !GL_CALME.matches) rt.heure += dt / 1000 * 42 / Math.pow(gl.k, .75);
  const vole = glAvance(dt), tourne = !but && !gl.glisse && !gl.survol && !gl.vise && gl.k < 1.05 && !(gl.couche !== "places" && (fx.survol || fx.sel || fx.vol || fx.sem != null)) && !GL_CALME.matches && Date.now() - (gl.touche || 0) > 4000; if (tourne) gl.rot[0] += dt * .0035;
  if (bouge || tourne || vole || gl.sale || (gl.couche === "places" && !GL_CALME.matches && gl.places.some(p => p.ouvert)) || $("globe").width !== Math.round($("globe").clientWidth * (devicePixelRatio || 1))) { gl.sale = false; dessinerGlobe(); }
  else if (gl.scene && !GL_CALME.matches && (gl.couche === "detroits" || gl.couche === "avions" && h - (gl.avance || 0) > 400)) { gl.avance = h; dessinerCouche(); }
}
(function brancherGlobe() {
  const cv = $("globe"), bulle = $("gl-bulle");
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (gl.glisse) { gl.glisse.bouge ||= Math.hypot(e.clientX - gl.glisse.x, e.clientY - gl.glisse.y) > 4; if (gl.vue === "globe") { gl.vise = null; const pas = .35 / gl.k; gl.rot = [gl.glisse.rot[0] + (e.clientX - gl.glisse.x) * pas, Math.max(-75, Math.min(75, gl.glisse.rot[1] - (e.clientY - gl.glisse.y) * pas))]; gl.touche = Date.now(); gl.sale = true; } return; }
    if (gl.couche !== "places") return fxSurvol(mx, my, r.width);
    let m = null, dm = 14; gl.pos.forEach((q, c) => { const d = Math.hypot(q.x - mx, q.y - my); if (q.o > .5 && d < dm) { dm = d; m = c; } });
    if (m !== gl.survol) { gl.survol = m; gl.sale = true; if (m) chargerVille(m); }
    cv.style.cursor = m ? "pointer" : gl.vue === "globe" ? "grab" : "default"; bulle.hidden = !m; if (!m) return;
    const q = gl.pos.get(m), p = q.p, l = gl.liens.filter(l => l.a === m || l.b === m).sort((a, b) => b.c - a.c)[0], voisin = l && gl.places.find(z => z.code === (l.a === m ? l.b : l.a));
    bulle.innerHTML = `<b>${echapper(p.ville)}</b>, ${echapper(p.pays)}<br>${echapper(p.indice)} ${fr(p.dernier, 0)} <b class="${sens(p.var)}">${pctTxt(p.var, 2)}</b> <span class="note-a">le ${p.date}</span><br><span class="note-a">${p.ouvert ? "Ouverte, ferme" : "Fermée, ouvre"} dans ${dureeMin(p.minutes)}${voisin ? `<br>Bouge surtout avec ${echapper(voisin.ville)} (corrélation ${fr(l.c, 2)})` : "<br>Peu liée aux autres places"}</span>`;
    bulle.style.left = Math.min(r.width - 230, Math.max(0, q.x + 14)) + "px"; bulle.style.top = (q.y > r.height - 110 ? q.y - 96 : q.y + 14) + "px";
  });
  cv.addEventListener("pointerdown", (e) => { gl.glisse = { x: e.clientX, y: e.clientY, rot: [...gl.rot] }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointerup", () => { if (gl.couche !== "places") { const clic = gl.glisse && !gl.glisse.bouge; gl.glisse = null; if (clic) fxClic(); return; } const c = gl.glisse && !gl.glisse.bouge && gl.survol; gl.glisse = null; if (c) { const p = gl.places.find(z => z.code === c); bulle.hidden = true; plonger(p.code); } });
  cv.addEventListener("pointercancel", () => gl.glisse = null);
  cv.addEventListener("pointerleave", () => { if (!gl.glisse) { gl.survol = fx.survol = null; bulle.hidden = true; gl.sale = true; } });
  $("gl-vues").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.v === "ville") { if (!gl.ville || !vi.vers) plonger(vi.code || "^FCHI"); return; } const flux = b.dataset.v in FX_URL; gl.vue = flux ? "globe" : b.dataset.v; choisirCouche(flux ? b.dataset.v : "places"); remonter(); ongletsGlobe(); });
  const ligne = (e) => e.target.closest("tr[data-c]");
  $("gl-places").addEventListener("click", (e) => { const l = ligne(e); if (l) ouvrirGraphique(l.dataset.c, l.dataset.n); });
  $("gl-places").addEventListener("mouseover", (e) => { const l = ligne(e), p = l && gl.places.find(z => z.code === l.dataset.c); if (!p) return; gl.survol = p.code; if (gl.vue === "globe") gl.rot = [-p.lon, -Math.max(-40, Math.min(40, p.lat))]; gl.sale = true; });
  $("gl-places").addEventListener("mouseleave", () => { gl.survol = null; gl.touche = Date.now(); gl.sale = true; });
  new ResizeObserver(() => gl.sale = true).observe(cv);
  new MutationObserver(() => gl.sale = true).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
new IntersectionObserver((l) => gl.visible = l[l.length - 1].isIntersecting).observe($("globe"));      // rien à dessiner tant qu'il est plus bas dans la page
chargerGlobe(); requestAnimationFrame(boucleGlobe); setInterval(() => { if ($("globe").offsetParent) chargerGlobe(); }, 300000);

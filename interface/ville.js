// =====================================================================
// VILLE DES ENTREPRISES : on plonge du globe vers une place, et chaque entreprise devient une tour.
// Hauteur : valeur en Bourse (échelle proportionnelle). Couleur : dernière séance. Quartier : secteur.
// =====================================================================
const vi = { code: null, d: null, boites: [], quartiers: [], yaw: .6, pitch: .46, zoom: 1, monte: 0, vol: null, vers: false, survol: null, secteur: null, glisse: null, touche: 0, dernier: 0, demande: 0, sale: true, R: 10 };
const vRgb = (h) => { const m = h.replace("#", ""); return [0, 2, 4].map(i => parseInt(m.slice(i, i + 2), 16)); };
const vMix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), vCss = (c, k = 1) => `rgb(${c.map(x => Math.max(0, Math.min(255, Math.round(x * k)))).join(",")})`;
const vDoux = (t) => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const vMontant = (x, dev) => (x >= 1e14 ? fr(x / 1e12, 0) + " 000 Md " : x >= 1e9 ? fr(x / 1e9, x >= 1e10 ? 0 : 1) + " Md " : fr(x / 1e6, 0) + " M ") + ({ USD: "$", EUR: "€", GBP: "£", JPY: "¥" }[dev] || dev);

// Architecture de chaque secteur : tours de verre, immeubles à gradins, façades nervurées, façades à fenêtres
const STYLES = { "Technologie": "verre", "Communication": "verre", "Finance": "gradins", "Consommation cyclique": "gradins", "Industrie": "nervures", "Énergie": "nervures", "Matériaux": "nervures" };
const vHasard = (a, b = 0, c = 0) => { const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };
const AVENUE = 1.15;

// Un quartier par secteur, les plus grosses tours au milieu de leur quartier, les gros quartiers au milieu de la ville
function rangerVille(d) {
  const blocs = d.secteurs.map(s => { const l = d.tours.filter(t => t.s === s.nom), c = Math.ceil(Math.sqrt(l.length * 1.15)), r = Math.ceil(l.length / c); return { s, l, c, r, w: c + .5, h: r + .5 }; });
  const large = Math.sqrt(blocs.reduce((a, b) => a + (b.w + AVENUE) * (b.h + AVENUE), 0)) * 1.12, rangs = []; let rg = null;
  [...blocs].sort((a, b) => b.r - a.r || b.s.capi - a.s.capi).forEach(b => { if (!rg || rg.w + b.w > large) rangs.push(rg = { w: 0, h: 0, l: [] }); rg.l.push(b); rg.w += b.w + AVENUE; rg.h = Math.max(rg.h, b.h); });
  const ordre = []; rangs.forEach((r, i) => i % 2 ? ordre.push(r) : ordre.unshift(r));
  const milieu = (l) => { const o = []; l.forEach((x, i) => i % 2 ? o.push(x) : o.unshift(x)); return o; }, haut = ordre.reduce((a, r) => a + r.h + AVENUE, -AVENUE);
  const max = d.tours[0].c; vi.boites = []; vi.quartiers = []; vi.arbres = []; vi.rues = []; const demi = Math.max(...ordre.map(r => r.w - AVENUE)) / 2 + AVENUE * .5; let z = -haut / 2;
  ordre.forEach((r, ir) => { let x = -(r.w - AVENUE) / 2; const vide = demi - AVENUE / 2 + x;
    if (vide > AVENUE + .5) [-1, 1].forEach(c => { const a = c * (demi - AVENUE / 2), b = c * (-x + AVENUE), q = { s: { nom: "", nombre: 0 }, parc: true, x0: Math.min(a, b), x1: Math.max(a, b), z0: z, z1: z + r.h }; vi.quartiers.push(q); vi.rues.push([c * (-x + AVENUE / 2), z - AVENUE / 2, c * (-x + AVENUE / 2), z + r.h + AVENUE / 2]);
      const nb = Math.round((q.x1 - q.x0) * r.h * 1.5); for (let i = 0; i < nb; i++) vi.arbres.push({ x: q.x0 + .2 + vHasard(i, ir, c) * (q.x1 - q.x0 - .4), z: q.z0 + .2 + vHasard(ir, i, c + 5) * (r.h - .4), h: .28 + vHasard(i, c, ir) * .22, arbre: true }); });
    milieu(r.l).forEach(b => {
    const z0 = z + (r.h - b.h) / 2; vi.quartiers.push({ s: b.s, x0: x, x1: x + b.w, z0, z1: z0 + b.h });
    const cases = []; for (let i = 0; i < b.c * b.r; i++) { const cx = i % b.c, cz = Math.floor(i / b.c); cases.push({ x: x + .75 + cx, z: z0 + .75 + cz, e: Math.hypot(cx - (b.c - 1) / 2, cz - (b.r - 1) / 2) }); }
    cases.sort((p, q) => p.e - q.e); b.l.forEach((t, i) => vi.boites.push({ t, x: cases[i].x, z: cases[i].z, part: t.c / max, n: vi.boites.length, style: STYLES[t.s] || "fenetres" }));
    cases.slice(b.l.length).forEach((c, i) => { for (let k = 0; k < 4; k++) vi.arbres.push({ x: c.x + (k % 2 - .5) * .46 + (vHasard(i, k, x) - .5) * .16, z: c.z + (k > 1 ? .23 : -.23) + (vHasard(k, i, z) - .5) * .16, h: .3 + vHasard(k, x, i) * .16, arbre: true }); });      // les cases vides deviennent des parcs
    x += b.w + AVENUE; if (x < (r.w - AVENUE) / 2) vi.rues.push([x - AVENUE / 2, z - AVENUE / 2, x - AVENUE / 2, z + r.h + AVENUE / 2]); }); z += r.h + AVENUE; vi.rues.push([-demi, z - AVENUE / 2, demi, z - AVENUE / 2]); });
  const h0 = haut / 2 + AVENUE / 2; vi.rues.push([-demi, -h0, demi, -h0], [-demi, -h0, -demi, h0], [demi, -h0, demi, h0]); vi.sol = [demi + AVENUE / 2, h0 + AVENUE / 2];
  vi.R = Math.max(...vi.quartiers.filter(q => !q.parc).flatMap(q => [Math.hypot(q.x0, q.z0), Math.hypot(q.x1, q.z1), Math.hypot(q.x0, q.z1), Math.hypot(q.x1, q.z0)]));
  vi.boites.forEach(b => { b.h = Math.max(.2, b.part * vi.R * .8); b.retard = Math.hypot(b.x, b.z) / vi.R * .45; });
  rangerAlentours();
}

// Autour de la ville : fleuve, routes, banlieue, champs et bois. Décor tiré au sort, mais toujours le même pour une ville donnée
const vRive = (x) => vi.sol[1] + 2.6 + Math.sin(x * .22 + vi.graine) * 1.1 + Math.sin(x * .09 + vi.graine * 2) * 1.6;
function rangerAlentours() {
  const g = vi.graine = [...vi.code].reduce((a, c) => a + c.charCodeAt(0), 0) % 97, [sx, sz] = vi.sol, loin = vi.R * 9, h = (a, b = 0) => vHasard(a, b, g); vi.maisons = []; vi.champs = []; vi.bois = []; vi.monts = [];
  vi.routes = [[-sx, 0, -loin, h(1) * 6 - 3], [sx, 0, loin, h(2) * 6 - 3], [-sx * .3, sz, -sx * .3 + h(3) * 8 - 4, loin], [sx * .35, -sz, sx * .35 + h(4) * 8 - 4, -loin]];
  const routes = vi.routes.map(([a, b, c, d]) => ({ a, b, dx: c - a, dz: d - b, l2: (c - a) ** 2 + (d - b) ** 2 })), route = (x, z) => Math.min(...routes.map(q => { const t = Math.max(0, Math.min(1, ((x - q.a) * q.dx + (z - q.b) * q.dz) / q.l2)); return Math.hypot(x - q.a - q.dx * t, z - q.b - q.dz * t); }));
  const permis = (x, z, m) => (Math.abs(x) > sx + m || Math.abs(z) > sz + m) && Math.abs(z - vRive(x)) > 1.1 + m && route(x, z) > .4 + m;
  for (let i = 0; i < 900 && vi.maisons.length < 230; i++) { const a = h(i, 1) * 6.283, d = 1 + Math.pow(h(i, 2), 1.7) * .9, x = Math.cos(a) * sx * 1.12 * d * 1.15, z = Math.sin(a) * sz * 1.12 * d * 1.15; if (permis(x, z, .3) && !vi.maisons.some(m => Math.hypot(m.x - x, m.z - z) < .55)) vi.maisons.push({ x, z, w: .13 + h(i, 3) * .1, p: .13 + h(i, 4) * .1, h: .12 + h(i, 5) * .2, n: i, maison: true }); }
  for (let i = 0; i < 60; i++) { const a = h(i, 6) * 6.283, d = vi.R * (1.35 + h(i, 7) * 1.4), x = Math.cos(a) * d, z = Math.sin(a) * d, w = 1 + h(i, 8) * 1.6, q = .8 + h(i, 9) * 1.2; if (permis(x, z, 1.7)) vi.champs.push({ x, z, w, p: q, t: h(i, 10) }); }
  for (let i = 0; i < 46; i++) { const a = h(i, 11) * 6.283, d = vi.R * (1.2 + h(i, 12) * 1.4), x = Math.cos(a) * d, z = Math.sin(a) * d; for (let k = 0; k < 7; k++) { const x1 = x + (h(i, 20 + k) - .5) * 2.2, z1 = z + (h(i, 30 + k) - .5) * 2.2; if (permis(x1, z1, .25) && !vi.maisons.some(m => Math.hypot(m.x - x1, m.z - z1) < .4)) vi.bois.push({ x: x1, z: z1, h: .3 + h(i, 40 + k) * .25, arbre: true }); } }
  for (let i = 0; i < 60 && vi.monts.length < 9; i++) { const a = h(i, 61) * 6.283, d = vi.R * (1.5 + h(i, 62) * 1.5), x = Math.cos(a) * d, z = Math.sin(a) * d, r = vi.R * (.16 + h(i, 63) * .2); if (permis(x, z, r) && !vi.monts.some(m => Math.hypot(m.x - x, m.z - z) < m.r + r)) vi.monts.push({ x, z, r, n: i }); }
}
// Étoiles, la nuit seulement ; `dec` les fait glisser quand la vue tourne
function dessinerCiel(x, W, H, dec) {
  x.save(); x.fillStyle = "#CFE4EC";
  for (let i = 0; i < 240; i++) { const e = vHasard(i, 5), k = e > .95 ? 1.7 : e > .75 ? 1.2 : .7; x.globalAlpha = .12 + vHasard(i, 6) * .4; x.fillRect((((vHasard(i, 7) + dec * .16) % 1) + 1) % 1 * W, vHasard(i, 8) * H, k, k); }
  x.restore();
}

// ---------- Le vol : une seule caméra, du globe à la ville. t = 0 : globe entier ; t = 1 : dans la ville.
// Les deux dessins grossissent exactement au même rythme et autour du même point, d'où l'absence de coupure.
const VOL = Math.log(70), vBorne = (t) => t < 0 ? 0 : t > 1 ? 1 : t;
const vEtapes = (t) => ({ t, tourne: vDoux(t / .42), zoom: vDoux((t - .1) / .9), bascule: vDoux((t - .58) / .42) });
function cadreVille(W, H) { const Hu = H - ($("vi-bas").offsetHeight || 0), limbe = Hu * .235; return { Hu, limbe, ox: W * .5, oy: limbe + (Hu - limbe) * .5 }; }

function dessinerVille() {
  const cv = $("ville"), W = cv.clientWidth, H = cv.clientHeight; if (!W) return; const dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext("2d"), clair = document.documentElement.dataset.theme === "light", C = { fond: couleur("--fond"), mer: couleur("--mer"), haut: couleur("--haut-fond"), bord: couleur("--bord"), texte: couleur("--texte"), doux: couleur("--doux"), accent: couleur("--accent"), carte: couleur("--carte"), trait: couleur("--terre"), sable: couleur("--sable"), case: couleur("--case") };
  const vert = vRgb(couleur("--eu")), rouge = vRgb(couleur("--rouge")), neutre = clair ? [160, 178, 184] : [104, 128, 137], police = "'IBM Plex Sans', sans-serif", mono = "'IBM Plex Mono', monospace";
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, W, H); if (!vi.d) return;
  const { Hu, limbe: l0, ox, oy } = cadreVille(W, H), vol = vEtapes(vi.vol ? vi.vol.t : 1), ba = vol.bascule, limbe = l0 - (1 - ba) * Hu * 1.6, Rt = W * .95 * (1 + (1 - ba) * 2), cy0 = limbe + Rt;
  // le sol est la même terre que sur le globe, vue de près : d'abord sa teinte exacte, puis le fond de l'app
  const nuit = vRgb(clair ? "#FFFFFF" : "#060B0E"), encre = C.haut, plaine = vRgb(C.fond), sable0 = vMix(vRgb(C.sable), nuit, clair ? .05 : .38), clairiere = vMix(plaine, vRgb(C.haut), clair ? .3 : .3);
  x.fillStyle = C.fond; x.fillRect(0, 0, W, H); if (!clair) dessinerCiel(x, W, Hu * .5, -vi.yaw / 1.2);
  const halo = x.createRadialGradient(W / 2, cy0, Rt * .97, W / 2, cy0, Rt * 1.1); halo.addColorStop(0, C.haut); halo.addColorStop(1, `rgba(${vRgb(C.haut).join(",")},0)`); x.globalAlpha = clair ? .4 : .55; x.fillStyle = halo; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
  x.beginPath(); x.arc(W / 2, cy0, Rt, 0, 7); const sol = x.createLinearGradient(0, l0 * ba, 0, Hu); sol.addColorStop(0, vCss(vMix(sable0, clairiere, ba))); sol.addColorStop(.6, vCss(vMix(sable0, plaine, ba))); sol.addColorStop(1, vCss(vMix(sable0, plaine, ba))); x.fillStyle = sol; x.fill();
  // caméra
  const lacet = vi.yaw - (1 - ba) * .55, pitch = 1.52 + (vi.pitch - 1.52) * ba, cyaw = Math.cos(lacet), syaw = Math.sin(lacet), cp = Math.cos(pitch), sp = Math.sin(pitch), D = vi.R * 4.6, fPlein = Math.min((Hu - oy - 16) * (4.6 - 1.02) / .5, W * .44 * 4.6), f = fPlein * vi.zoom * Math.exp(-VOL * (1 - vol.zoom));      // toute la ville tient dans le cadre, quel que soit l'angle
  const P = (px, py, pz) => { const a = px * cyaw - pz * syaw, b = px * syaw + pz * cyaw, prof = D + b * cp - py * sp; return [ox + a / prof * f, oy - (py * cp + b * sp) / prof * f, prof]; };
  const poly = (l) => { x.beginPath(); l.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); };
  if (ba > .05) {      // l'horizon porte le cadre gradué du globe : il tourne avec la vue
    x.globalAlpha = ba * .8; x.strokeStyle = C.haut; const sur = (deg) => Math.asin(Math.max(-1, Math.min(1, (ox - W / 2 + Math.tan((deg * Math.PI / 180) - lacet) * f / cp) / Rt))) - Math.PI / 2, ici = lacet * 180 / Math.PI, large = Math.atan(W * .6 * cp / f) * 180 / Math.PI, g0 = Math.floor(ici - large), g1 = Math.ceil(ici + large);
    x.lineWidth = 1; [Rt + 5].forEach(q => { x.beginPath(); x.arc(W / 2, cy0, q, sur(g0), sur(g1)); x.stroke(); }); x.font = "11px " + mono; x.textAlign = "center"; x.textBaseline = "middle";
    for (let k = g0; k < g1; k++) { const w = sur(k), c = Math.cos(w), z = Math.sin(w), long = k % 5 === 0; x.lineWidth = 1; x.beginPath(); x.moveTo(W / 2 + c * (Rt + 5), cy0 + z * (Rt + 5)); x.lineTo(W / 2 + c * (Rt + (long ? 13 : 9)), cy0 + z * (Rt + (long ? 13 : 9))); x.stroke();
      if (long) { const n = ((k % 360) + 360) % 360; x.fillStyle = C.doux; x.fillText({ 0: "N", 90: "E", 180: "S", 270: "O" }[n] ?? String(n).padStart(3, "0"), W / 2 + c * (Rt + 23), cy0 + z * (Rt + 23)); } }
    x.textAlign = "left"; x.globalAlpha = 1; }
  // la campagne, coupée net à l'horizon
  x.save(); x.beginPath(); x.arc(W / 2, cy0, Rt - 1, 0, 7); x.clip(); const temps = GL_CALME.matches ? 0 : performance.now() / 1000, pres = D * .42;
  const rueC = clair ? "#C6D3D5" : vCss(vMix(vRgb(C.fond), vRgb(C.carte), .5)), feu = (px, pz) => { const p = P(px, .04, pz); if (p[2] < pres) return; const t = Math.max(.7, .042 / p[2] * f); x.fillStyle = clair ? C.doux : C.accent; x.beginPath(); x.arc(p[0], p[1], t, 0, 7); x.fill(); };
  const ruban = (pts, l) => { const A = [], B = []; pts.forEach(([a, b], i) => { const [c, d] = pts[Math.min(i + 1, pts.length - 1)], [c0, d0] = pts[Math.max(0, i - 1)], n = Math.hypot(c - c0, d - d0) || 1, p = P(a - (d - d0) / n * l, 0, b + (c - c0) / n * l), q = P(a + (d - d0) / n * l, 0, b - (c - c0) / n * l); if (p[2] > pres && q[2] > pres) { A.push(p); B.unshift(q); } }); if (A.length > 1) { poly([...A, ...B]); return true; } };
  if (vi.sol && vi.maisons) {
    x.lineJoin = "round"; x.strokeStyle = encre; x.lineWidth = .8;
    vi.monts.forEach(m => { for (let k = 0; k < 5; k++) { const l = []; for (let q = 0; q < 40; q++) { const a = q / 40 * 6.2832, e = m.r * (1 - k * .19) * (1 + .16 * Math.sin(a * 2 + m.n) + .09 * Math.sin(a * 3 + m.n * 2 + k * .25)); l.push(P(m.x + Math.cos(a) * e, 0, m.z + Math.sin(a) * e)); } if (l.some(p => p[2] < pres)) return; x.globalAlpha = clair ? .55 : .6; poly(l); x.stroke(); } });      // courbes de niveau
    vi.champs.forEach(c => { const l = [P(c.x - c.w, 0, c.z - c.p), P(c.x + c.w, 0, c.z - c.p), P(c.x + c.w, 0, c.z + c.p), P(c.x - c.w, 0, c.z + c.p)]; if (l.some(p => p[2] < pres)) return; x.globalAlpha = clair ? .4 : .42; poly(l); x.stroke(); const nb = Math.round(c.w * 5); for (let k = 1; k < nb; k++) { const u = -c.w + k / nb * 2 * c.w, a = P(c.x + u, 0, c.z - c.p), b = P(c.x + u, 0, c.z + c.p); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); } });
    const loin = vi.R * 9, cours = []; for (let u = -loin; u <= loin; u += loin / 130) cours.push([u, vRive(u)]);
    [[1.75, .16], [1.45, .24], [1.18, .5]].forEach(([l, a]) => { if (ruban(cours, l)) { x.globalAlpha = a; x.fillStyle = C.haut; x.fill(); } }); x.globalAlpha = 1; if (ruban(cours, .95)) { x.fillStyle = C.mer; x.fill(); x.strokeStyle = C.haut; x.lineWidth = .8; x.stroke(); }      // l'eau s'éclaircit vers la rive, comme sur le globe
    for (let i = 0; i < 14; i++) { const se = i % 2 ? 1 : -1, u = ((vHasard(i, 60) * 2 * loin + se * temps * .16) % (2 * loin) + 2 * loin) % (2 * loin) - loin, pente = (vRive(u + .3) - vRive(u - .3)) / .6, z = vRive(u) + se * .38, q = (a, b) => P(u + a * se, .02, z + b + a * se * pente), av = q(.34, 0); if (av[2] < pres) continue;
      x.globalAlpha = .5; x.strokeStyle = C.doux; x.lineWidth = .8; const s0 = q(-.2, 0), s1 = q(-1.5, 0); x.beginPath(); x.moveTo(s0[0], s0[1]); x.lineTo(s1[0], s1[1]); x.stroke(); x.globalAlpha = 1; poly([av, q(-.22, .12), q(-.12, 0), q(-.22, -.12)]); x.fillStyle = C.texte; x.fill(); }
    vi.routes.forEach(([a, b, c, d], n) => { const pts = []; for (let k = 0; k <= 60; k++) pts.push([a + (c - a) * k / 60, b + (d - b) * k / 60]); if (ruban(pts, .2)) { x.fillStyle = rueC; x.fill(); x.strokeStyle = encre; x.globalAlpha = .45; x.lineWidth = .7; x.stroke(); x.globalAlpha = 1; }
      const l = Math.hypot(c - a, d - b), ux = (c - a) / l, uz = (d - b) / l; for (let k = 0; k < 20; k++) { const se = k % 2 ? 1 : -1, u = ((vHasard(n, k, 9) * l + se * temps * .5) % l + l) % l; feu(a + ux * u - uz * .09 * se, b + uz * u + ux * .09 * se); } });
  }
  x.globalAlpha = 1; x.restore();
  const eteint = (s) => vi.secteur && vi.secteur !== s;
  const dalle = (x0, z0, x1, z1) => poly([P(x0, 0, z0), P(x1, 0, z0), P(x1, 0, z1), P(x0, 0, z1)]), trait = (x0, z0, x1, z1) => { const a = P(x0, 0, z0), b = P(x1, 0, z1); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); };
  if (vi.sol) { dalle(-vi.sol[0], -vi.sol[1], vi.sol[0], vi.sol[1]); x.fillStyle = rueC; x.fill(); x.strokeStyle = encre; x.globalAlpha = .6; x.lineWidth = 1; x.stroke(); x.globalAlpha = 1; }
  vi.quartiers.forEach(q => { const vu = vi.secteur === q.s.nom; x.globalAlpha = eteint(q.s.nom) ? .45 : 1; dalle(q.x0, q.z0, q.x1, q.z1); x.fillStyle = q.parc ? vCss(vMix(plaine, vRgb(C.haut), clair ? .22 : .28)) : clair ? "#EEF3F3" : C.case; x.fill(); if (q.parc) return; x.strokeStyle = vu ? C.accent : clair ? "#fff" : C.haut; x.lineWidth = vu ? 1.6 : .8; x.stroke();
    x.strokeStyle = rueC; const e = Math.max(.6, .2 / D * f); x.lineWidth = e; for (let k = q.x0 + 1.25; k < q.x1 - .3; k++) trait(k, q.z0 + .04, k, q.z1 - .04); for (let k = q.z0 + 1.25; k < q.z1 - .3; k++) trait(q.x0 + .04, k, q.x1 - .04, k); });      // ruelles entre les immeubles
  x.globalAlpha = 1;
  (vi.rues || []).forEach(([x0, z0, x1, z1], n) => { const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    x.globalAlpha = .4; x.strokeStyle = clair ? "#fff" : C.doux; x.lineWidth = Math.max(.5, .035 / D * f); for (let k = .2; k < l - .2; k += .6) trait(x0 + ux * k, z0 + uz * k, x0 + ux * (k + .3), z0 + uz * (k + .3));
    x.globalAlpha = 1; const nb = Math.round(l / 4); for (let k = 0; k < nb; k++) for (const se of [1, -1]) { const u = ((vHasard(n, k, se) * l + se * temps * (.4 + vHasard(k, n) * .3)) % l + l) % l; feu(x0 + ux * u - uz * .2 * se, z0 + uz * u + ux * .2 * se); } });      // la circulation
  // immeubles et arbres, du plus lointain au plus proche
  const faces = [[-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0], [1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0]], fondRgb = vRgb(C.fond), vitre = clair ? "rgba(20,44,54,.17)" : "rgba(3,9,12,.42)";
  const bati = clair ? [198, 213, 218] : [58, 84, 95], sommet = clair ? [226, 235, 238] : [86, 116, 128];
  const etage = (b, L, y0, y1, teinte, k, cime = false) => {
    const c = vMix(bati, teinte, .1);      // un volume : deux façades visibles, leurs fenêtres, puis le toit
    const cam = P(b.x, 0, b.z);
    faces.forEach(([p0, p1, q0, q1, nx, nz], nf) => { const na = nx * syaw + nz * cyaw, lat = nx * cyaw - nz * syaw; if (na + lat * (cam[0] - ox) / f >= 0) return;
      const A = P(b.x + p0 * L, y0, b.z + p1 * L), B = P(b.x + q0 * L, y0, b.z + q1 * L), E = P(b.x + q0 * L, y1, b.z + q1 * L), F = P(b.x + p0 * L, y1, b.z + p1 * L), ton = (lat < 0 ? (clair ? .96 : .9) : clair ? .8 : .55) * k;
      const g = x.createLinearGradient(0, Math.min(E[1], F[1]), 0, Math.max(A[1], B[1])); g.addColorStop(0, vCss(c, ton)); g.addColorStop(1, vCss(vMix(c, fondRgb, clair ? .12 : .45), ton)); poly([A, B, E, F]); x.fillStyle = g; x.fill(); b.poly.push([A, B, E, F]);
      const larg = Math.abs(B[0] - A[0]), hautPx = Math.abs(A[1] - F[1]); if (larg < 5 || hautPx < 5) return;
      const pt = (u, v) => { const x0 = A[0] + (B[0] - A[0]) * u, y0b = A[1] + (B[1] - A[1]) * u, x1 = F[0] + (E[0] - F[0]) * u, y1b = F[1] + (E[1] - F[1]) * u; return [x0 + (x1 - x0) * v, y0b + (y1b - y0b) * v]; };
      const n = Math.max(1, Math.round(Math.min((y1 - y0) / .17, hautPx / 3.6))), cols = b.style === "verre" ? 1 : b.style === "nervures" ? 5 : larg < 12 ? 2 : 3, vitres = new Path2D(), jeu = (b.style === "verre" ? .05 : b.style === "nervures" ? .24 : .2) / cols * (cols === 1 ? 1 : 1);
      for (let e = 0; e < n; e++) for (let q = 0; q < cols; q++) {
        const morceaux = 1; for (let m = 0; m < morceaux; m++) { const u0 = cols === 1 ? .06 : (q + .5) / cols - .5 / cols + jeu, u1 = cols === 1 ? .94 : (q + .5) / cols + .5 / cols - jeu, v0 = (e + (b.style === "nervures" ? .1 : .26)) / n, v1 = (e + (b.style === "nervures" ? .92 : .8)) / n, ch = vitres, l = [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)];
          ch.moveTo(l[0][0], l[0][1]); ch.lineTo(l[1][0], l[1][1]); ch.lineTo(l[2][0], l[2][1]); ch.lineTo(l[3][0], l[3][1]); ch.closePath(); } }
      x.fillStyle = vitre; x.fill(vitres);
      if (cime) { const e = Math.min(.5, .16 / (y1 - y0)), q0b = pt(0, 1), q1b = pt(1, 1), q2 = pt(1, 1 - e), q3 = pt(0, 1 - e); poly([q0b, q1b, q2, q3]); x.fillStyle = vCss(teinte, lat < 0 ? .92 : .66); x.fill(); } });
    const T = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => P(b.x + a * L, y1, b.z + d * L)); poly(T); x.fillStyle = vCss(cime ? teinte : sommet, k); x.fill(); x.strokeStyle = clair ? "rgba(20,44,54,.25)" : "rgba(191,227,221,.28)"; x.lineWidth = .7; x.stroke(); b.poly.push(T); return T; };
  const objets = [...vi.boites, ...(vi.arbres || []), ...(vi.maisons || []), ...(vi.bois || [])]; objets.forEach(b => { b.prof = b.x * syaw + b.z * cyaw; });
  objets.sort((a, b) => b.prof - a.prof).forEach(b => {
    if (b.maison) { const o = P(b.x, 0, b.z); if (o[2] < pres || o[1] > Hu + 20 || Math.hypot(o[0] - W / 2, o[1] - cy0) > Rt - 8) return; x.globalAlpha = vi.secteur ? .4 : 1; const c = clair ? vRgb(C.carte) : vMix(vRgb(C.case), vRgb(C.haut), .3), hh = b.h * .6 * Math.min(1, vi.monte), cn = (i, j, y) => P(b.x + i * b.w, y, b.z + j * b.p);
      faces.forEach(([p0, p1, q0, q1, nx, nz]) => { const na = nx * syaw + nz * cyaw, lat = nx * cyaw - nz * syaw; if (na + lat * (o[0] - ox) / f >= 0) return; poly([cn(p0, p1, 0), cn(q0, q1, 0), cn(q0, q1, hh), cn(p0, p1, hh)]); x.fillStyle = vCss(c, clair ? (lat < 0 ? .93 : .86) : lat < 0 ? .72 : .5); x.fill(); });
      poly([cn(-1, -1, hh), cn(1, -1, hh), cn(1, 1, hh), cn(-1, 1, hh)]); x.fillStyle = vCss(c); x.fill(); return; }
    if (b.arbre) { const p = P(b.x, .1, b.z); if (p[2] < pres || Math.hypot(p[0] - W / 2, p[1] - cy0) > Rt - 6) return; x.globalAlpha = vi.secteur ? .4 : 1; x.fillStyle = C.haut; x.beginPath(); x.arc(p[0], p[1], Math.max(.6, .055 / p[2] * f), 0, 7); x.fill(); return; }
    const m = vDoux((vi.monte - b.retard) / .55), h = b.h * m, v = b.t.v, force = Math.min(1, Math.abs(v) / .025), c = vMix(neutre, v >= 0 ? vert : rouge, Math.abs(v) < .0005 ? 0 : .32 + .68 * force), vu = vi.survol === b, k = vu ? 1.3 : 1, L = .35;
    x.globalAlpha = eteint(b.t.s) ? .14 : 1; b.poly = []; if (h < .01) { b.tete = P(b.x, 0, b.z); return; }
    let T; if (b.h > 1.6 && b.style === "gradins") { etage(b, L, 0, h * .5, c, k); etage(b, L * .8, h * .5, h * .8, c, k); T = etage(b, L * .58, h * .8, h, c, k, true); }
    else if (b.h > 1.6 && b.style !== "verre") { etage(b, L, 0, h * .12, c, k); T = etage(b, L * .86, h * .12, h, c, k, true); }
    else T = etage(b, L, 0, h, c, k, true);
    if (vu) { poly(T); x.strokeStyle = clair ? "#0F2A33" : "#fff"; x.lineWidth = 1.4; x.stroke(); }
    b.tete = P(b.x, h, b.z); });
  x.globalAlpha = 1;
  // pendant le vol, la ville est un disque posé sur le globe, qui grandit avec lui
  if (vol.t < 1) { const u = f / D * vi.R, r1 = u * (2.3 + ba * 5), g = x.createRadialGradient(ox, oy, r1 * .55, ox, oy, r1); g.addColorStop(0, "#000"); g.addColorStop(1, "rgba(0,0,0,0)"); x.globalCompositeOperation = "destination-in"; x.globalAlpha = vDoux((vol.t - .3) / .14); x.fillStyle = g; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "source-over"; x.globalAlpha = 1; }
  // étiquettes, écrites comme les noms de ville du globe
  const poses = [], libre = (r) => !poses.some(o => r.x < o.x + o.w + 6 && o.x < r.x + r.w + 6 && r.y < o.y + o.h + 3 && o.y < r.y + r.h + 3), a = vDoux((vi.monte - .85) / .3); if (a <= 0) return;
  x.textBaseline = "middle"; x.lineJoin = "round"; const court = (s, l) => s.length > l ? s.slice(0, l - 1).trim() + "…" : s, ecrire = (t, px, py, c) => { x.lineWidth = 4; x.strokeStyle = C.fond; x.strokeText(t, px, py); x.fillStyle = c; x.fillText(t, px, py); };
  const haut = $("vi-tete").offsetHeight + 4;
  [...(vi.survol ? [vi.survol] : []), ...vi.boites.filter(b => b !== vi.survol).sort((p, q) => q.part - p.part).slice(0, W < 1000 ? 5 : 8)].forEach(b => {
    if (eteint(b.t.s)) return; const plat = Math.abs(b.t.v) < .0005, nom = court(b.t.n, b === vi.survol ? 40 : 22), va = plat ? "0,0 %" : pctTxt(b.t.v, 1); x.font = "500 13px " + police; const w1 = x.measureText(nom).width; x.font = "12.5px " + mono; const w = w1 + 8 + x.measureText(va).width, r = { x: Math.max(8, Math.min(W - w - 8, b.tete[0] - w / 2)), y: b.tete[1] - 30, w, h: 16 };
    const cote = r.y < haut; if (cote) { r.y = b.tete[1] - 2; r.x = b.tete[0] + 24; }      // trop près du bandeau : le nom se met à côté du toit
    if (r.y < haut || r.x + w > W || (b !== vi.survol && !libre(r))) return; poses.push(r); x.globalAlpha = a; x.strokeStyle = C.accent; x.lineWidth = 1.2; if (!cote) { x.beginPath(); x.moveTo(b.tete[0], r.y + 17); x.lineTo(b.tete[0], b.tete[1] - 2); x.stroke(); }
    ecrire(va, r.x + w1 + 8, r.y + 8, plat ? C.doux : vCss(b.t.v >= 0 ? vert : rouge)); x.font = "500 13px " + police; ecrire(nom, r.x, r.y + 8, C.texte); });
  x.textAlign = "center"; x.font = "500 11px " + mono; vi.quartiers.forEach(q => { if (q.s.nombre < 3 && vi.secteur !== q.s.nom) return; const c = [[q.x0, q.z0, q.x1, q.z0], [q.x1, q.z0, q.x1, q.z1], [q.x1, q.z1, q.x0, q.z1], [q.x0, q.z1, q.x0, q.z0]].map(([a1, b1, a2, b2]) => P((a1 + a2) / 2, 0, (b1 + b2) / 2)).sort((p, s) => s[1] - p[1])[0], nom = q.s.nom.toUpperCase();
    const w = x.measureText(nom).width, r = { x: c[0] - w / 2, y: c[1] + 3, w, h: 14 }; if (r.y + 14 > Hu || eteint(q.s.nom) || !libre(r)) return; poses.push(r); x.globalAlpha = a; ecrire(nom, c[0], r.y + 7, vi.secteur === q.s.nom ? C.accent : C.doux); });
  x.textAlign = "left"; x.globalAlpha = 1;
}

const vVar = (v) => Math.abs(v) < .00005 ? "<b>0,00 %</b>" : `<b class="${sens(v)}">${pctTxt(v, 2)}</b>`;
function panneauxVille() {
  const d = vi.d, p = gl.places.find(z => z.code === vi.code) || {}, T = d.tours, h = T.filter(t => t.v > .0005).length, b = T.filter(t => t.v < -.0005).length, date = new Date(d.heure * 1000);
  enteteVille(p); $("vi-sous").textContent = "";
  // histogramme des variations
  const bornes = 15, cases = new Array(bornes).fill(0); T.forEach(t => cases[Math.max(0, Math.min(bornes - 1, Math.round(t.v * 200) + 7))]++); const mx = Math.max(...cases);
  const etage = (g) => `<div class="vi-histo" role="img" aria-label="Répartition des variations : ${h} en hausse, ${b} en baisse">${g.map((n, i) => `<i class="${i > 7 ? "h" : i < 7 ? "b" : ""}" style="height:${n ? Math.max(4, n / mx * 100) : 0}%" title="${n} entreprise${n > 1 ? "s" : ""} ${i === 0 ? "sous −3,25 %" : i === 14 ? "au-dessus de +3,25 %" : `autour de ${pctTxt((i - 7) / 200, 1)}`}"></i>`).join("")}</div><div class="vi-axe"><span>−3,5 %</span><span>0</span><span>+3,5 %</span></div>`;
  const S = d.secteurs.slice(0, 5), g = T.slice(0, 5);
  $("vi-panneaux").innerHTML = `<section><h3 class="ps-t">Dernière séance</h3><p><b>${h} sur ${T.length}</b> en hausse, ${b} en baisse</p>${etage(cases)}</section>
    <section><h3 class="ps-t">Les plus gros secteurs</h3>${S.map(s => `<button data-s="${echapper(s.nom)}" title="Montrer ce quartier"><span>${echapper(s.nom)}</span><i><em style="width:${s.part / S[0].part * 100}%"></em></i><span>${fr(s.part * 100, 0)} %</span>${vVar(s.var)}</button>`).join("")}</section>
    <section><h3 class="ps-t">Les cinq géantes pèsent ${fr(d.cinq * 100, 0)} % de la ville</h3>${g.map(t => `<button data-t="${echapper(t.t)}" title="Analyser ${echapper(t.n)}"><span>${echapper(t.n)}</span><i><em style="width:${t.c / g[0].c * 100}%"></em></i><span>${vMontant(t.c, d.devise)}</span>${vVar(t.v)}</button>`).join("")}</section>`;
  $("vi-note").innerHTML = `<span><b>Tour</b> entreprise</span><span><b>Hauteur</b> valeur en Bourse</span><span><b>Toit</b> hausse ou baisse du jour</span><span><b>Quartier</b> secteur</span><span class="d" title="Les très petites entreprises sont un peu rehaussées pour rester visibles. Le paysage est un décor.">${T.length} plus grandes entreprises, ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} ${date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, Yahoo Finance</span>`;
}
function enteteVille(p) { $("vi-nom").textContent = p.ville; $("vi-code").textContent = p.indice || ""; $("vi-cours").textContent = fr(p.dernier, 0); $("vi-var").innerHTML = `<b class="${sens(p.var)}">${pctTxt(p.var, 2)}</b>`; }

const charges = new Map();      // les entreprises d'une place, demandées dès le survol pour que le vol n'attende pas
function chargerVille(code) {
  const v = charges.get(code); if (v && Date.now() - v.le < 6e5) return v.d;
  const d = fetch("/api/ville?code=" + encodeURIComponent(code)).then(r => r.json()).catch(() => ({ erreur: "Entreprises indisponibles (connexion internet ?)." })); charges.set(code, { le: Date.now(), d }); d.then(z => { if (z.erreur) charges.delete(code); }); return d;
}
const rotVers = (p, de) => [de[0] + ((-p.lon - de[0] + 540) % 360 + 360) % 360 - 180, -p.lat];
async function plonger(code) {
  const p = gl.places.find(z => z.code === code); if (!p) return; const n = ++vi.demande, meme = vi.code === code && vi.d;
  $("gl-bulle").hidden = $("vi-bulle").hidden = true; $("vi-choix").innerHTML = [...gl.places].sort((a, b) => a.ville.localeCompare(b.ville, "fr")).map(z => `<option value="${echapper(z.code)}"${z.code === code ? " selected" : ""}>${echapper(z.ville)}</option>`).join("");
  vi.survol = vi.secteur = null; vi.vers = true; if (gl.couche !== "places") { const k = gl.k; choisirCouche("places"); gl.k = k; } gl.vise = null; gl.vue = "globe"; gl.t = 0; $("accueil").scrollTop = 0; $("bulletin").classList.add("en-ville"); const attente = chargerVille(code);
  if (!gl.ville) { gl.ville = true; vi.code = code; if (!meme) vi.d = null; vi.vol = { t: 0, sens: 1, v: 0, a: [...gl.rot], b: rotVers(p, gl.rot) }; enteteVille(p); }
  else if (vi.code === code) { if (vi.vol) { vi.vol.sens = 1; vi.vol.v = 0; vi.vol.suite = null; } }
  else { vi.vol ||= { t: 1, a: [...gl.rot], b: [...gl.rot] }; Object.assign(vi.vol, { sens: -1, v: 0, suite: p }); }      // d'une ville à l'autre : on reprend de l'altitude, puis on redescend
  ongletsGlobe(); const d = await attente; if (n !== vi.demande) return;
  if (d.erreur) { remonter(); $("gl-aide").textContent = d.erreur; return; }
  if (vi.vol && vi.vol.suite) vi.vol.recu = d; else if (vi.d !== d) installer(d);
}
function installer(d) { vi.d = d; rangerVille(d); vi.yaw = .6; vi.pitch = .46; vi.zoom = 1; vi.monte = 0; panneauxVille(); vi.sale = true; }
function remonter() {
  if (!gl.ville || !vi.vers) return; vi.demande++; vi.vers = false; $("vi-bulle").hidden = true; vi.survol = vi.secteur = null;
  vi.vol ||= { t: 1, a: [gl.rot[0], Math.max(-40, Math.min(40, gl.rot[1]))], b: [...gl.rot] }; Object.assign(vi.vol, { sens: -1, v: 0, suite: null }); ongletsGlobe();
}
function ongletsGlobe() { const v = gl.ville && vi.vers ? "ville" : gl.vue === "globe" && gl.couche !== "places" ? gl.couche : gl.vue; $("gl-vues").querySelectorAll("button").forEach(z => z.classList.toggle("on", z.dataset.v === v)); $("bulletin").classList.toggle("en-reseau", v === "reseau"); aideGlobe(); }

function avancerVol(dt) {
  const q = vi.vol, but = q.sens > 0 && !vi.d ? vBorne((.4 - q.t) / .2) : 1;      // sans les données, la descente ralentit au lieu de s'arrêter net
  if (GL_CALME.matches) { q.t = q.sens > 0 ? (vi.d ? 1 : 0) : q.suite ? .2 : 0; } else { q.v += (but - q.v) * Math.min(1, dt / 160); q.t = vBorne(q.t + q.sens * q.v * dt / (q.sens > 0 ? 2700 : q.suite ? 1700 : 2000)); }
  if (q.suite && q.sens < 0 && q.t <= .2) {      // au sommet entre deux villes : on change de cap sans à-coup
    const p = q.suite, e = vEtapes(q.t).tourne, b = rotVers(p, gl.rot); q.a = gl.rot.map((r, i) => (r - b[i] * e) / (1 - e)); q.b = b; q.sens = 1; q.v = 0; q.suite = null; vi.code = p.code; vi.d = null; enteteVille(p); if (q.recu) installer(q.recu); q.recu = null; }
  const e = vEtapes(q.t); gl.rot = q.a.map((r, i) => r + (q.b[i] - r) * e.tourne); gl.vol = e; if (vi.d) vi.monte = 1.15 * vBorne((q.t - .5) / .5);
  $("bulletin").classList.toggle("arrivee", q.t > .84); if (!vi.vers && q.t < .4) $("bulletin").classList.remove("en-ville");
  if (q.sens < 0 && q.t <= 0) { vi.vol = gl.vol = null; gl.ville = false; fxTemps(); gl.touche = Date.now(); gl.sale = true; dessinerVille(); dessinerGlobe(); return; }
  if (q.t >= 1 && q.sens > 0) { vi.vol = null; gl.k = 1; }
  if (q.t < .86) dessinerGlobe(); dessinerVille();
}
function boucleVille(h) {
  requestAnimationFrame(boucleVille); if (!gl.ville || document.hidden || !$("ville").offsetParent) return; const dt = Math.min(50, h - vi.dernier);
  if (vi.vol) { vi.dernier = h; avancerVol(dt); return; }
  if (h - vi.dernier < 24) return; vi.dernier = h;
  const calme = GL_CALME.matches, tourne = !calme && !vi.glisse && !vi.survol && !vi.secteur && Date.now() - vi.touche > 5000; if (tourne) vi.yaw += dt * .00005;
  if (!calme || vi.sale) { vi.sale = false; dessinerVille(); }
}
(function brancherVille() {
  const cv = $("ville"), bulle = $("vi-bulle"), dans = (pt, l) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > pt[1]) !== (l[j][1] > pt[1]) && pt[0] < (l[j][0] - l[i][0]) * (pt[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
  const sous = (m) => [...vi.boites].sort((p, q) => p.prof - q.prof).find(z => z.poly && z.poly.some(l => dans(m, l))) || null;      // la tour visée, la plus proche d'abord
  cv.addEventListener("pointermove", (e) => { const r = cv.getBoundingClientRect(), m = [e.clientX - r.left, e.clientY - r.top]; vi.touche = Date.now();
    if (vi.glisse) { const g = vi.glisse; g.bouge ||= Math.hypot(e.clientX - g.x, e.clientY - g.y) > 4; vi.yaw = g.yaw + (e.clientX - g.x) * .006; vi.pitch = Math.max(.18, Math.min(1.1, g.pitch + (e.clientY - g.y) * .004)); vi.sale = true; if (g.bouge) { bulle.hidden = true; } return; }
    const b = sous(m); if (b !== vi.survol) { vi.survol = b; vi.sale = true; }
    cv.style.cursor = b ? "pointer" : "grab"; bulle.hidden = !b; if (!b) return; const rang = vi.d.tours.indexOf(b.t) + 1;
    bulle.innerHTML = `<b>${echapper(b.t.n)}</b><br>${echapper(b.t.s)}<br>Vaut ${vMontant(b.t.c, vi.d.devise)}, ${rang === 1 ? "la plus grosse" : rang + "e"} de la place<br><span class="note-a">Clique pour l'analyser</span>`;
    bulle.style.left = Math.max(8, Math.min(r.width - 240, m[0] + 18)) + "px"; bulle.style.top = Math.max(8, Math.min(r.height - 110, m[1] + 16)) + "px"; });
  cv.addEventListener("pointerdown", (e) => { const r = cv.getBoundingClientRect(); vi.touche = Date.now(); vi.survol = sous([e.clientX - r.left, e.clientY - r.top]); vi.glisse = { x: e.clientX, y: e.clientY, yaw: vi.yaw, pitch: vi.pitch }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointerup", () => { const c = vi.glisse && !vi.glisse.bouge && vi.survol; vi.glisse = null; if (c) ouvrirTour(c.t); });
  cv.addEventListener("pointercancel", () => vi.glisse = null); cv.addEventListener("pointerleave", () => { if (!vi.glisse) { vi.survol = null; bulle.hidden = true; vi.sale = true; } });
  cv.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); vi.zoom = Math.max(.7, Math.min(2.6, vi.zoom * Math.exp(-e.deltaY * .01))); vi.touche = Date.now(); vi.sale = true; }, { passive: false });
  const zoomer = (k) => { vi.zoom = Math.max(.7, Math.min(2.6, vi.zoom * k)); vi.touche = Date.now(); vi.sale = true; }; $("vi-plus").onclick = () => zoomer(1.25); $("vi-moins").onclick = () => zoomer(.8);
  const ouvrirTour = (t) => { const p = gl.places.find(z => z.code === vi.code); bulle.hidden = true; lancerAnalyse({ ticker: t.t, nom: t.n, place: p.ville }); };
  $("vi-choix").onchange = (e) => plonger(e.target.value); $("vi-indice").onclick = () => { const p = gl.places.find(z => z.code === vi.code); ouvrirGraphique(p.code, p.indice); };
  const pan = $("vi-panneaux"), secteur = (e) => { const b = e.target.closest("[data-s]"), s = b ? b.dataset.s : null; if (s !== vi.secteur) { vi.secteur = s; vi.sale = true; } };
  pan.addEventListener("mouseover", secteur); pan.addEventListener("focusin", secteur); pan.addEventListener("mouseleave", () => { vi.secteur = null; vi.sale = true; });
  pan.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) ouvrirTour(vi.d.tours.find(t => t.t === b.dataset.t)); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && gl.ville && cv.offsetParent && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) remonter(); });
  new ResizeObserver(() => vi.sale = true).observe(cv); new ResizeObserver(() => $("bulletin").style.setProperty("--haut-ville", $("accueil").clientHeight + "px")).observe($("accueil")); new MutationObserver(() => vi.sale = true).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
requestAnimationFrame(boucleVille);

// =====================================================================
// LE TAUREAU : il galope pendant que l'app calcule, puis fonce dans un graphique en baisse et le met en pièces.
// La sculpture vient de outils/taureau.py ; tout le mouvement est calculé ici.
// =====================================================================
window.Taureau = (() => {
  const { MAT, Maille, m4, suite, CALME } = Atelier, t = { mode: "arret", D: 0, v: 0, phase: 0, g: 0, tps: 0, ralenti: 1, choc: 0, mur: null, eclats: [], pret: null };
  const V0 = 6.6, PAS_COURSE = 3.0, LARGE = 1.75;      // vitesse et longueur d'une foulée : le pied posé ne glisse pas
  // [nom, parent, pivot]
  const OS = [["tronc", -1, [0, 1.05, 0]], ["bassin", 0, [-.42, 1.15, 0]], ["cou", 0, [.55, 1.15, 0]], ["tete", 2, [1.08, 1.13, 0]]];
  [.2, -.2].forEach(z => { const b = OS.length; OS.push(["a1", 0, [.50, 1.12, z]], ["a2", b, [.46, .80, z]], ["a3", b + 1, [.545, .465, z]], ["a4", b + 2, [.537, .175, z]]); });
  [.2, -.2].forEach(z => { const b = OS.length; OS.push(["p1", 1, [-.80, 1.10, z]], ["p2", b, [-.66, .78, z]], ["p3", b + 1, [-.945, .465, z]], ["p4", b + 2, [-.902, .175, z]]); });
  { const b = OS.length; OS.push(["q1", 1, [-1.07, 1.27, 0]], ["q2", b, [-1.21, 1.08, 0]], ["q3", b + 1, [-1.245, .82, 0]]); }
  const mats = new Float32Array(24 * 16), SEMELLES = [[7, [.61, 0, .2]], [11, [.61, 0, -.2]], [15, [-.83, 0, .2]], [19, [-.83, 0, -.2]]];
  const mix = (a, b, k) => a + (b - a) * k, dx = (k) => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k), frac = (x) => x - Math.floor(x);
  // une foulée : appui (le pied recule avec le sol), puis lever (le membre se replie et revient devant)
  const membre = (f, av, ar) => { const A = .33; if (f < A) return [mix(av, ar, f / A), 0]; const k = (f - A) / (1 - A); return [mix(ar, av, dx(k)) + .10 * Math.sin(k * Math.PI), Math.pow(Math.sin(k * Math.PI), 1.25)]; };
  function pose(h) {      // g : 0 debout, 1 plein galop
    const g = t.g, p = t.phase, r = h / 1000, R = new Array(OS.length), W = [], souffle = Math.sin(r * 1.9) * (1 - g), ch = t.charge || 0, tour = Math.sin(p * 6.2832);
    R[0] = m4.rz(g * (.055 * Math.sin(p * 6.2832 + 2.2))); R[1] = m4.rz(g * .13 * Math.sin(p * 6.2832 + .5));
    R[2] = suite(m4.ry((1 - g) * .16 * Math.sin(r * .5)), m4.rz(-.10 * g - .15 * ch + g * .06 * Math.sin(p * 6.2832 + 3.4) + souffle * .012 + (1 - g) * .10 - t.choc * .12));
    R[3] = suite(m4.ry((1 - g) * .20 * Math.sin(r * .5 - .5)), m4.rz(-.10 * g - .24 * ch + g * .05 * tour + souffle * .015 + t.choc * .22));
    [[4, .00], [8, .11]].forEach(([b, d]) => { const [a, f] = membre(frac(p + .46 + d), .56, -.60); R[b] = m4.rz(g * (a + .16 * f)); R[b + 1] = m4.rz(g * .62 * f); R[b + 2] = m4.rz(-g * 1.55 * f); R[b + 3] = m4.rz(-g * .75 * f); });
    [[12, .00], [16, .12]].forEach(([b, d]) => { const [a, f] = membre(frac(p + d), .60, -.62); R[b] = m4.rz(g * (a + .30 * f)); R[b + 1] = m4.rz(-g * .85 * f); R[b + 2] = m4.rz(g * 1.05 * f); R[b + 3] = m4.rz(-g * .95 * f); });
    const q = Math.sin(r * 1.3) * (1 - g) * .25; R[20] = suite(m4.rx(q), m4.rz(-g * (.95 + .10 * tour))); R[21] = suite(m4.rx(q * 1.3), m4.rz(-g * (.25 - .15 * Math.sin(p * 6.2832 - .8)))); R[22] = suite(m4.rx(q * 1.6), m4.rz(g * (.30 + .30 * Math.sin(p * 6.2832 - 1.6))));
    OS.forEach(([, par, c], i) => { const l = suite(m4.depl(...c), R[i], m4.depl(-c[0], -c[1], -c[2])); W[i] = par < 0 ? l : m4.mul(W[par], l); });
    let bas = 9; SEMELLES.forEach(([o, s]) => { bas = Math.min(bas, m4.pt(W[o], s)[1]); });
    t.haut = Math.max(-bas, g * (.02 + .055 * Math.sin(p * 6.2832 + 3.7)));
    W.forEach((m, i) => mats.set(m, i * 16)); return mats;
  }
  // ---------------------------------------------------------------- Le graphique en baisse
  const alea = (n) => { let s = n; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
  function bougies(M) {      // chaque bougie est déjà faite de morceaux jointifs : au choc, ils se séparent
    const r = alea(4242), C = []; let haut = 2.2;
    for (let i = 0; i < 8; i++) {
      const monte = i === 2 || i === 5, h = monte ? .30 : .38 + r() * .13, y0 = monte ? haut - .10 : Math.max(.16, haut - h), y1 = monte ? haut + h * .7 : haut, m = MAT.laque, morceaux = [], n = Math.max(2, Math.round((y1 - y0) / .20)); if (!monte) haut = y0 + .08;
      const Y = Array.from({ length: n + 1 }, (_, k) => y0 + (y1 - y0) * k / n), biais = Array.from({ length: n + 1 }, (_, k) => k && k < n ? (r() - .5) * .16 : 0), L = .21;
      for (let k = 0; k < n; k++) for (const c of [0, 1]) {
        const q = (r() - .5) * .16, z0 = c ? q : -L, z1 = c ? L : q, y = (x, j) => Y[j] + biais[j] * x / L, cx = 0, cy = (Y[k] + Y[k + 1]) / 2, cz = (z0 + z1) / 2, S = (x, j, z) => [x - cx, y(x, j) - cy, z - cz], a = new Maille(), A = S(-L, k, z1), B = S(L, k, z1), D = S(L, k + 1, z1), E = S(-L, k + 1, z1), A2 = S(-L, k, z0), B2 = S(L, k, z0), D2 = S(L, k + 1, z0), E2 = S(-L, k + 1, z0);
        a.quad(A, B, D, E, m); a.quad(B2, A2, E2, D2, m); a.quad(B, B2, D2, D, m); a.quad(A2, A, E, E2, m); a.quad(E, D, D2, E2, m); a.quad(A2, B2, B, A, m); morceaux.push({ o: M.charger(a, false), c: [cx, cy, cz], monte });
      }
      [[0, y0], [y1, y1 + .16 + r() * .16]].forEach(([a, b]) => { const w = new Maille(), h2 = (b - a) / 2; w.revol(0, 0, [[0, -h2], [.022, -h2], [.022, h2], [0, h2]], 12, MAT.laiton); morceaux.push({ o: M.charger(w, false), c: [0, (a + b) / 2, 0], meche: true }); });
      C.push({ x: i * .78, morceaux });
    }
    return C;
  }
  const remettre = () => t.bougies.forEach(b => { b.casse = false; b.morceaux.forEach(m => { m.p = [b.x, m.c[1], m.c[2]]; m.v = [0, 0, 0]; m.w = [0, 0, 0]; m.R = m4.id(); m.sol = false; }); });
  function casser(b, i) {
    b.casse = true; b.morceaux.forEach((m, k) => { const r = () => Math.random(), f = Math.max(0, 1 - Math.abs(m.c[1] - .95) / 1.5), z = m.c[2] || (r() - .5) * .3; m.v = [2.2 + f * 4.6 + r() * 2.2, 1.0 + f * 1.6 + r() * 2.6, Math.sign(z) * (1.3 + r() * 2.9)]; m.w = [(r() - .5) * 13, (r() - .5) * 9, -2 - r() * 9]; });
    t.choc = 1; if (!i) t.ralenti = .22;
  }
  function voler(dt) { t.bougies.forEach(b => { if (!b.casse) return; b.morceaux.forEach(m => { if (m.sol) return; m.v[1] -= 9.8 * dt; for (let i = 0; i < 3; i++) m.p[i] += m.v[i] * dt; const n = Math.hypot(...m.w); if (n > .01) m.R = suite(m4.rx(m.w[0] * dt), m4.ry(m.w[1] * dt), m4.rz(m.w[2] * dt), m.R);
    const piste = Math.abs(m.p[2]) < LARGE; if (piste && m.p[1] < .11 && m.v[1] < 0 && m.p[1] > -.2) { m.p[1] = .11; m.v[1] *= -.34; m.v[0] *= .62; m.v[2] *= .62; m.w = m.w.map(x => x * .5); if (Math.abs(m.v[1]) < .5 && Math.hypot(m.v[0], m.v[2]) < .35) { m.sol = true; } } if (m.p[1] < -4) m.sol = true; }); }); }
  // ---------------------------------------------------------------- Le film
  // galop : court tant que le calcul dure ; charge : le graphique arrive ; fin : il ralentit et souffle
  function galoper() { if (CALME.matches) return; t.mode = "galop"; t.tps = 0; t.mur = null; }
  function charger() { return new Promise(ok => { t.fin = ok; if (!t.bougies || CALME.matches || !t.vu || performance.now() - t.vu > 400) { t.mode = "arret"; t.mur = null; return ok(); } remettre(); t.mode = "charge"; t.tps = 0; t.mur = t.D + 11.5; }); }
  const jouer = () => { galoper(); return charger(); };
  function avancer(dt) {
    t.tps += dt; t.ralenti += (1 - t.ralenti) * (1 - Math.exp(-dt * 1.5)); const d = dt * t.ralenti, but = t.mode === "arret" ? 0 : 1, vers = (a, b, s) => a + (b - a) * (1 - Math.exp(-d * s));
    t.v = vers(t.v, but * V0, but ? 1.9 : 1.7); if (!but && t.v < .12) t.v = 0; t.g = vers(t.g, Math.min(1, t.v / (V0 * .62)), 7); if (!t.v && t.g < .004) t.g = 0; t.D += t.v * d; t.phase = frac(t.phase + t.v * d / (PAS_COURSE * mix(.62, 1, t.g)));
    t.choc = Math.max(0, t.choc - d * 5);
    if (t.mode === "charge") { t.charge = vers(t.charge || 0, 1, 2.6); t.bougies.forEach((b, i) => { if (!b.casse && t.mur + b.x - t.D < 1.50) casser(b, i); }); const f = t.bougies[t.bougies.length - 1]; if (f.casse && t.fin) { t.fin(); t.fin = null; } if (f.casse && t.mur + f.x - t.D < -1.2) t.mode = "arret"; } else t.charge = vers(t.charge || 0, 0, 1.6);
    if (t.mur != null) voler(d);
  }
  function decor(M) {
    const p = new Maille(); p.boite(0, -.16, 0, 44, .16, LARGE * 2, MAT.socle); [1, -1].forEach(s => p.boite(0, -.028, s * (LARGE + .012), 44, .034, .030, MAT.laiton)); t.piste = M.charger(p, false);
    const j = new Maille(); j.boite(0, 0, 0, .014, .004, LARGE * 2, MAT.laiton); t.joint = M.charger(j, false); t.bougies = bougies(M); remettre();
    fetch("taureau.bin").then(r => { if (!r.ok) throw new Error("taureau absent"); return r.arrayBuffer(); }).then(b => { t.corps = M.chargerPeau(b); t.sale = true; }).catch(() => { t.absent = true; });
  }
  function image(M, h, dt, e) {
    if (!t.piste) decor(M); if (!t.corps) return; t.vu = h; let s = Math.min(.05, dt / 1000); if (CALME.matches) s = 0; for (let n = 0; n < 2; n++) avancer(s / 2);
    const [W, H] = M.taille(); if (!W || !H) return; if (CALME.matches) { const c = [W, H, document.documentElement.dataset.theme].join(); if (c === t.cle && !t.sale) return; t.cle = c; t.sale = false; }
    const et = W < 760, proche = t.charge || 0, sec = t.choc * t.choc * .05, a = .52 - .46 * dx(proche) + e.sx * .5, d = (et ? 9.2 : 8.6) + .9 * proche, cx = .25 + .75 * proche, v = { oeil: [cx + Math.sin(a) * d, 1.75 + .25 * proche - e.sy * .8 + (Math.random() - .5) * sec, Math.cos(a) * d], cible: [cx, .80 + (Math.random() - .5) * sec, 0], fov: .40, dx: et ? 0 : .40, dy: et ? 0 : -.04, sol: 0, centreOmbre: [.8, .6, 0], rayonOmbre: 4.6 }, L = [{ o: t.piste, M: m4.id() }];
    for (let k = -8; k <= 8; k++) L.push({ o: t.joint, M: m4.depl(k * 1.5 - (t.D % 1.5), .001, 0), ombre: false });
    const os = pose(h); L.push({ o: t.corps, os, M: m4.depl(0, t.haut, 0) });
    if (t.mur != null) t.bougies.forEach(b => b.morceaux.forEach(m => { const x = t.mur + m.p[0] - t.D; if (x < -9 || x > 13 || m.p[1] < -3.5) return; L.push({ o: m.o, M: suite(m4.depl(x, m.p[1], m.p[2]), m.R), teinte: m.monte ? [.05, .27, .24] : [.50, .055, .045] }); }));
    M.dessiner(L, v);
  }
  return { image, galoper, charger, jouer, etat: t };
})();

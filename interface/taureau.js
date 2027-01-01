// =====================================================================
// LE TAUREAU : il galope pendant que l'app calcule, puis fonce dans un graphique en baisse et le met en pièces.
// La sculpture vient de outils/taureau.py, cuite dans Blender ; tout le mouvement est calculé ici.
// =====================================================================
window.Taureau = (() => {
  const { MAT, Maille, m4, suite, CALME } = Atelier, t = { mode: "arret", D: 0, v: 0, phase: 0, g: 0, tps: 0, ralenti: 1, choc: 0, mur: null, eclats: [], pret: null };
  const V0 = 6.6, LARGE = 1.75, foulee = (g) => 1.05 + 1.95 * g;      // vitesse de course, demi-largeur de la piste, longueur d'une foulée
  // Arrêté, il respire, regarde, remue les oreilles et gratte le sol ; il part au pas, prend le galop, baisse la tête pour charger et la relève en frappant.
  // Rien n'est une boucle plaquée : un sabot posé reste exactement où il est, la patte se plie pour le suivre, et chaque partie du corps répond avec son poids (des ressorts).
  // [nom, parent, pivot] : même ordre que OS dans outils/taureau.py
  const OS = [["tronc", -1, [0, 1.05, 0]], ["bassin", 0, [-.42, 1.20, 0]], ["cou", 0, [.56, 1.25, 0]], ["tete", 2, [1.06, 1.27, 0]]];
  [.19, -.19].forEach(z => { const b = OS.length; OS.push(["a1", 0, [.50, 1.25, z]], ["a2", b, [.465, .80, z]], ["a3", b + 1, [.528, .432, z]], ["a4", b + 2, [.518, .165, z]]); });
  [.195, -.195].forEach(z => { const b = OS.length; OS.push(["p1", 1, [-.68, 1.12, z]], ["p2", b, [-.455, .80, z]], ["p3", b + 1, [-.880, .505, z]], ["p4", b + 2, [-.838, .165, z]]); });
  { const b = OS.length; OS.push(["q1", 1, [-1.03, 1.32, 0]], ["q2", b, [-1.15, 1.03, 0]], ["q3", b + 1, [-1.155, .78, 0]], ["og", 3, [1.115, 1.31, .13]], ["od", 3, [1.115, 1.31, -.13]]); }
  const mats = new Float32Array(OS.length * 16), ident = m4.id();
  const mix = (a, b, k) => a + (b - a) * k, dx = (k) => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k), frac = (x) => x - Math.floor(x), borne = (x, a, b) => Math.max(a, Math.min(b, x)), hasard = (a, b) => a + Math.random() * (b - a), vague = (x) => Math.cos(6.2832 * x);
  // un ressort : [position, vitesse] ; f : vivacité, a : amorti (1 : pas de rebond)
  const R_ = {}, suivre = (n, but, f, a, dt) => { const s = R_[n] || (R_[n] = [but, 0]); if (dt > 0) { const k = Math.ceil(dt * f / .25), d = dt / k; for (let i = 0; i < k; i++) { s[1] += (f * f * (but - s[0]) - 2 * a * f * s[1]) * d; s[0] += s[1] * d; } } return s[0]; };
  // les pattes. galop, marche : à quel moment de la foulée le sabot se pose
  const PATTES = [[4, .40, .25], [8, .54, .75], [12, 0, 0], [16, .12, .50]].map(([o, galop, marche], n) => { const av = o < 12, [E, K, F] = [1, 2, 3].map(i => OS[o + i][2]), an = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]), a1 = an(E, K), a2 = an(K, F); return { o, n, av, galop, marche, E, K, F, l1: Math.hypot(K[0] - E[0], K[1] - E[1]), l2: Math.hypot(F[0] - K[0], F[1] - K[1]), a1, b0: Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)), x: null, k: 1, duree: .3, pose: 9, de: [0, 0], vu: 0 }; });
  const A = { D: 0, r: 0, regard: [0, 0], regarder: 1, gratter: 4, grat: 9, oreille: [0, 0], choc: 0 }; t.coups = 0;
  function pose(h) {
    const d = (t.dt || 0) * (t.ralenti || 1); A.r += d; if (Math.abs(t.D - A.D) > 2) { PATTES.forEach(q => { q.x = null; q.k = 1; q.bas = null; }); Object.keys(R_).forEach(n => delete R_[n]); } A.D = t.D;
    const g = t.g, p = t.phase, r = A.r, ch = t.charge || 0, D = t.D || 0, v = t.v, calme = 1 - borne(v / 1.2, 0, 1), L = foulee(g), appui = mix(.62, .235, g), S = Math.min(.80, appui * L), part = (a) => Math.pow(g, 1.3) * a;
    if (t.choc > .98 && A.choc < .98) { const s = (n, x) => { if (R_[n]) R_[n][1] += x; }; s("cou", 5.2); s("tete", 6.5); s("tangage", .9); s("y", -.5); } A.choc = t.choc;
    if ((A.regarder -= d) < 0) { A.regard = Math.random() < .35 ? [0, 0] : [hasard(-.8, .8), hasard(-.16, .14)]; A.regarder = hasard(1.3, 4.2); } A.oreille.forEach((x, i) => { A.oreille[i] = Math.max(0, x - d * 2.6); if (Math.random() < d * .28) A.oreille[i] = 1; });
    A.grat += d; if (v < .05 && t.mode === "arret") { if ((A.gratter -= d) < 0) { A.grat = 0; A.gratter = hasard(8, 14); } } else { A.gratter = Math.max(A.gratter, 2.5); A.grat = 9; } const grat = A.grat < 1.9 ? A.grat : null, gr = suivre("gr", grat === null ? 0 : 1, 7, 1, d);
    // --- le corps : il s'élève quand les quatre sabots ont quitté le sol, bascule d'avant en arrière, et la croupe se ramène sous lui
    const souffle = Math.sin(r * 1.7) + .25 * Math.sin(r * 3.4 + .6), pas_ = (1 - g) * borne(v / .8, 0, 1);
    const y = suivre("y", part(-.060 + .046 * vague(p - .90)) - .016 * pas_ + .010 * pas_ * vague(2 * p) - .020 * gr - .045 * ch * g + .002 * souffle * calme, mix(9, 26, g), .9, d);
    const tangage = suivre("tangage", part(.058 * vague(p - .20)) - .030 * ch * g + .012 * pas_ * vague(2 * p - .2) - .02 * gr, mix(7, 22, g), .85, d), roulis = suivre("roulis", .022 * pas_ * vague(p - .1) + part(.020 * vague(p - .3)) + calme * .010 * Math.sin(r * .31), 9, 1, d), lat = suivre("lat", calme * .016 * Math.sin(r * .31 + .4) + .014 * pas_ * vague(p - .35), 6, 1, d);
    const R = new Array(OS.length).fill(ident), W = [], poser = (i) => { const [, par, c] = OS[i], l = suite(m4.depl(...c), R[i], m4.depl(-c[0], -c[1], -c[2])); W[i] = par < 0 ? l : m4.mul(W[par], l); };
    R[0] = suite(m4.depl(0, y, lat), m4.rx(roulis), m4.rz(tangage)); poser(0);
    const reins = suivre("reins", part(.155 * vague(p - .97)) + .018 * pas_ * vague(2 * p - .5), mix(8, 24, g), .9, d); R[1] = suite(m4.ry(.030 * pas_ * vague(p - .25)), m4.rz(reins)); poser(1);
    // --- l'encolure balance à contretemps et porte la tête ; pour charger elle descend, et le front se présente
    const lacet = 1 - borne(v / 2.5, 0, 1), g0 = suivre("g0", A.regard[0] * lacet, 7, .95, d), g1 = suivre("g1", A.regard[0] * lacet, 3.6, 1, d), g2 = suivre("g2", A.regard[1] * lacet, 5, 1, d);
    const cou = suivre("cou", .05 * calme + .010 * souffle * calme + part(-.10 + .075 * vague(p - .14)) + .035 * pas_ * vague(2 * p - .35) - .34 * ch - .22 * gr, mix(7, 17, g), .62, d), tete = suivre("tete", .03 * calme + part(-.02 - .060 * vague(p - .20)) - .025 * pas_ * vague(2 * p - .30) - .30 * ch - .10 * gr, mix(7, 15, g), .58, d);
    R[2] = suite(m4.ry(-g1 * .30), m4.rz(cou)); R[3] = suite(m4.ry(-g0 * .42), m4.rx(g0 * .16), m4.rz(tete - tangage * .7 + g2)); poser(2); poser(3);
    [[23, 1], [24, -1]].forEach(([i, s], n) => { const e = A.oreille[n], f = e > 0 ? Math.sin(e * 15) * Math.sin(Math.PI * e) : 0, a = suivre("or" + n, .42 * borne(v / 4, 0, 1) + .25 * ch - .10 * g0 * s, 8, .6, d); R[i] = suite(m4.ry(s * (a + .30 * f)), m4.rx(-s * (.12 * a + .22 * f) + s * .10 * vague(p - .5) * g)); poser(i); });
    // --- les pattes
    const enLair = PATTES.filter(q => q.k < 1).length;
    PATTES.forEach(q => {
      const f = frac(p - mix(q.marche, q.galop, dx(g * 1.6))), repos = q.F[0] + (q.av ? mix(0, -.02, g) : mix(0, .05, g)), leve = v > .30 && f >= appui && f < .97; q.pose += d;
      if (q.x === null) q.x = D + q.F[0];
      let bx = q.x - D, by = q.F[1], talon = 0, pli = 0;
      if (q.k >= 1 && (leve && q.pose > .05 || bx - repos < -.62 || v <= .30 && !enLair && Math.abs(bx - repos) > .05 && grat === null && !(t.mode !== "arret" && v < .30))) { q.k = 0; q.vif = v > .30; q.de = q.bas ? [q.bas[0], q.bas[1] - q.F[1]] : [bx, 0]; q.duree = v > .30 ? borne((1 - f) * L / Math.max(v, .4), .14, .62) : .42; }
      if (q.k < 1) {      // en l'air : le membre se replie, passe devant, puis revient à la vitesse du sol pour se poser sans glisser
        q.k += d / q.duree; const reste = Math.max(0, q.k - 1) * q.duree, k = q.k = Math.min(1, q.k), but = repos + (q.vif ? S * .5 : 0), w = -v * q.duree, k2 = k * k, k3 = k2 * k; bx = q.de[0] * (2 * k3 - 3 * k2 + 1) + but * (3 * k2 - 2 * k3) + .45 * w * (k3 - 2 * k2 + k) + .96 * w * (k3 - k2);
        const haut = (q.av ? mix(.085, .34, g) : mix(.060, .25, g)) * (q.vif ? 1 : .7), cl = Math.pow(Math.sin(Math.PI * Math.pow(k, q.av ? .82 : .80)), 1.25); by += haut * cl + q.de[1] * (1 - dx(k * 2)); pli = (q.av ? 1.25 : 1.05) * mix(.55, 1, g) * Math.sin(Math.PI * Math.min(1, k * 1.12)) * (1 - k * .55) + (q.av ? -.16 : -.10) * g * dx((k - .8) / .2);
        bx -= v * reste; q.x = D + bx; if (q.k >= 1) { q.pose = 0; t.coups++; q.leve = 0; }
      }
      if (grat !== null && q.n === 0) { const u = frac(grat / .95), e = Math.sin(Math.PI * Math.min(1, grat / .25)) ; bx = repos + .17 * Math.sin(6.2832 * u) - .02; by += .012 + .10 * Math.max(0, vague(u)); pli = .5 * Math.max(0, vague(u)) + .25; }
      bx += suivre("fx" + q.n, 0, 9, 1, d); const par = q.av ? 0 : 1, dec = bx - q.F[0];
      // l'épaule (ou la hanche) part dans la direction du pied, l'omoplate glisse un peu sur la cage
      const a1 = suivre("h" + q.n, q.av ? .86 * Math.atan(dec / 1.0) + .26 * pli * g + .12 * pli : .80 * Math.atan(dec / .95) + .34 * pli, mix(16, 42, g), 1, d); R[q.o] = suite(m4.depl(q.av ? .16 * dec : 0, q.av ? .03 * pli : 0, 0), m4.rz(a1)); poser(q.o);
      // le bas de la patte atteint le boulet ; s'il est trop loin derrière, le talon se lève et le sabot roule sur sa pince
      const M0 = W[q.o], h0 = m4.pt(M0, q.E), m = q.l1 + q.l2, inv = (X, Y) => { const a = X - h0[0], b = Y - h0[1]; return [M0[0] * a + M0[1] * b, M0[4] * a + M0[5] * b]; }, cibler = (b) => { const c = Math.cos(b), s = Math.sin(b), ex = -.122, ey = .165; return [bx + .122 + ex * c - ey * s, by - .165 + ex * s + ey * c]; };
      let X = bx, Y = by; if (q.k >= 1 && pli === 0) { let a = 0, b = 1.15; const loin = (k) => { const [U, V] = cibler(-k); return Math.hypot(U - h0[0], V - h0[1]) > m * .985; }; if (loin(0)) { for (let i = 0; i < 9; i++) { const c = (a + b) / 2; loin(c) ? a = c : b = c; } talon = b; } talon = suivre("ta" + q.n, talon, 60, 1, d); [X, Y] = cibler(-talon); q.leve = Y - q.F[1]; q.talon = talon; } else suivre("ta" + q.n, 0, 60, 1, d);
      const l = inv(X, Y), Dd = borne(Math.hypot(l[0], l[1]), .20, m * .9985), b = Math.sign(q.b0) * Math.acos(borne((Dd * Dd - q.l1 * q.l1 - q.l2 * q.l2) / (2 * q.l1 * q.l2), -1, 1)), libre = Math.atan2(q.l1 * Math.sin(q.a1) + q.l2 * Math.sin(q.a1 + b), q.l1 * Math.cos(q.a1) + q.l2 * Math.cos(q.a1 + b)), but = Math.atan2(l[1], l[0]);
      R[q.o + 1] = m4.rz(Math.atan2(Math.sin(but - libre), Math.cos(but - libre))); R[q.o + 2] = m4.rz(b - q.b0); poser(q.o + 1); poser(q.o + 2);
      const M = W[q.o + 2], incline = Math.atan2(M[1], M[0]); if (q.k < 1) q.sabot = mix(-(q.talon || 0), -pli + Math.min(0, incline) * .55, dx(q.k * 4)) * (1 - dx((q.k - .86) / .14)); else q.sabot = pli ? -pli : -talon; R[q.o + 3] = m4.rz(suivre("sb" + q.n, q.sabot, 90, 1, d) - incline); poser(q.o + 3); q.bas = [X, Y];
    });
    // --- la queue : un fouet, chaque tronçon en retard ; elle se lève en course et chasse les mouches au repos
    const mouche = Math.max(0, Math.sin(r * .9 + Math.sin(r * .23) * 3)) ** 3, qa = suivre("qa", calme * (.10 * Math.sin(r * .8) + .42 * mouche * Math.sin(r * 4.2)) + .10 * g * Math.sin(r * 5.1), 7, .6, d), qb = suivre("qb", qa * 1.5, 6, .45, d), qc = suivre("qc", qb * 1.5, 5, .4, d);
    const ta = suivre("qta", -.92 * g - .10 * pas_ + .16 * g * vague(p - .2) - .30 * ch * g - tangage, 9, .6, d), tb = suivre("qtb", -.30 * g + .30 * g * vague(p - .38), 8, .5, d), tc = suivre("qtc", .28 * g + .42 * g * vague(p - .55), 7, .45, d);
    R[20] = suite(m4.rx(qa), m4.rz(ta)); R[21] = suite(m4.rx(qb), m4.rz(tb)); R[22] = suite(m4.rx(qc), m4.rz(tc)); [20, 21, 22].forEach(poser);
    // --- la cage se gonfle : elle seule, les membres ne bougent pas
    const e = suivre("air", (.012 + .006 * g) * Math.sin(r * mix(1.7, 9, g)), 20, 1, d); W[0] = suite(W[0], m4.depl(0, 1.0, 0), m4.ech(1, 1 + e * .5, 1 + e), m4.depl(0, -1.0, 0));
    t.haut = 0; W.forEach((m, i) => mats.set(m, i * 16)); return mats;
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
    t.v = vers(t.v, but * V0, but ? 1.9 : 1.7); if (!but && t.v < .12) t.v = 0; t.g = vers(t.g, Math.min(1, t.v / (V0 * .62)), 7); if (!t.v && t.g < .004) t.g = 0; t.D += t.v * d; t.phase = frac(t.phase + t.v * d / foulee(t.g));
    t.choc = Math.max(0, t.choc - d * 5);
    if (t.mode === "charge") { t.charge = vers(t.charge || 0, 1, 2.6); t.bougies.forEach((b, i) => { if (!b.casse && t.mur + b.x - t.D < 1.50) casser(b, i); }); const f = t.bougies[t.bougies.length - 1]; if (f.casse && t.fin) { t.fin(); t.fin = null; } if (f.casse && t.mur + f.x - t.D < -1.2) t.mode = "arret"; } else t.charge = vers(t.charge || 0, 0, 1.6);
    if (t.mur != null) voler(d);
  }
  function decor(M) {
    const p = new Maille(); p.boite(0, -.16, 0, 44, .16, LARGE * 2, MAT.socle); [1, -1].forEach(s => p.boite(0, -.028, s * (LARGE + .012), 44, .034, .030, MAT.laiton)); t.piste = M.charger(p, false);
    const j = new Maille(); j.boite(0, 0, 0, .014, .004, LARGE * 2, MAT.laiton); t.joint = M.charger(j, false); t.bougies = bougies(M); remettre();
    const voir = (f) => new Promise((ok, non) => { const i = new Image(); i.onload = () => ok(i); i.onerror = non; i.src = f; });
    Promise.all([fetch("taureau.bin").then(r => { if (!r.ok) throw new Error("taureau absent"); return r.arrayBuffer(); }), ...["sens", "couleur", "matiere"].map(k => voir(`taureau-${k}.jpg`))]).then(([b, ...i]) => { t.corps = M.chargerPeau(b, 11, i); t.sale = true; }).catch(() => { t.absent = true; });
  }
  function image(M, h, dt, e) {
    if (!t.piste) decor(M); if (!t.corps) return; t.vu = h; let s = Math.min(.05, dt / 1000); if (CALME.matches) s = 0; for (let n = 0; n < 2; n++) avancer(s / 2); t.dt = s;
    const [W, H] = M.taille(); if (!W || !H) return; if (CALME.matches) { const c = [W, H, document.documentElement.dataset.theme].join(); if (c === t.cle && !t.sale) return; t.cle = c; t.sale = false; }
    const et = W < 760, proche = t.charge || 0, sec = t.choc * t.choc * .05, a = .52 - .46 * dx(proche) + e.sx * .5, d = (et ? 9.2 : 8.6) + .9 * proche, cx = .25 + .75 * proche, v = { oeil: [cx + Math.sin(a) * d, 1.75 + .25 * proche - e.sy * .8 + (Math.random() - .5) * sec, Math.cos(a) * d], cible: [cx, .80 + (Math.random() - .5) * sec, 0], fov: .40, dx: et ? 0 : .40, dy: et ? 0 : -.04, sol: 0, centreOmbre: [.8, .6, 0], rayonOmbre: 4.6 }, L = [{ o: t.piste, M: m4.id() }];
    for (let k = -8; k <= 8; k++) L.push({ o: t.joint, M: m4.depl(k * 1.5 - (t.D % 1.5), .001, 0), ombre: false });
    const os = pose(h); L.push({ o: t.corps, os, M: m4.depl(0, t.haut, 0) });
    if (t.mur != null) t.bougies.forEach(b => b.morceaux.forEach(m => { const x = t.mur + m.p[0] - t.D; if (x < -9 || x > 13 || m.p[1] < -3.5) return; L.push({ o: m.o, M: suite(m4.depl(x, m.p[1], m.p[2]), m.R), teinte: m.monte ? [.05, .27, .24] : [.50, .055, .045] }); }));
    M.dessiner(L, v);
  }
  return { image, galoper, charger, jouer, etat: t };
})();

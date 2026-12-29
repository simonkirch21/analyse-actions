// =====================================================================
// ROUTES : le trafic maritime estimé. Les passages mesurés dans les détroits sont répartis sur les grandes routes, puis chaque route
// reçoit autant de navires qu'il en faut pour ce débit (navires par jour x jours de traversée). Aucun point n'est un vrai bateau suivi.
// =====================================================================
const RT_PAR_POINT = 2, RT_KM_JOUR = 620;      // un point pour deux navires ; 14 nœuds de moyenne
const RT_B = {      // tronçons partagés, points [longitude, latitude]
  golfe: [[50, 28.6], [52, 27], [54.4, 25.9], [56.4, 26.5], [57.1, 25.1], [60, 23.6], [63, 19]], inde: [[72, 9], [80, 5.2], [94.5, 6]], malacca: [[98, 5.2], [100.6, 3.2], [102.6, 1.7], [103.9, 1.15], [105, 2]],
  chine: [[108, 6.5], [111, 11.5], [114.5, 17], [117.3, 21.6], [119.5, 24.6], [122.4, 28.6], [123, 31]], rouge: [[60, 11.5], [51.8, 13], [46, 12.2], [43.4, 12.6], [41.2, 15.6], [38, 20.2], [35, 25.4], [33.4, 28.2], [32.55, 29.8], [32.4, 31.5]],
  med: [[28, 33.4], [20, 35], [15, 35.8], [11.2, 37.7], [5, 37.7], [-2, 36.1], [-5.6, 35.95]], iberie: [[-9.6, 36.4], [-10.4, 43.6], [-6.4, 48.7], [-2, 49.9], [1.4, 51], [3, 52.3]], afrique: [[20, -36.2], [13, -30], [-5, -8], [-17, 4.5], [-20, 15], [-17.5, 30]],
  makassar: [[115.8, -9.6], [115.8, -8.4], [117.3, -4.5], [118.6, -1], [119.6, 1.8], [119.7, 5], [120.4, 8.6], [121.5, 11.3], [120.2, 12.9], [118.8, 15.5]],
};
const RT = [      // nom, détroit qui la mesure, part supposée de son trafic, tracé
  ["Golfe Persique et Asie", "Strait of Hormuz", .55, [...RT_B.golfe, ...RT_B.inde, ...RT_B.malacca, ...RT_B.chine]], ["Golfe Persique et Inde", "Strait of Hormuz", .25, [...RT_B.golfe, [70.5, 19.5]]],
  ["Golfe Persique et Europe, par le Cap", "Strait of Hormuz", .1, [...RT_B.golfe, [55, 3], [44.5, -10], [41, -18], [36, -29], [28, -35.2], ...RT_B.afrique, ...RT_B.iberie.slice(1)]],
  ["Asie et Europe, par Suez", "Bab el-Mandeb Strait", .85, [...[...RT_B.inde].reverse(), ...RT_B.rouge]], ["Suez et Europe du Nord", "Suez Canal", .75, [[32.4, 31.5], ...RT_B.med, ...RT_B.iberie]],
  ["Asie et Europe, par le Cap", "Cape of Good Hope", .45, [[105, 2], [106.8, -3], [105.7, -6.1], [100, -9.5], [60, -27], [35, -35.4], ...RT_B.afrique, ...RT_B.iberie.slice(1)]],
  ["Brésil et Chine", "Cape of Good Hope", .4, [[-39, -21], [-20, -31], [15, -37.5], [50, -34], [92, -17], [113, -11.5], ...RT_B.makassar, [118.5, 20.5], ...RT_B.chine.slice(4)]],
  ["Asie du Sud-Est et Chine", "Malacca Strait", .55, [...RT_B.malacca, ...RT_B.chine]], ["Inde et Singapour", "Malacca Strait", .3, [...RT_B.inde, ...RT_B.malacca]], ["Australie et Chine", "Lombok Strait", .9, [[117, -19.3], [116.2, -13], ...RT_B.makassar, [118.5, 20.5], ...RT_B.chine.slice(4)]],
  ["Côte chinoise", "Taiwan Strait", .55, [[114.6, 21.6], [117.3, 22.4], ...RT_B.chine.slice(4), [123.3, 34.5], [123.2, 37.6], [121, 38.4], [119, 38.7]]], ["Chine, Corée et Japon", "Korea Strait", .5, [[123, 31], [126, 32.7], [129.4, 34.5], [131.5, 36], [138, 40.4], [140.6, 41.4]]],
  ["Asie et Amérique du Nord", "Tsugaru Strait", .95, [[129.4, 34.5], [131.5, 36], [138, 40.4], [140.6, 41.4], [146, 42], [172, 49.5], [-160, 51.5], [-133, 49.5], [-125.5, 48.4]]], ["Japon et Californie", "Korea Strait", .12, [[140.5, 34.4], [165, 42], [-165, 45], [-135, 40], [-121.5, 33.8]]],
  ["Panama et côte est américaine", "Panama Canal", .4, [[-79.6, 8.3], [-79.95, 9.7], [-76, 14.5], [-74.6, 18], [-73.9, 20.1], [-72.8, 25], [-73, 39.6]]], ["Panama et Asie", "Panama Canal", .3, [[-79.6, 8.3], [-80.2, 6.6], [-95, 11.5], [-130, 25], [-180, 34], [150, 35], [140.5, 34.4]]],
  ["Panama et Chili", "Panama Canal", .15, [[-79.6, 8.3], [-80.6, 6], [-82.4, -4.5], [-79.3, -13], [-73.5, -24], [-72.6, -33]]], ["Panama et Europe", "Panama Canal", .15, [[-79.6, 8.3], [-79.95, 9.7], [-72, 15.5], [-67.9, 18.3], [-60, 25], [-35, 38], [-12, 47.5], [-6, 48.9]]],
  ["Golfe du Mexique et Caraïbes", "Yucatan Channel", .8, [[-94.4, 28.4], [-88.5, 25], [-85.8, 21.9], [-82, 17.5], [-79.95, 9.8]]], ["Golfe du Mexique et Europe", "Gibraltar Strait", .1, [[-94.4, 28.4], [-86, 25.5], [-82.5, 24.1], [-79.8, 25.3], [-78.8, 30], [-55, 40], [-15, 47.8], [-6, 49]]],
  ["Atlantique Nord", "Dover Strait", .15, [[-73, 40.1], [-50, 42.5], [-22, 48.6], [-6, 49.2], [-2, 49.9], [1.4, 51]]], ["Méditerranée et Amérique du Nord", "Gibraltar Strait", .2, [[-5.6, 35.95], [-9.6, 36.2], [-40, 39.5], [-73, 39.8]]], ["Méditerranée", "Gibraltar Strait", .4, [...RT_B.med].reverse()],
  ["Baltique et mer du Nord", "Oresund Strait", .95, [[27.5, 60], [22, 59.2], [19.3, 56.5], [14.2, 55], [12.75, 55.6], [12.6, 56.2], [11.3, 57.4], [10.3, 58], [7.5, 57.7], [4.8, 55], [3, 52.3]]], ["Manche et mer du Nord", "Dover Strait", .5, [[-6, 48.9], [-2, 49.9], [1.4, 51], [3, 52.3], [4.6, 53.8], [7.8, 54.2]]],
  ["Mer Noire et Méditerranée", "Bosporus Strait", .9, [[37.4, 44.2], [31, 42.4], [29.1, 41.25], [28.3, 40.8], [26.4, 40.2], [25.4, 38.6], [24.4, 36.2], [20, 35]]], ["Brésil et Chili, par Magellan", "Magellan Strait", .95, [[-50, -31], [-62, -48], [-67.6, -52.5], [-70.7, -53.4], [-75.6, -52.4], [-77, -45], [-73.5, -33.5]]],
];
const rt = { l: null, heure: 0 };
function rtPreparer() {      // chaque route en petits pas réguliers, avec la largeur dont elle dispose autour de chaque point
  const R = 6371, hasard = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); }; let graine = 0;
  rt.l = RT.map(([nom, det, part, trace]) => { const l = fx.d.lieux.find(z => z.nom_en === det); if (!l) return null; const pts = []; let km = 0;
    for (let i = 1; i < trace.length; i++) { const d = d3.geoDistance(trace[i - 1], trace[i]) * R, n = Math.max(1, Math.round(d / 70)), f = d3.geoInterpolate(trace[i - 1], trace[i]); for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push(f(k / n)); km += d; }
    // au large les navires s'écartent, près d'un point de passage ils se resserrent
    const larg = pts.map(p => { let m = 99; trace.forEach(t => { m = Math.min(m, d3.geoDistance(p, t) * 57.3); }); return Math.min(2.2, .1 + Math.max(0, m - 1) * .24); });
    const max = Math.ceil(part * Math.max(...l.serie) * km / RT_KM_JOUR / RT_PAR_POINT), nav = d3.range(max).map(() => { graine++; return [hasard(graine), hasard(graine + 5e3) * 2 - 1, hasard(graine + 9e3) < .5 ? 1 : -1]; });
    return { nom, l, part, pts, larg, km, nav }; }).filter(Boolean);
}
const rtNombre = (r) => Math.min(r.nav.length, Math.round(r.part * fxSem(r.l) * r.km / RT_KM_JOUR / RT_PAR_POINT));
function rtDessiner(x, W, H, P, C, op) {
  if (!rt.l) rtPreparer(); const gros = gl.k > 1.9, t = gros ? Math.min(8, 3 + gl.k * .6) : 0, trait = new Path2D();
  rt.l.forEach(r => { const n = rtNombre(r), N = r.pts.length - 1;
    for (let i = 0; i < n; i++) { const v = r.nav[i], u = (((v[0] + v[2] * rt.heure / r.km) % 1) + 1) % 1 * N, a = Math.min(N - 1, Math.floor(u)), f = u - a, A = r.pts[a], B = r.pts[a + 1], dl = ((B[0] - A[0] + 540) % 360) - 180, lat = A[1] + (B[1] - A[1]) * f, c = Math.max(.2, Math.cos(lat * Math.PI / 180));
      const ex = dl * c, ey = B[1] - A[1], m = Math.hypot(ex, ey) || 1, e = (r.larg[a] + (r.larg[a + 1] - r.larg[a]) * f) * (v[1] * .8 + v[2] * .25), lon = A[0] + dl * f + ey / m * e / c, la = lat - ex / m * e, p = P(lon, la);
      if (!p || p[0] < -8 || p[0] > W + 8 || p[1] < -8 || p[1] > H + 8) continue; if (i % 3 === 0) fx.points.push({ x: p[0], y: p[1], r });
      if (!gros) { trait.rect(p[0] - 1, p[1] - 1, 2, 2); continue; }
      const q = P(lon + ex / m * .05 / c * v[2], la + ey / m * .05 * v[2]); if (!q) continue; const h = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, X = (q[0] - p[0]) / h * t, Y = (q[1] - p[1]) / h * t, g = .34;      // une coque : proue pointue, poupe carrée
      trait.moveTo(p[0] + X, p[1] + Y); trait.lineTo(p[0] + X * .45 - Y * g, p[1] + Y * .45 + X * g); trait.lineTo(p[0] - X - Y * g, p[1] - Y + X * g); trait.lineTo(p[0] - X + Y * g, p[1] - Y - X * g); trait.lineTo(p[0] + X * .45 + Y * g, p[1] + Y * .45 - X * g); trait.closePath(); } });
  x.globalAlpha = op * (fx.sel ? .8 : .95); x.fillStyle = C.navire; x.fill(trait); x.globalAlpha = op;
}
const rtTotal = () => rt.l ? rt.l.reduce((s, r) => s + rtNombre(r), 0) * RT_PAR_POINT : 0;

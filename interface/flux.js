// =====================================================================
// FLUX : les autres couches du globe. Détroits (passages de bateaux comparés à la moyenne, avec le Brent) et avions en vol.
// =====================================================================
const fx = { d: null, a: null, sel: null, survol: null, ref: "normale", cie: -1, vol: null, points: [], demande: 0, minuteur: 0, erreur: {}, sem: null, joue: 0, page: null, choc: null, pct: 20, expo: new Map() };
const FX_REF = { normale: "2023-2025", an: "1 an" };
const fxSem = (l) => fx.sem == null ? l.sept : l.serie[fx.sem];      // semaine affichée : la dernière, ou celle du curseur
const fxMoy = (l, r = fx.ref) => r === "an" && fx.sem != null ? d3.mean(l.serie.slice(Math.max(0, fx.sem - 51), fx.sem + 1)) : l[r];
const fxEcart = (l, r = fx.ref) => { const m = fxMoy(l, r); return m > .5 ? fxSem(l) / m - 1 : null; };
const fxDate = () => fx.sem == null ? fx.d.fin : fx.d.semaines[fx.sem];
const FX_REPERES = [["2020-04-19", "Covid : le commerce mondial ralentit"], ["2021-03-28", "Un porte-conteneurs, l'Ever Given, bloque le canal de Suez"], ["2022-03-13", "Guerre en Ukraine : la mer Noire se vide"], ["2024-01-14", "Attaques en mer Rouge : les navires font le tour par le Cap"], ["2026-03-08", "Le trafic s'effondre à Ormuz"]];
const FX_URL = { detroits: ["d", "/api/flux/detroits"], avions: ["a", "/api/flux/avions"], portefeuille: ["p", "/api/positions/pays"] };
const fxPct = (v) => v == null ? "n.d." : Math.abs(v) < .005 ? "0 %" : pctTxt(v, 0);
const fxSigne = (v) => v == null || Math.abs(v) < .1 ? "" : v > 0 ? "hausse" : "baisse";      // sous 10 %, on ne parle pas d'écart
const fxNb = (v) => fr(v, v < 10 ? 1 : 0);
const fxJour = (s) => new Date(s + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

// ---------- Caméra : zoom et déplacement doux
const glVers = (lon, lat, k) => { gl.vise = { rot: [gl.rot[0] + ((-lon - gl.rot[0] + 540) % 360 + 360) % 360 - 180, -Math.max(-75, Math.min(75, lat))], k }; gl.touche = Date.now(); };
const glZoom = (f) => { gl.vise = { rot: gl.vise ? gl.vise.rot : null, k: Math.max(1, Math.min(9, (gl.vise ? gl.vise.k : gl.k) * f)) }; gl.touche = Date.now(); };
function glAvance(dt) {
  const v = gl.vise; if (!v) return false; const p = GL_CALME.matches ? 1 : 1 - Math.exp(-dt / 210); let reste = Math.abs(Math.log(v.k / gl.k));
  gl.k *= Math.exp(Math.log(v.k / gl.k) * p); if (v.rot) { gl.rot = gl.rot.map((r, i) => r + (v.rot[i] - r) * p); reste += Math.hypot(v.rot[0] - gl.rot[0], v.rot[1] - gl.rot[1]) * gl.k / 40; }
  if (reste < .004) { gl.k = v.k; if (v.rot) gl.rot = v.rot; gl.vise = null; } return true;
}

// ---------- Changer de couche
async function choisirCouche(c) {
  const n = ++fx.demande; gl.couche = c; fx.sel = fx.survol = fx.vol = fx.page = null; fx.sem = null; fxArret(); fx.cie = -1; gl.survol = null; $("gl-bulle").hidden = true; clearTimeout(fx.minuteur);
  $("bulletin").classList.toggle("en-flux", c !== "places"); gl.vise = { rot: c === "detroits" ? [gl.rot[0] + ((-52 - gl.rot[0] + 540) % 360 + 360) % 360 - 180, -22] : null, k: 1 }; gl.sale = true; ongletsGlobe(); if (c === "places") return fxTemps();
  fxPanneau(); const [cle, url] = FX_URL[c];
  if (c !== "detroits" || !fx.d) { const r = await fetch(url).then(z => z.json()).catch(() => ({ erreur: "Données indisponibles (connexion internet ?)." })); if (r.erreur) fx.erreur[c] = r.erreur; else { fx[cle] = r; fx.erreur[c] = null; if (cle === "a") r.recu = Date.now(); } if (n !== fx.demande) return; }
  if (c === "portefeuille" && fx.p && fx.p.pays[0]) glVers(fx.p.pays[0].pos[0], 25, 1);
  fxPanneau(); gl.sale = true; if (c === "avions") fx.minuteur = setTimeout(fxReleve, 185000);
}
async function fxReleve() {      // un nouveau relevé toutes les trois minutes, seulement si on regarde les avions
  if (gl.couche !== "avions") return; fx.minuteur = setTimeout(fxReleve, 185000); if (document.hidden || !$("globe").offsetParent || gl.ville) return;
  const r = await fetch("/api/flux/avions").then(z => z.json()).catch(() => ({ erreur: 1 })); if (r.erreur || gl.couche !== "avions") return;
  r.recu = Date.now(); const id = fx.vol && fx.vol[5]; fx.a = r; fx.vol = id ? r.vols.find(v => v[5] === id) || null : null; fxPanneau(); gl.sale = true;
}

// ---------- Dessin sur le globe
function dessinerFlux(x, W, H, proj, C, clair, op) {
  const police = "'IBM Plex Sans', sans-serif", mono = "'IBM Plex Mono', monospace", R = proj.scale(), [cx, cy] = proj.translate(), l0 = -gl.rot[0] * Math.PI / 180, p0 = -gl.rot[1] * Math.PI / 180, s0 = Math.sin(p0), c0 = Math.cos(p0);
  const P = (lon, lat) => { const l = lon * Math.PI / 180 - l0, p = lat * Math.PI / 180, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l); return s0 * sp + c0 * cp * cl < .02 ? null : [cx + R * cp * Math.sin(l), cy - R * (c0 * sp - s0 * cp * cl)]; };
  const ecrire = (t, px, py, c) => { x.lineWidth = 3.8; x.lineJoin = "round"; x.strokeStyle = C.fond; x.strokeText(t, px, py); x.fillStyle = c; x.fillText(t, px, py); }; x.textBaseline = "middle"; x.textAlign = "left";
  fx.points = [];
  if (gl.couche === "portefeuille" && fx.p) {
    const L = fx.p.pays.map(l => ({ l, p: P(...l.pos), r: 5 + Math.sqrt(l.poids) * 34 })).filter(q => q.p).sort((a, b) => b.r - a.r), poses = [];
    L.forEach(q => { const vu = fx.survol === q.l || fx.sel === q.l; x.globalAlpha = op * (fx.sel && !vu ? .4 : .85); x.beginPath(); x.arc(q.p[0], q.p[1], q.r, 0, 7); x.fillStyle = C.navire; x.fill(); x.globalAlpha = op; x.strokeStyle = vu ? C.feu : clair ? "#fff" : "#060B0E"; x.lineWidth = vu ? 2.2 : 1.4; x.stroke(); fx.points.push({ x: q.p[0], y: q.p[1], r: q.r, l: q.l }); });
    [...L].sort((a, b) => (b.l === fx.sel) - (a.l === fx.sel) || b.r - a.r).forEach(q => { const va = fr(q.l.poids * 100, 0) + " %"; x.font = "500 13px " + police; const w1 = x.measureText(q.l.pays).width; x.font = "12.5px " + mono; const w = w1 + 7 + x.measureText(va).width; let bx = q.p[0] + q.r + 8; if (bx + w > W - 6) bx = q.p[0] - q.r - 8 - w; const by = q.p[1];
      if (poses.some(o => bx < o[0] + o[2] + 9 && o[0] < bx + w + 9 && Math.abs(by - o[1]) < 21)) return; poses.push([bx, by, w]); x.fillStyle = clair ? "rgba(243,247,246,.86)" : "rgba(6,11,14,.8)"; x.fillRect(bx - 4, by - 10, w + 8, 20); x.fillStyle = C.texte; x.fillText(va, bx + w1 + 7, by + .5); x.font = "500 13px " + police; x.fillText(q.l.pays, bx, by); });
  }
  if (gl.couche === "detroits" && fx.d) {
    rtDessiner(x, W, H, P, C, op);
    const L = fx.d.lieux.map(l => ({ l, p: P(l.pos[0], l.pos[1]), e: fxEcart(l), r: 3 + Math.sqrt(l.normale) * .72 })).filter(q => q.p && q.p[0] > -40 && q.p[0] < W + 40 && q.p[1] > -40 && q.p[1] < H + 40).sort((a, b) => b.r - a.r);
    L.forEach(q => { const s = fxSigne(q.e), c = s === "hausse" ? C.h : s === "baisse" ? C.b : C.doux, vu = fx.survol === q.l || fx.sel === q.l; x.globalAlpha = op * (fx.sel && !vu ? .45 : 1);
      // anneau : le trafic habituel ; disque : le trafic de la semaine. Un détroit à l'arrêt est un anneau vide.
      const r = Math.min(q.r * Math.sqrt(Math.max(0, 1 + (q.e ?? 0))), q.r * 1.6); x.beginPath(); x.arc(q.p[0], q.p[1], q.r, 0, 7); x.fillStyle = clair ? "rgba(243,247,246,.72)" : "rgba(6,11,14,.72)"; x.fill(); x.beginPath(); x.arc(q.p[0], q.p[1], Math.max(1.2, r), 0, 7); x.fillStyle = c; x.fill();
      x.beginPath(); x.arc(q.p[0], q.p[1], q.r, 0, 7); x.strokeStyle = vu ? C.feu : C.texte; x.lineWidth = vu ? 2.2 : 1.1; x.stroke(); fx.points.push({ x: q.p[0], y: q.p[1], r: q.r, l: q.l }); });
    const poses = []; [...L].sort((a, b) => (b.l === fx.sel) - (a.l === fx.sel) || (b.l === fx.survol) - (a.l === fx.survol) || (a.l.majeur ?? 99) - (b.l.majeur ?? 99) || b.r - a.r).forEach(q => {
      const vu = q.l === fx.sel || q.l === fx.survol; if (q.l.majeur == null && !vu && gl.k < 1.7) return; const va = fxPct(q.e); x.font = "500 13px " + police; const nom = q.l.nom.replace(/^(Détroit|Canal|Cap|Passage) (de la |de |du |d')/, ""), w1 = x.measureText(nom).width; x.font = "12.5px " + mono; const w = w1 + 7 + x.measureText(va).width; let bx = q.p[0] + q.r + 8; if (bx + w > W - 6) bx = q.p[0] - q.r - 6 - w; const by = q.p[1] - 8;
      if (!vu && poses.some(o => bx < o[0] + o[2] + 5 && o[0] < bx + w + 5 && Math.abs(by - o[1]) < 16)) return; poses.push([bx, by, w]); x.globalAlpha = op * (fx.sel && !vu ? .5 : 1); const s = fxSigne(q.e); x.fillStyle = clair ? "rgba(243,247,246,.86)" : "rgba(6,11,14,.8)"; x.fillRect(bx - 4, q.p[1] - 10, w + 8, 20); x.fillStyle = s ? C.texte : C.doux; x.fillText(va, bx + w1 + 7, q.p[1] + .5); x.font = "500 13px " + police; x.fillStyle = C.texte; x.fillText(nom, bx, q.p[1]); });
  }
  if (gl.couche === "avions" && fx.a) {
    const age = Math.min(240, Date.now() / 1000 - fx.a.heure), gros = gl.k > 2.4, t = gros ? Math.min(7.5, 2.6 + gl.k * .55) : 0, traits = new Path2D(), actifs = new Path2D();
    for (const v of fx.a.vols) {      // entre deux relevés, chaque avion avance selon son cap et sa vitesse
      const cap = v[4] * Math.PI / 180, m = v[3] * age / 111320, lat = v[1] + m * Math.cos(cap), lon = v[0] + m * Math.sin(cap) / Math.max(.1, Math.cos(v[1] * Math.PI / 180)), p = P(lon, lat); if (!p || p[0] < -9 || p[0] > W + 9 || p[1] < -9 || p[1] > H + 9) continue;
      const choisi = fx.cie < 0 || v[7] === fx.cie, q = choisi && fx.cie >= 0 ? actifs : traits; fx.points.push({ x: p[0], y: p[1], v, choisi });
      if (gros) { const u = P(lon + .02 * Math.sin(cap) / Math.max(.1, Math.cos(lat * Math.PI / 180)), lat + .02 * Math.cos(cap)); if (!u) continue; const n = Math.hypot(u[0] - p[0], u[1] - p[1]) || 1, a = (u[0] - p[0]) / n * t, b = (u[1] - p[1]) / n * t; q.moveTo(p[0] + a, p[1] + b); q.lineTo(p[0] - a * .8 - b * .62, p[1] - b * .8 + a * .62); q.lineTo(p[0] - a * .4, p[1] - b * .4); q.lineTo(p[0] - a * .8 + b * .62, p[1] - b * .8 - a * .62); q.closePath(); }
      else { const s = q === actifs ? 2.8 : 1.5; q.rect(p[0] - s / 2, p[1] - s / 2, s, s); }
    }
    if (gros) { x.globalAlpha = op * .5; x.strokeStyle = C.fond; x.lineWidth = 2; x.stroke(traits); }
    x.globalAlpha = op * (fx.cie >= 0 ? .28 : clair ? .85 : .92); x.fillStyle = clair ? C.texte : C.feu; x.fill(traits); x.globalAlpha = op; x.fillStyle = C.h; x.fill(actifs);
    [fx.survol, fx.vol].forEach(v => { const q = v && fx.points.find(z => z.v === v); if (!q) return; x.beginPath(); x.arc(q.x, q.y, 11, 0, 7); x.strokeStyle = C.feu; x.lineWidth = 1.6; x.stroke(); if (v === fx.vol) { x.font = "500 13px " + police; ecrire(v[5] || "Sans indicatif", q.x + 16, q.y, C.texte); } });
  }
  x.globalAlpha = 1;
}

// ---------- Survol et clic (appelés par le globe)
function fxSurvol(mx, my, large) {
  const bulle = $("gl-bulle"); let m = null, dm = gl.couche === "avions" ? 10 : 1e9; fx.points.forEach(q => { const d = Math.hypot(q.x - mx, q.y - my); if (q.l ? d < q.r + 6 && d < dm : q.v ? q.choisi && d < dm : q.r && !(m && m.l) && d < 6 && d < dm) { dm = d; m = q; } });
  const s = m && (m.l || m.v) || null; if (s !== fx.survol) { fx.survol = s; gl.sale = true; } $("globe").style.cursor = s ? "pointer" : "grab"; bulle.hidden = !m; if (!m) return;
  if (m.l && m.l.pays) bulle.innerHTML = `<b>${echapper(m.l.pays)}</b>, ${fr(m.l.poids * 100, 0)} % du portefeuille<br>${m.l.lignes.slice(0, 5).map(z => `${echapper(z.nom)} ${fr(z.poids * 100, 0)} %`).join("<br>")}${m.l.lignes.length > 5 ? "<br>…" : ""}`;
  else if (!m.l && !m.v) bulle.innerHTML = `<b>${echapper(m.r.nom)}</b><br>Environ ${fr(rtNombre(m.r) * RT_PAR_POINT, 0)} navires sur cette route<br><span class="note-a">Trafic estimé d'après les passages mesurés à : ${echapper(m.r.l.nom)}</span>`;
  else if (m.l) { const l = m.l; bulle.innerHTML = `<b>${echapper(l.nom)}</b><br>${fxNb(fxSem(l))} bateaux par jour, contre ${fxNb(fxMoy(l))} en moyenne sur ${fx.ref === "an" ? "un an" : "2023-2025"}<br>Dont ${fxNb(fx.sem == null ? l.petro : l.serie_p[fx.sem])} pétroliers<br><span class="note-a">Clique pour l'historique</span>`; }
  else { const v = m.v, c = fx.a.compagnies[v[7]]; bulle.innerHTML = `<b>${echapper(v[5] || "Sans indicatif")}</b>${c ? ", " + echapper(c.nom) : ""}<br>${fr(v[2], 0)} m, ${fr(v[3] * 3.6, 0)} km/h${Math.abs(v[8]) > 1.5 ? v[8] > 0 ? ", monte" : ", descend" : ""}${v[6] ? `<br><span class="note-a">Pavillon : ${echapper(v[6])}</span>` : ""}`; }
  bulle.style.left = Math.min(large - 240, m.x + 16) + "px"; bulle.style.top = (m.y > $("globe").clientHeight - 170 ? m.y - 104 : m.y + 14) + "px";
}
function fxClic() { const s = fx.survol; if (!s) return; $("gl-bulle").hidden = true; if (gl.couche === "detroits") ouvrirDetroit(s); else if (gl.couche === "portefeuille") { fx.sel = fx.sel === s ? null : s; fxPanneau(); gl.sale = true; } else { fx.vol = s; const q = fx.points.find(z => z.v === s); if (q) glVers(s[0], s[1], Math.max(4, gl.k)); fxPanneau(); gl.sale = true; } }
function ouvrirDetroit(l) { fx.sel = l; fx.page = null; if (l) glVers(l.pos[0], l.pos[1], 4.2); else gl.vise = { rot: null, k: 1 }; fxPanneau(); gl.sale = true; }

// ---------- Panneau de gauche
function fxPanneau() {
  const e = $("fx"); fxTemps(); if (gl.couche === "places") return; const err = fx.erreur[gl.couche], d = fx[FX_URL[gl.couche][0]], haut = e.scrollTop, ici = gl.couche + (fx.page || "") + (fx.sel ? fx.sel.id || "" : "");
  if (!d) { e.innerHTML = `<h2>${{ detroits: "Les grandes routes maritimes", avions: "Les avions en vol", portefeuille: "Ton portefeuille dans le monde" }[gl.couche]}</h2><p>${err ? echapper(err) + ` <button class="fx-lien" data-x="reessayer">Réessayer</button>` : "La vigie prend sa longue-vue…"}</p>`; return; }
  e.innerHTML = gl.couche === "avions" ? fxAvions() : gl.couche === "portefeuille" ? fxPays() : fx.page === "choc" ? fxChoc() : fx.sel ? fxFicheDetroit(fx.sel) : fxListe(); e.scrollTop = fx.dernierPanneau === ici ? haut : 0; fx.dernierPanneau = ici; if (gl.couche === "detroits" && fx.sel) { fxCurseur(); fxExposees(fx.sel); } if (fx.page === "choc" && fx.choc && !fx.choc.erreur) fxChocAffiche();
}
const fxChoix = () => `<div class="ps-choix fx-ref"><span>Comparer à la moyenne</span>${Object.entries(FX_REF).map(([k, n]) => `<button data-ref="${k}" class="${fx.ref === k ? "on" : ""}">${n}</button>`).join("")}</div>`;
function fxListe() {
  const L = [...fx.d.lieux].sort((a, b) => (a.majeur ?? 99) - (b.majeur ?? 99) || b.normale - a.normale), grands = L.filter(l => l.majeur != null), pire = grands.filter(l => fxEcart(l) != null).sort((a, b) => fxEcart(a) - fxEcart(b))[0], e = fxEcart(pire), b = fx.d.brent, i = fx.sem, rep = i == null ? null : FX_REPERES.find(z => Math.abs(new Date(z[0]) - new Date(fx.d.semaines[i])) < 26 * 864e5);
  const titre = e < -.1 ? `${echapper(pire.nom)} : trafic en baisse de ${fr(-e * 100, 0)} %` : "Les grands détroits tournent normalement";
  const ligne = (l) => { const v = fxEcart(l); return `<button data-id="${l.id}"><span>${echapper(l.nom)}</span><b>${fxNb(fxSem(l))}</b><span>${fxNb(fxMoy(l))}</span><b class="${fxSigne(v)}">${fxPct(v)}</b></button>`; };
  return `<h2>${rep ? echapper(rep[1]) : titre}</h2>${i == null ? fx.d.alertes.map(a => `<button class="fx-alerte" ${a.id ? `data-id="${a.id}"` : `data-x="choc"`}>${echapper(a.texte)}</button>`).join("") : ""}<p>Passages de bateaux par jour, moyenne de la semaine au ${fxJour(fxDate())}${i == null ? "" : " " + fxDate().slice(0, 4)}, comparée à ${fx.ref === "an" ? "la dernière année" : "2023-2025"}.${!b ? "" : i == null ? ` Le Brent est à <b>${fr(b.dernier, 1)} $</b>, ${pctTxt(b.un_an, 0)} sur un an.` : b.serie[i] != null ? ` Le Brent était à <b>${fr(b.serie[i], 1)} $</b>.` : ""}</p><p><button class="fx-lien" data-x="choc">Et si le pétrole bougeait ? L'effet sur ton portefeuille</button></p>${fxChoix()}
    <div class="fx-table"><div class="ps-t"><span>Détroit</span><span>Semaine</span><span>Moyenne</span><span>Écart</span></div>${grands.map(ligne).join("")}<div class="ps-t"><span>Les autres</span></div>${L.filter(l => l.majeur == null).map(ligne).join("")}</div>
    <p class="fx-note">Anneau : trafic habituel. Disque : trafic de la semaine. Les navires en bleu sont un trafic estimé : un point pour environ ${RT_PAR_POINT} navires, placés sur les grandes routes d'après les passages mesurés, en accéléré. Ce ne sont pas des bateaux suivis un par un.${i != null && fxDate() < "2021-11" ? " À Malacca, le relevé bondit de 30 % en novembre 2021 : les chiffres d'avant se comparent mal à ceux d'aujourd'hui." : ""} Ces chiffres paraissent avec une à deux semaines de retard. Source : FMI et Oxford, PortWatch, via DataHub. Les bateaux qui coupent leur signal ne sont pas comptés.</p>`;
}
function fxFicheDetroit(l) {
  const b = fx.d.brent, en = fxEcart(l, "normale"), ea = fxEcart(l, "an"), cache = en != null && ea != null && Math.abs(en - ea) > .15;
  const cases = [["Dernier jour", fr(l.jour, 0), fxJour(fx.d.fin)], ["Semaine", fxNb(l.sept), "par jour"], ["Moyenne 1 an", fxNb(l.an), `écart <b class="${fxSigne(ea)}">${fxPct(ea)}</b>`], ["2023-2025", fxNb(l.normale), `écart <b class="${fxSigne(en)}">${fxPct(en)}</b>`]];
  const ep = l.petro_normale > .5 ? l.petro / l.petro_normale - 1 : null;
  return `<button class="fx-lien" data-x="retour">Tous les détroits</button><h2>${echapper(l.nom)}</h2>${l.role ? `<p>${echapper(l.role)}</p>` : ""}
    <div class="fx-cases">${cases.map(c => `<div><span class="ps-t">${c[0]}</span><b>${c[1]}</b><small>${c[2]}</small></div>`).join("")}</div>
    ${fxGraphe(l)}
    <p>${fxNb(l.petro)} pétroliers par jour, contre ${fxNb(l.petro_normale)} en 2023-2025${ep != null ? ` (<b class="${fxSigne(ep)}">${fxPct(ep)}</b>)` : ""}.${b ? ` Agitation du Brent sur 30 séances : ${fr(b.vol * 100, 0)} % par an, contre ${fr(b.vol_normale * 100, 0)} % en 2023-2025.` : ""}</p>
    ${cache ? `<p>Les deux moyennes diffèrent beaucoup : celle d'un an contient déjà le changement de trafic, celle de 2023-2025 montre la situation d'avant.</p>` : ""}
    <div id="fx-expo"></div>
    <p class="fx-note">Deux courbes côte à côte ne prouvent pas que l'une cause l'autre : le pétrole dépend aussi de la demande, des stocks et de l'OPEP. Source : FMI et Oxford, PortWatch, via DataHub ; Yahoo Finance.</p>`;
}
// Deux graphiques l'un sous l'autre, même axe du temps : jamais deux échelles sur un même dessin
const FX_G = { w: 440, g: 34, d: 8, h1: [16, 118], h2: [150, 222] };
function fxGraphe(l) {
  const S = fx.d.semaines, n = S.length, G = FX_G, X = (i) => G.g + i / (n - 1) * (G.w - G.g - G.d), b = fx.d.brent, rond = (m) => { const p = 10 ** Math.floor(Math.log10(m)), q = m / p; return (q <= 1 ? 1 : q <= 1.5 ? 1.5 : q <= 2 ? 2 : q <= 2.5 ? 2.5 : q <= 3 ? 3 : q <= 4 ? 4 : q <= 5 ? 5 : 10) * p; };
  const trace = (s, Y) => { let o = "", leve = true; s.forEach((v, i) => { if (v == null) { leve = true; return; } o += (leve ? "M" : "L") + X(i).toFixed(1) + " " + Y(v).toFixed(1); leve = false; }); return o; };
  const m1 = rond(Math.max(...l.serie, l.normale) || 1), Y1 = (v) => G.h1[1] - v / m1 * (G.h1[1] - G.h1[0]), ans = S.map((s, i) => [s.slice(0, 4), i]).filter(([a, i]) => i === 0 || S[i - 1].slice(0, 4) !== a);
  let o = `<text x="${G.g}" y="9" class="t">Bateaux par jour</text>`; [0, m1 / 2, m1].forEach(v => o += `<line class="gr" x1="${G.g}" x2="${G.w - G.d}" y1="${Y1(v)}" y2="${Y1(v)}"/><text x="${G.g - 5}" y="${Y1(v) + 3.5}" text-anchor="end">${fr(v, m1 < 5 ? 1 : 0)}</text>`);
  o += `<line class="moy" x1="${G.g}" x2="${G.w - G.d}" y1="${Y1(l.normale)}" y2="${Y1(l.normale)}"/><text x="${G.w - G.d}" y="9" text-anchor="end">tirets : moyenne 2023-2025</text><path class="a" d="${trace(l.serie, Y1)}"/>`;
  if (b) { const vals = b.serie.filter(v => v != null), lo = Math.floor(Math.min(...vals) / 20) * 20, hi = Math.ceil(Math.max(...vals) / 20) * 20, Y2 = (v) => G.h2[1] - (v - lo) / (hi - lo) * (G.h2[1] - G.h2[0]); fx.Y2 = Y2;
    o += `<text x="${G.g}" y="${G.h2[0] - 7}" class="t">Brent, dollars le baril</text>`; [lo, (lo + hi) / 2, hi].forEach(v => o += `<line class="gr" x1="${G.g}" x2="${G.w - G.d}" y1="${Y2(v)}" y2="${Y2(v)}"/><text x="${G.g - 5}" y="${Y2(v) + 3.5}" text-anchor="end">${fr(v, 0)}</text>`); o += `<path class="b" d="${trace(b.serie, Y2)}"/>`; }
  ans.forEach(([a, i]) => o += `<text x="${X(i)}" y="${b ? 238 : 134}">${a}</text>`); if (fx.sem != null) o += `<line class="sem" x1="${X(fx.sem)}" x2="${X(fx.sem)}" y1="${G.h1[0]}" y2="${b ? G.h2[1] : G.h1[1]}"/>`; fx.Y1 = Y1; fx.X = X;
  return `<div class="fx-graphe"><svg viewBox="0 0 ${G.w} ${b ? 242 : 138}" role="img" aria-label="Passages par jour depuis 2019, puis prix du Brent sur la même période">${o}<g id="fx-croix"></g></svg><div class="fx-lu" id="fx-lu"></div></div>`;
}
function fxCurseur() {
  const svg = $("fx").querySelector("svg"), l = fx.sel, S = fx.d.semaines, b = fx.d.brent, n = S.length; if (!svg) return;
  const lire = (i) => { $("fx-lu").innerHTML = `Semaine au ${new Date(S[i] + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })} : <b>${fxNb(l.serie[i])}</b> bateaux par jour${b && b.serie[i] != null ? `, Brent <b>${fr(b.serie[i], 1)} $</b>` : ""}`; };
  lire(fx.sem ?? n - 1); svg.onpointermove = (e) => { const r = svg.getBoundingClientRect(), u = (e.clientX - r.left) / r.width * FX_G.w, i = Math.max(0, Math.min(n - 1, Math.round((u - FX_G.g) / (FX_G.w - FX_G.g - FX_G.d) * (n - 1)))), px = fx.X(i); lire(i); $("fx-croix").innerHTML = `<line class="cr" x1="${px}" x2="${px}" y1="${FX_G.h1[0]}" y2="${b ? FX_G.h2[1] : FX_G.h1[1]}"/><circle class="a" cx="${px}" cy="${fx.Y1(l.serie[i])}" r="3.4"/>${b && b.serie[i] != null ? `<circle class="b" cx="${px}" cy="${fx.Y2(b.serie[i])}" r="3.4"/>` : ""}`; };
  svg.onpointerleave = () => { $("fx-croix").innerHTML = ""; lire(fx.sem ?? n - 1); };
}
function fxAvions() {
  const a = fx.a, C = a.compagnies.map((c, i) => ({ ...c, i })).sort((p, q) => q.n - p.n), h = new Date(a.heure * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }), v = fx.vol, c = v && a.compagnies[v[7]];
  return `<h2>${fr(a.vols.length, 0)} avions en vol</h2><p>Relevé de ${h}${a.ancien ? ", OpenSky ne répond plus depuis" : ""}. Entre deux relevés, leur position est estimée d'après le cap et la vitesse.</p>
    ${v ? `<div class="fx-cases trois"><div><span class="ps-t">${echapper(v[5] || "Avion")}</span><b>${fr(v[2], 0)} m</b><small>altitude</small></div><div><span class="ps-t">Vitesse</span><b>${fr(v[3] * 3.6, 0)}</b><small>km/h</small></div><div><span class="ps-t">Compagnie</span><b class="mot">${c ? echapper(c.nom) : "Non suivie"}</b><small>${echapper(v[6])}</small></div></div>` : ""}
    <div class="fx-table avions"><div class="ps-t"><span>Compagnies cotées</span><span>En vol</span><span></span></div>${C.map(z => `<div class="${fx.cie === z.i ? "on" : ""}"><button data-cie="${z.i}" title="Montrer ses avions"><span>${echapper(z.nom)}</span><i style="--l:${C[0].n ? z.n / C[0].n * 100 : 0}%"></i><b>${fr(z.n, 0)}</b></button><button class="fx-lien" data-an="${z.i}">Analyser</button></div>`).join("")}</div>
    <p class="fx-note">Avions vus par les récepteurs bénévoles d'OpenSky : l'Europe et les États-Unis sont bien couverts, les océans, l'Afrique et l'Asie beaucoup moins. Les comptes ne se comparent donc pas d'un continent à l'autre.</p>`;
}

// ---------- Remonter le temps
function fxArret() { clearInterval(fx.joue); fx.joue = 0; }
function fxTemps() {
  const z = $("fx-temps"), vu = gl.couche === "detroits" && !!fx.d && !gl.ville; z.hidden = !vu; if (!vu) return; const S = fx.d.semaines, n = S.length - 1, i = fx.sem ?? n;
  if (!z.dataset.n) { z.dataset.n = n; z.innerHTML = `<button id="fx-lire"></button><div><input type="range" id="fx-date" min="0" max="${n}" step="1" aria-label="Semaine affichée sur le globe"><div class="fx-marques">${FX_REPERES.map(([d, t]) => { const k = S.findIndex(s => s >= d); return k < 0 ? "" : `<button data-k="${k}" style="left:${k / n * 100}%" title="${echapper(t)}" aria-label="${echapper(t)}"></button>`; }).join("")}</div></div><output id="fx-quand"></output><small>Points bleus : trafic estimé, pas de vrais bateaux suivis</small>`;
    $("fx-date").oninput = (e) => { fxArret(); fxAller(+e.target.value); }; $("fx-lire").onclick = fxJouer; z.querySelector(".fx-marques").onclick = (e) => { const b = e.target.closest("button"); if (b) { fxArret(); fxAller(+b.dataset.k); } }; }
  $("fx-date").value = i; $("fx-lire").textContent = fx.joue ? "Pause" : "Depuis 2019"; $("fx-quand").textContent = new Date(S[i] + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}
function fxAller(i) { const n = fx.d.semaines.length - 1; fx.sem = i >= n ? null : i; fxPanneau(); gl.sale = true; }
function fxJouer() { if (fx.joue) { fxArret(); return fxTemps(); } const n = fx.d.semaines.length - 1; let i = fx.sem ?? 0; fx.joue = setInterval(() => { if (gl.couche !== "detroits" || gl.ville || !$("globe").offsetParent) return fxArret(); if (++i >= n) fxArret(); fxAller(i); }, 90); fxAller(i); }

// ---------- Choc pétrole sur le portefeuille
async function ouvrirChoc() {
  fx.page = "choc"; fx.sel = null; fx.choc = null; fxPanneau(); const r = await fetch("/api/positions/choc").then(z => z.json()).catch(() => ({ erreur: "Calcul indisponible (connexion internet ?)." }));
  fx.choc = r; if (fx.page === "choc" && gl.couche === "detroits") fxPanneau();
}
const fxEuros = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fr(Math.abs(v), 0) + " €";
function fxChocCalcul() { const k = fx.pct / 100, L = fx.choc.lignes.map(l => ({ ...l, v: l.net ? Math.max(-.99, l.petrole * k) : 0 })); return { L, e: d3.sum(L, l => l.v * l.montant) }; }
function fxChoc() {
  const c = fx.choc, tete = `<button class="fx-lien" data-x="retour">Tous les détroits</button><h2>Et si le pétrole bougeait ?</h2>`;
  if (!c) return tete + "<p>Calcul des liens entre tes actions et le Brent, sur cinq ans…</p>"; if (c.erreur) return tete + `<p>${echapper(c.erreur)} <button class="fx-lien" data-x="choc">Réessayer</button></p>`;
  const { L } = fxChocCalcul(), sans = L.filter(l => l.petrole != null && !l.net), abs = L.filter(l => l.petrole == null);
  return `${tete}${c.exemple ? "<p>Ton portefeuille est vide : voici un exemple. Ajoute tes actions et leurs montants dans Mes placements.</p>" : ""}
    <label class="rq-curseur">Le Brent varie de <output id="fx-o-choc"></output><input type="range" id="fx-choc" min="-50" max="50" step="5" value="${fx.pct}"></label><div id="fx-choc-r" aria-live="polite"></div>
    ${sans.length ? `<p>Pas de lien net avec le pétrole : ${sans.map(l => echapper(l.nom)).join(", ")}.</p>` : ""}${abs.length ? `<p>Pas assez d'historique, ou cours indisponibles : ${abs.map(l => echapper(l.nom)).join(", ")}.</p>` : ""}
    <p class="fx-note">Mesuré sur les variations hebdomadaires des cinq dernières années, à marché inchangé : c'est l'effet propre au pétrole. Un lien trop flou compte pour zéro. Le passé ne garantit pas la suite, surtout pour un choc plus violent que ceux déjà vus. Pour ajouter une baisse des marchés ou du dollar : page Risque.</p>`;
}
function fxChocAffiche() {
  if (!$("fx-choc")) return; const { L, e } = fxChocCalcul(), t = fx.choc.total, N = L.filter(l => l.net).sort((a, b) => a.v * a.montant - b.v * b.montant), mx = Math.max(...N.map(l => Math.abs(l.v * l.montant)), 1);
  $("fx-o-choc").textContent = pctTxt(fx.pct / 100, 0); $("fx-choc-r").innerHTML = `<p class="rq-total ${Math.abs(e) < .5 ? "" : sens(e)}">${pctTxt(e / t)} <span>${fxEuros(e)}</span></p>${N.length ? `<div class="fx-table choc"><div class="ps-t"><span>Tes lignes liées au pétrole</span><span></span><span>Action</span><span>Effet</span></div>${N.map(l => `<button data-t="${echapper(l.ticker)}"><span>${echapper(l.nom)}</span><i class="${l.v < 0 ? "perte" : ""}" style="--l:${Math.abs(l.v * l.montant) / mx * 100}%"></i><b>${pctTxt(l.v)}</b><b>${fxEuros(l.v * l.montant)}</b></button>`).join("")}</div>` : "<p>Aucune de tes lignes n'a de lien net avec le pétrole.</p>"}`;
}

// ---------- Les actions concernées par un détroit
async function fxExposees(l) {
  if (!fx.expo.has(l.id)) { $("fx-expo").innerHTML = "<p>Recherche des actions concernées…</p>"; const r = await fetch("/api/positions/detroit?id=" + l.id).then(z => z.json()).catch(() => ({ erreur: 1 })); if (!r.erreur) fx.expo.set(l.id, r); if (fx.sel !== l || !$("fx-expo")) return; if (r.erreur) { $("fx-expo").innerHTML = "<p>Actions concernées : cours indisponibles pour le moment.</p>"; return; } }
  const r = fx.expo.get(l.id), G = r.groupes.filter(g => g.actions.length); if (!G.length) { $("fx-expo").innerHTML = ""; return; }
  $("fx-expo").innerHTML = `<div class="fx-table expo"><div class="ps-t"><span>${r.choisi ? "Les actions concernées" : "Ce qui passe le plus ici"}</span><span>Si le Brent prend 10 %</span><span>Sur un an</span></div>${G.map(g => `<p><b>${g.nom}.</b> ${g.texte}</p>${g.actions.map(a => `<button data-t="${echapper(a.ticker)}"><span>${echapper(a.nom)}${a.chez_toi ? " <em>dans ton portefeuille</em>" : ""}</span><b class="${a.net ? sens(a.petrole) : ""}">${a.net ? pctTxt(a.petrole / 10) : "pas net"}</b><span>${a.un_an == null ? "—" : pctTxt(a.un_an, 0)}</span></button>`).join("")}`).join("")}</div>
    <p class="fx-note">Le choix des métiers est un jugement, pas une mesure. Le lien au Brent, lui, est mesuré sur cinq ans, à marché inchangé. Ce n'est pas un conseil d'achat.</p>`;
}

// ---------- Le portefeuille par pays
function fxPays() {
  const p = fx.p, L = p.pays, un = L[0]; if (!un) return `<h2>Ton portefeuille dans le monde</h2><p>Aucune ligne n'a pu être placée. ${p.hors.map(h => `${echapper(h.nom)} (${h.raison})`).join(", ")}</p>`;
  const N = d3.sum(L, l => l.lignes.length), eur = (p.monnaies.find(m => m[0] === "EUR") || [0, 0])[1], M = p.monnaies.map(([d, v]) => `${d === "EUR" ? "euro" : d === "USD" ? "dollar" : d} ${fr(v * 100, 0)} %`).join(", ");
  return `<h2>${un.poids >= .5 ? `${fr(un.poids * 100, 0)} % de ton argent dans un seul pays` : `${L.length} pays, le premier pèse ${fr(un.poids * 100, 0)} %`}</h2>${p.exemple ? "<p>Ton portefeuille est vide : voici un exemple. Ajoute tes actions et leurs montants dans Mes placements.</p>" : ""}
    <p>${un.poids >= .5 ? `Une mauvaise nouvelle propre à ce pays (${echapper(un.pays)}) toucherait la moitié du portefeuille ou plus.` : "Aucun pays ne dépasse la moitié du portefeuille."} Monnaies : ${M}.${eur < .995 ? " La part hors euro bouge aussi avec les taux de change." : ""}</p>
    <div class="fx-table pays"><div class="ps-t"><span>Pays du siège</span><span></span><span>Poids</span></div>${L.map((l, i) => `<button data-pays="${i}" class="${fx.sel === l ? "on" : ""}"><span>${echapper(l.pays)}</span><i style="--l:${l.poids / un.poids * 100}%"></i><b>${fr(l.poids * 100, 0)} %</b></button>${fx.sel === l || N <= 12 ? l.lignes.map(z => `<button data-t="${echapper(z.ticker)}" class="sous"><span>${echapper(z.nom)}</span><i></i><span>${fr(z.poids * 100, 0)} %</span></button>`).join("") : ""}`).join("")}</div>
    ${p.hors.length ? `<p>Non placés : ${p.hors.map(h => `${echapper(h.nom)} (${h.raison}, ${fr(h.poids * 100, 0)} %)`).join(", ")}.</p>` : ""}
    <p class="fx-note">Le pays est celui du siège, d'après Yahoo Finance. Une entreprise peut vendre surtout ailleurs : LVMH est française, mais réalise la plus grande partie de ses ventes hors de France.</p>`;
}
const fxOuvrir = (t) => { const l = [...(fx.p ? fx.p.pays.flatMap(z => z.lignes) : []), ...(fx.choc && fx.choc.lignes || []), ...[...fx.expo.values()].flatMap(z => z.groupes.flatMap(g => g.actions))].find(z => z.ticker === t); lancerAnalyse({ ticker: t, nom: l ? l.nom : t, place: l && l.place || "" }); };

// ---------- À l'ouverture : ce qui vient de changer en mer ou sur le pétrole, une seule fois par événement
async function guetterMer() {
  if (!halo.actif) return; const l = await fetch("/api/flux/alertes").then(r => r.json()).catch(() => []); if (!Array.isArray(l) || !halo.actif) return;
  let vues; try { vues = JSON.parse(localStorage.getItem("alertes-mer") || "[]"); } catch { vues = []; } const neuves = l.filter(a => !vues.includes(a.cle)); if (!neuves.length) return;
  localStorage.setItem("alertes-mer", JSON.stringify([...vues, ...neuves.map(a => a.cle)].slice(-60))); const a = neuves[0];
  allumerHalo({ titre: a.texte, source: "Vigie", action: async () => { allerAccueil(); scrollTo(0, 0); gl.vue = "globe"; remonter(); await choisirCouche("detroits"); ongletsGlobe(); if (a.id && fx.d) ouvrirDetroit(fx.d.lieux.find(z => z.id === a.id)); } }, neuves.length - 1);
}
setTimeout(guetterMer, 9000); setInterval(guetterMer, 3 * 36e5);

(function brancherFlux() {
  const e = $("fx");
  e.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; const s = b.dataset;
    if (s.ref) { fx.ref = s.ref; fxPanneau(); gl.sale = true; } else if (s.id) ouvrirDetroit(fx.d.lieux.find(l => l.id === +s.id)); else if (s.x === "retour") ouvrirDetroit(null); else if (s.x === "choc") { fxArret(); ouvrirChoc(); } else if (s.t) fxOuvrir(s.t); else if (s.pays) { const l = fx.p.pays[+s.pays]; fx.sel = fx.sel === l ? null : l; if (fx.sel) glVers(l.pos[0], l.pos[1], Math.max(1.6, gl.k)); fxPanneau(); gl.sale = true; } else if (s.x === "reessayer") choisirCouche(gl.couche);
    else if (s.cie) { fx.cie = fx.cie === +s.cie ? -1 : +s.cie; fx.vol = null; fxPanneau(); gl.sale = true; } else if (s.an) { const c = fx.a.compagnies[+s.an]; lancerAnalyse({ ticker: c.ticker, nom: c.nom, place: c.place }); } });
  e.addEventListener("pointerover", (ev) => { const b = ev.target.closest("[data-id]"); const l = b ? fx.d.lieux.find(z => z.id === +b.dataset.id) : null; if (gl.couche === "detroits" && l !== fx.survol) { fx.survol = l; gl.sale = true; } });
  e.addEventListener("input", (ev) => { if (ev.target.id === "fx-choc") { fx.pct = +ev.target.value; fxChocAffiche(); } });
  e.addEventListener("pointerleave", () => { if (gl.couche === "detroits") { fx.survol = null; gl.sale = true; } });
  $("gl-plus").onclick = () => glZoom(1.6); $("gl-moins").onclick = () => glZoom(1 / 1.6);
  $("globe").addEventListener("wheel", (ev) => { if (!ev.ctrlKey && !ev.metaKey || gl.vue === "reseau") return; ev.preventDefault(); gl.vise = null; gl.k = Math.max(1, Math.min(9, gl.k * Math.exp(-ev.deltaY * .012))); gl.touche = Date.now(); gl.sale = true; }, { passive: false });
  addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !gl.ville && $("globe").offsetParent && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { if (fx.page || fx.sel && gl.couche === "detroits") ouvrirDetroit(null); else if (fx.sel) { fx.sel = null; fxPanneau(); gl.vise = { rot: null, k: 1 }; } else if (fx.vol) { fx.vol = null; fxPanneau(); gl.vise = { rot: null, k: 1 }; } else if (gl.k > 1) gl.vise = { rot: null, k: 1 }; } });
})();

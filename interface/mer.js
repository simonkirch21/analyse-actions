// =====================================================================
// LA MER DU RISQUE : la hauteur des vagues suit la volatilité réelle du portefeuille, sur 21 séances. On remonte le temps, ou on choisit une crise.
// =====================================================================
(() => {
  const { MAT, Maille, m4, suite, projeter, CALME } = Atelier, me = { r: null, i: 0, but: .1, amp: .1, t: 0 }, ONDES = [[.98, .20, 5.6, .46], [.72, -.69, 3.7, .27], [.91, .42, 2.3, .15], [.35, .94, 1.55, .075], [.80, -.60, .98, .04]];      // direction, longueur, part de la hauteur
  // même formule pour l'eau (carte graphique) et pour le bateau (ici)
  const houle = (x, z, t, a) => { let y = 0, nx = 0, nz = 0; for (const [dx, dz, l, p] of ONDES) { const k = 6.28319 / l, f = k * (dx * x + dz * z) - Math.sqrt(9.8 * k) * t * .42, h = p * a; y += h * Math.sin(f); nx -= h * k * dx * Math.cos(f); nz -= h * k * dz * Math.cos(f); } return [y, nx, nz]; };
  const VS = `#version 300 es
layout(location=0) in vec2 q;uniform mat4 PV;uniform float t,a;uniform vec4 o[5];out vec3 P,N;out float creux;invariant gl_Position;
void main(){vec3 p=vec3(q.x,0.,q.y);vec2 s=vec2(0);float ec=0.;for(int i=0;i<5;i++){float k=6.28319/o[i].z,f=k*dot(o[i].xy,q)-sqrt(9.8*k)*t*.42,h=o[i].w*a;p.y+=h*sin(f);s+=h*k*o[i].xy*cos(f);ec+=h*k*sin(f);}P=p;N=normalize(vec3(-s.x,1.,-s.y));creux=ec;gl_Position=PV*vec4(p,1.);}`;
  const FS = `#version 300 es
precision highp float;in vec3 P,N;in float creux;out vec4 S;uniform vec3 oeil,bateau;uniform float t,a,clair,grain;uniform vec2 cap;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float br(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
vec3 ciel(vec3 d){float h=max(d.y,0.);vec3 n=mix(vec3(.050,.085,.100),vec3(.010,.022,.030),pow(h,.45));float l=pow(max(dot(d,normalize(vec3(-.62,.42,-.55))),0.),7.);n+=vec3(.62,.60,.50)*l*.62+vec3(.05,.12,.14)*exp(-h*7.);vec3 j=mix(vec3(.80,.88,.89),vec3(.47,.66,.73),pow(h,.5));j+=vec3(.5,.42,.28)*l*.5;return mix(n,j,clair);}
void main(){float d=length(oeil-P);vec2 u=P.xz*3.1;float e=.06,v=1./(1.+d*.12);vec2 g=vec2(0);for(int i=0;i<3;i++){float s=pow(2.1,float(i));vec2 w=u*s+vec2(t*.55,-t*.32)*(1.+float(i)*.35);float b=br(w);g+=vec2(br(w+vec2(e,0))-b,br(w+vec2(0,e))-b)/e*(.5/s);}
 vec3 n=normalize(N+vec3(-g.x,0.,-g.y)*grain*v),V=normalize(oeil-P);float f=.02+.98*pow(1.-max(dot(n,V),0.),5.);vec3 R=reflect(-V,n);R.y=abs(R.y);
 vec3 fond=mix(mix(vec3(.006,.024,.032),vec3(.030,.120,.130),smoothstep(-.7,1.1,P.y/(a+.05))),mix(vec3(.10,.27,.33),vec3(.30,.56,.60),smoothstep(-.7,1.1,P.y/(a+.05))),clair);
 vec3 c=mix(fond,ciel(R),f)+vec3(1.,.90,.68)*pow(max(dot(R,normalize(vec3(-.62,.36,-.60))),0.),mix(240.,60.,smoothstep(.1,.8,a)))*1.1;
 // écume : là où la vague est la plus cambrée, et le long de la coque
 float m=br(P.xz*5.+t*.12)*.55+br(P.xz*13.-t*.2)*.45,ec=smoothstep(.42,.92,creux*1.15+(m-.5)*.75)*smoothstep(.16,.42,a);vec2 q=P.xz-bateau.xz;q=vec2(dot(q,cap),dot(q,vec2(-cap.y,cap.x)));float co=length(q/vec2(1.18,.46));ec=max(ec,(1.-smoothstep(.9,1.34,co))*smoothstep(.40,.75,m)*.75);
 c*=1.-.45*(1.-smoothstep(.7,1.7,co));c=mix(c,mix(vec3(.62,.72,.72),vec3(.97),clair),ec*.85);
 c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),vec3(1./2.2));float al=1.-smoothstep(13.,25.,d);S=vec4(c*al,al);}`;
  function eau(M) {      // grille plus serrée près du bateau
    const g = M.g, n = 230, d = [], pas = (i) => { const s = i / n * 2 - 1; return Math.sign(s) * (Math.abs(s) * 6 + Math.pow(Math.abs(s), 3) * 17); }, I = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) d.push(pas(i), pas(j)); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1; I.push(a, c, b, b, c, c + 1); }
    me.vao = g.createVertexArray(); g.bindVertexArray(me.vao); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array(d), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint32Array(I), g.STATIC_DRAW); g.bindVertexArray(null); me.n = I.length; me.prog = M.programme(VS, FS);
  }
  function bateau(M) {
    const m = new Maille(), N = 54, L = 1.9, E = MAT.email, LA = MAT.laiton, B = MAT.blanc, demi = (t) => .33 * Math.pow(Math.sin(Math.PI * Math.min(1, .30 + t * .70)), .62) * (t > .97 ? 1 - (t - .97) * 20 : 1), livet = (t) => .30 + .26 * t * t * t + .05 * (1 - t) * (1 - t), quille = (t) => -.20 + .16 * Math.pow(t, 6), X = (t) => (t - .47) * L;
    const sec = (t, s) => { const b = Math.max(0, demi(t)), q = quille(t), h = livet(t); return [[X(t), q, 0], [X(t), q + .06, s * b * .55], [X(t), .06, s * b * .93], [X(t), h, s * b * 1.04]]; };
    for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N; [-1, 1].forEach(s => { const A = sec(a, s), C = sec(b, s); for (let k = 0; k < 3; k++) m.quad(A[k], C[k], C[k + 1], A[k + 1], E); m.poutre(A[3], C[3], .028, LA, [0, 1, 0]); }); const h = livet(a) - .07, h2 = livet(b) - .07; m.quad([X(a), h, -demi(a)], [X(a), h, demi(a)], [X(b), h2, demi(b)], [X(b), h2, -demi(b)], MAT.pierre); }
    const T0 = sec(0, 1), T1 = sec(0, -1); for (let k = 0; k < 3; k++) m.quad(T0[k], T0[k + 1], T1[k + 1], T1[k], E);
    m.boite(-.34, .24, 0, .56, .30, .36, B); m.boite(-.34, .54, 0, .64, .025, .44, E); m.boite(-.28, .565, 0, .30, .20, .28, B); m.boite(-.28, .765, 0, .37, .022, .34, E);
    [-1, 1].forEach(s => { [-.50, -.34, -.18].forEach(x => m.revol(0, 0, [[0, 0]], 3, B) && m.boite(x, .36, s * .181, .085, .085, .004, MAT.ecran)); });
    m.boite(-.127, .62, 0, .006, .09, .20, MAT.ecran); m.revol(-.52, 0, [[.055, .56], [.05, .80], [.06, .80], [.06, .83], [0, .83]], 20, LA);
    m.revol(.22, 0, [[.026, .22], [.014, 1.62], [0, 1.64]], 14, LA); m.revol(.22, 0, [[.03, 1.16], [.085, 1.19], [.095, 1.32], [.085, 1.32], [.075, 1.2], [.02, 1.2]], 22, LA);      // le nid-de-pie : la vigie
    [[-1, -.62], [1, -.62]].forEach(([s, x]) => m.poutre([.22, 1.55, 0], [x, .34, s * .25], .006, LA)); m.poutre([.22, 1.55, 0], [X(.985), livet(.985), 0], .006, LA); m.poutre([.22, .62, 0], [.82, .92, 0], .016, LA);
    for (let i = 0; i < 5; i++) [-1, 1].forEach(s => { const t = .58 + i * .085; m.boite(X(t), livet(t), s * demi(t) * .98, .01, .11, .01, LA); });
    me.bateau = M.charger(m); const f = new Maille().revol(0, 0, [[0, -.025], [.022, -.01], [.022, .015], [0, .03]], 14, MAT.ecran); me.feu = M.charger(f, false);
  }
  const force = (v) => Math.max(.035, Math.min(1.12, Math.pow(v, 1.18) * 1.75));
  function image(M, h, dt, e) {
    if (!me.r) return; if (!me.vao) { eau(M); bateau(M); }
    const [W, H] = M.taille(1.5), et = W < 760, cal = CALME.matches; me.amp += (me.but - me.amp) * (cal ? 1 : 1 - Math.exp(-dt / 900)); if (!cal) me.t += dt / 1000 * 1.5; const cle = [W, H, me.amp.toFixed(4), document.documentElement.dataset.theme].join(); if (cal && cle === me.vu) return; me.vu = cle;
    const a = me.amp, t = me.t, x = 0, z = 0, A = -.52, cap = [Math.cos(A), -Math.sin(A)], av = houle(x + cap[0] * .7, z + cap[1] * .7, t, a)[0], ar = houle(x - cap[0] * .7, z - cap[1] * .7, t, a)[0], ba = houle(x - cap[1] * .28, z + cap[0] * .28, t, a)[0], tr = houle(x + cap[1] * .28, z - cap[0] * .28, t, a)[0], y = (av + ar + ba + tr) / 4;
    const Tb = suite(m4.depl(x, y + .02, z), m4.ry(A), m4.rz(Math.atan2(av - ar, 1.4) * .9), m4.rx(-Math.atan2(ba - tr, .56) * .55)), v = { oeil: [e.sx * 1.4, 1.62 + a * .35 - e.sy * .7, et ? 7.4 : 5.9], cible: [0, .52 + y * .35, 0], fov: .56, dx: et ? 0 : .34, dy: et ? -.12 : -.20, centreOmbre: [0, .6, 0], rayonOmbre: 1.7 };
    v.avant = (PV, clair) => { const g = M.g, u = me.prog.u; g.disable(g.BLEND); g.useProgram(me.prog.p); g.uniformMatrix4fv(u.PV, false, PV); g.uniform1f(u.t, t); g.uniform1f(u.a, a); g.uniform4fv(u.o, new Float32Array(ONDES.flat())); g.uniform3fv(u.oeil, v.oeil); g.uniform3fv(u.bateau, [x, y, z]); g.uniform2fv(u.cap, cap); g.uniform1f(u.clair, clair); g.uniform1f(u.grain, .10 + Math.min(.32, a * .5)); g.bindVertexArray(me.vao); g.drawElements(g.TRIANGLES, me.n, g.UNSIGNED_INT, 0); g.bindVertexArray(null); };
    M.dessiner([{ o: me.bateau, M: Tb, teinte: [.50, .36, .22], varc: [1, .62, .26] }, { o: me.feu, M: suite(Tb, m4.depl(.22, 1.40, .1)), varc: [1, .8, .45], ombre: false }], v);
  }
  // ---------------------------------------------------------------- Le temps : volatilité glissante et crises
  const jour = (d) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  function glissante(r, n = 21) { const v = new Array(r.length).fill(null); let s = 0, s2 = 0; r.forEach((x, i) => { s += x; s2 += x * x; if (i >= n) { s -= r[i - n]; s2 -= r[i - n] ** 2; } if (i >= n - 1) v[i] = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2) * 252); }); return v; }
  function aller(i) {
    const D = me.r.serie.dates, n = D.length - 1; i = me.i = Math.max(20, Math.min(n, i)); const v = me.v[i], m = etatMer(v), auj = i === n, c = me.crises.find(c => D[i] >= c.debut && D[i] <= c.fin); me.but = force(v); if (CALME.matches) me.amp = me.but;
    const q = (s) => me.z.querySelector(s); q(".me-etat").textContent = `Mer ${m[1]}`; q(".s3-nb").textContent = `${fr(v * 100, 0)} %`; q(".me-date").textContent = auj ? `Aujourd'hui, au ${jour(D[i])}` : jour(D[i]);
    q(".me-dit").innerHTML = c ? `<b>${echapper(c.nom)}.</b> Entre le ${jour(c.debut)} et le ${jour(c.fin)}, ces mêmes placements ${c.perte < 0 ? `auraient perdu <b class="baisse">${fr(-c.perte * 100, 0)} %</b>` : `auraient gagné <b class="hausse">${fr(c.perte * 100, 0)} %</b>`}.` : `D'une séance à l'autre, ces placements bougent d'environ <b>${fr(v / Math.sqrt(252) * 100, 1)} %</b>, en hausse ou en baisse.${auj ? "" : ` Aujourd'hui : ${fr(me.v[n] * 100, 0)} %.`}`;
    const p = (i - 20) / (n - 20) * 100; q(".me-ici").style.left = p + "%"; const cu = q("input"); cu.value = i; cu.setAttribute("aria-valuetext", `${jour(D[i])}, mer ${m[1]}, volatilité ${fr(v * 100, 0)} %`); me.z.querySelectorAll("[data-c]").forEach(b => { const on = b.dataset.c === "auj" ? auj : c && me.crises[+b.dataset.c] === c; b.classList.toggle("on", !!on); b.setAttribute("aria-pressed", !!on); });
  }
  function mer(r, z) {
    me.r = r; const D = r.serie.dates, n = D.length - 1; if (n < 60) { z.hidden = true; return; } z.hidden = false; me.v = glissante(r.serie.r); me.crises = r.stress;
    const V = me.v.slice(20), hi = Math.max(...V), W = 1000, H = 64, pas = Math.max(1, Math.floor(V.length / 700)), pts = []; for (let k = 0; k < V.length; k += pas) pts.push(`${(k / (V.length - 1) * W).toFixed(1)},${(H - 2 - Math.max(...V.slice(k, k + pas)) / hi * (H - 8)).toFixed(1)}`);
    const pos = (d) => { let i = D.findIndex(x => x >= d); return i < 0 ? n : i; }, pic = (c) => { const a = Math.max(20, pos(c.debut)), b = pos(c.fin); let m = b; for (let i = a; i <= b; i++) if (me.v[i] > me.v[m]) m = i; return m; }, dedans = (c) => D[20] <= c.fin && c.debut >= D[0], an = (d) => d.slice(0, 4), ans = []; for (let y = +an(D[20]) + 1; y <= +an(D[n]); y++) ans.push(y); const saut = Math.ceil(ans.length / 9);
    z.innerHTML = `<div class="s3 me"><div class="me-texte"><h3 class="me-etat"></h3><span class="s3-nb"></span><p class="me-date"></p><p class="me-dit"></p></div>
      <div class="me-bas"><div class="me-crises" role="group" aria-label="Choisir une période"><button data-c="auj">Aujourd'hui</button>${me.crises.map((c, i) => `<button data-c="${i}" ${dedans(c) ? "" : `disabled title="Ces placements n'ont pas tous assez d'historique pour cette période"`}>${echapper(c.nom.replace("Faillite de Lehman Brothers", "Lehman Brothers, 2008").replace("Krach du Covid", "Covid, 2020").replace(/^Dette de la zone euro$/, "Zone euro, 2011").replace("Hausse des taux de 2022", "Hausse des taux, 2022"))}</button>`).join("")}</div>
      <div class="me-temps"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="M0,${H}L${pts.join("L")}L${W},${H}Z"/><polyline points="${pts.join(" ")}"/></svg><i class="me-ici"></i><input type="range" min="20" max="${n}" step="1" aria-label="Remonter le temps"></div>
      <div class="me-ans" aria-hidden="true">${ans.filter((_, i) => i % saut === 0).map(y => `<span style="left:${((pos(y + "-01-01") - 20) / (n - 20) * 100).toFixed(2)}%">${y}</span>`).join("")}</div></div></div>
      <p class="note-a">Hauteur des vagues : volatilité des 21 dernières séances, ramenée à un an, avec les placements dans leurs proportions d'aujourd'hui. Fais glisser le curseur pour remonter le temps.</p>`;
    me.z = z.querySelector(".me"); me.z.querySelector("input").addEventListener("input", (e) => aller(+e.target.value)); me.z.querySelector(".me-crises").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) aller(b.dataset.c === "auj" ? n : pic(me.crises[+b.dataset.c])); });
    aller(n); me.amp = me.but; S3.poser("mer", me.z, image);
  }
  const avant = afficherRisque; window.afficherRisque = afficherRisque = function (r) { avant(r); const z = document.createElement("div"); z.id = "rq-mer"; $("rq-contenu").prepend(z); if (r.source === "exemple") z.dataset.exemple = 1; mer(r, z); };
})();

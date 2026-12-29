// =====================================================================
// IDENTITÉ : la vigie en mer. Pavillons, état de la mer, bulletin de veille, rose des vents.
// Tout est tiré de vraies données : la mer est la volatilité, le vent la part des places en hausse.
// =====================================================================

// Échelle propre à l'application, inspirée des noms de l'échelle de Douglas
const MER = [[.10, "calme", 1], [.15, "belle", 2], [.20, "peu agitée", 3], [.28, "agitée", 5], [.40, "forte", 7], [.60, "très forte", 9], [9, "grosse", 11]];
const etatMer = (v) => MER.find(m => v < m[0]) || MER[6];
const vague = (a, l = 44, h = 16) => { let d = ""; for (let i = 0; i <= 44; i++) d += `${i ? "L" : "M"}${(i / 44 * l).toFixed(1)},${(h / 2 + Math.sin(i / 44 * 4 * Math.PI) * a * h / 26).toFixed(1)}`; return `<svg class="vague" viewBox="0 0 ${l} ${h}" width="${l}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`; };
const puceMer = (v) => { const m = etatMer(v); return `<span class="mer m${m[2]}" title="Volatilité actuelle : ${fr(v * 100, 0)} % par an. Échelle : calme sous 10 %, belle sous 15 %, peu agitée sous 20 %, agitée sous 28 %, forte sous 40 %, très forte sous 60 %, puis grosse.">${vague(m[2])}Mer ${m[1]}</span>`; };

function heureDeQuart() {
  const d = new Date(), h = d.getHours(), q = h < 4 ? "Quart de minuit à 4 h" : h < 8 ? "Quart de 4 h à 8 h" : h < 12 ? "Quart de 8 h à midi" : h < 16 ? "Quart de midi à 16 h" : h < 20 ? "Quart de 16 h à 20 h" : "Quart de 20 h à minuit";
  $("bu-quart").textContent = `Bulletin de veille. ${q}, ${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ")}.`;
}
heureDeQuart(); setInterval(heureDeQuart, 20000);

const bu = { d: null };
function bulletin(d) {
  bu.d = d; const P = d.places.filter(p => p.vol != null); if (!P.length) return;
  const tri = [...P].sort((a, b) => a.vol - b.vol), med = tri[Math.floor(tri.length / 2)].vol, hausse = P.filter(p => p.var > 0).length, part = hausse / P.length, ouvertes = P.filter(p => p.ouvert);
  const vent = part >= .7 ? "vent portant" : part >= .55 ? "petite brise portante" : part >= .45 ? "vent variable" : part >= .3 ? "vent contraire" : "vent debout";
  $("bu-titre").textContent = `Mer ${etatMer(med)[1]} sur les marchés, ${vent}`;
  const calme = tri[0], fort = tri[tri.length - 1];
  $("bu-corps").innerHTML = `${hausse} places sur ${P.length} ont fini leur dernière séance en hausse. Le plus gros temps est à <b>${echapper(fort.ville)}</b> (mer ${etatMer(fort.vol)[1]}, ${fr(fort.vol * 100, 0)} % de volatilité), l'eau la plus calme à <b>${echapper(calme.ville)}</b> (${fr(calme.vol * 100, 0)} %). ` +
    (ouvertes.length ? `Feux allumés : ${ouvertes.slice(0, 5).map(p => echapper(p.ville)).join(", ")}${ouvertes.length > 5 ? ` et ${ouvertes.length - 5} autres` : ""}.` : "Tous les feux sont éteints : aucune Bourse n'est ouverte.");
  $("bu-legende").textContent = "Hauteur des vagues : volatilité sur 20 séances, même échelle pour toutes les places. Le bulletin décrit ce qui s'est passé, il ne prévoit rien.";
  dessinerHoule();
}
// Une vague par place, empilées de l'est vers l'ouest (graphique en crêtes)
function dessinerHoule(survol = null) {
  const svg = $("bu-houle"), H = bu.d && bu.d.houle; if (!H || !svg.clientWidth || H.dates.length < 3) return;
  const W = svg.clientWidth, h = svg.clientHeight, codes = Object.keys(H.series), n = H.dates.length, g = 98, dr = 62, hautMax = Math.max(...codes.flatMap(c => H.series[c])), amp = 84, pas = (h - 24 - amp - 8) / (codes.length - 1 || 1);
  const X = (i) => g + i / (n - 1) * (W - g - dr); let out = "";
  codes.forEach((c, k) => { const base = amp + 8 + k * pas, s = H.series[c], y = (v) => base - v / hautMax * amp, p = bu.d.places.find(z => z.code === c), i = survol ?? n - 1;
    let d = `M${X(0)},${y(s[0])}`; for (let j = 1; j < n; j++) { const mx = (X(j - 1) + X(j)) / 2; d += `C${mx},${y(s[j - 1])} ${mx},${y(s[j])} ${X(j)},${y(s[j])}`; }
    out += `<path d="${d}L${X(n - 1)},${h - 18}L${X(0)},${h - 18}Z" fill="color-mix(in srgb, var(--haut-fond) ${62 - k * 9}%, var(--mer))"/><path d="${d}" fill="none" stroke="var(--terre)" stroke-width="1.3"/>
      <text x="${g - 10}" y="${y(s[0]) + 4 > base - 2 ? base - 4 : base - 6}" text-anchor="end" class="nom">${echapper(p ? p.ville : c)}</text><text x="${W - dr + 8}" y="${base - 6}">${fr(s[i] * 100, 0)} %</text>`; });
  const an = (i) => new Date(H.dates[i]).toLocaleDateString("fr-FR", { month: "short", year: "numeric" });
  out += survol != null ? `<line x1="${X(survol)}" x2="${X(survol)}" y1="6" y2="${h - 18}" stroke="var(--accent)" stroke-width="1.2"/><text x="${Math.min(W - 100, Math.max(g + 40, X(survol)))}" y="${h - 3}" text-anchor="middle" style="fill:var(--accent)">${new Date(H.dates[survol]).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</text>`
    : `<text x="${g}" y="${h - 3}">${an(0)}</text><text x="${W - dr}" y="${h - 3}" text-anchor="end">${an(n - 1)}</text>`;
  svg.setAttribute("viewBox", `0 0 ${W} ${h}`); svg.innerHTML = out;
  svg.onmousemove = (e) => { const r = svg.getBoundingClientRect(); dessinerHoule(Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - g) / (W - g - dr) * (n - 1))))); };
  svg.onmouseleave = () => dessinerHoule();
}
// Bandeaux défilants : le contenu est doublé pour boucler sans saut ; la souris les arrête
const defiler = (id, html, s) => { const e = $(id); e.innerHTML = html + `<span aria-hidden="true" class="bis">${html}</span>`; e.style.animationDuration = s + "s"; };
function bandeauCours(P) { defiler("bd-cours", P.map(p => `<button data-c="${echapper(p.code)}" data-n="${echapper(p.indice)}">${echapper(p.indice)} <span>${fr(p.dernier, p.dernier < 1000 ? 2 : 0)}</span> <b class="${sens(p.var)}">${pctTxt(p.var, 2)}</b></button>`).join(""), P.length * 5); }
window.bandeauNouvelles = (l) => defiler("bd-news", l.slice(0, 12).map(a => `<a href="${echapper(a.lien)}" target="_blank" rel="noopener">${echapper(a.titre)} <span>${ilYa(a.date)}</span></a>`).join(""), Math.min(12, l.length) * 13);
$("bd-cours").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) ouvrirGraphique(b.dataset.c, b.dataset.n); });
new ResizeObserver(() => dessinerHoule()).observe($("bu-houle"));

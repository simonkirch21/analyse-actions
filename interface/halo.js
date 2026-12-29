// =====================================================================
// HALO : le bord de la fenêtre s'allume quand une nouvelle économique vient de tomber (réglable, menu Réglages)
// =====================================================================
const halo = { connues: null, actif: localStorage.getItem("halo") !== "non", minuteur: 0, dernier: 0 };
function majBoutonHalo() { $("bouton-halo").textContent = halo.actif ? "Halo des nouvelles : activé" : "Halo des nouvelles : désactivé"; $("bouton-halo").setAttribute("aria-pressed", halo.actif); }
function allumerHalo(a, autres = 0) {
  const h = $("halo"), n = $("nouvelle"); h.classList.remove("allume"); void h.offsetWidth; h.classList.add("allume");
  n.innerHTML = `<div><span class="note-a">${echapper(a.source || "")}${a.date ? ", " + ilYa(a.date) : ""}${autres ? `, et ${autres} autre${autres > 1 ? "s" : ""}` : ""}</span><a href="${echapper(a.lien || "#")}" target="_blank" rel="noopener">${echapper(a.titre)}</a></div><button aria-label="Fermer">×</button>`;
  if (a.action) n.querySelector("a").onclick = (e) => { e.preventDefault(); fermerNouvelle(); a.action(); };
  n.hidden = false; clearTimeout(halo.minuteur); halo.minuteur = setTimeout(fermerNouvelle, 14000);
}
function fermerNouvelle() { $("nouvelle").hidden = true; $("halo").classList.remove("allume"); }
$("nouvelle").addEventListener("click", (e) => { if (e.target.closest("button")) fermerNouvelle(); });
$("nouvelle").addEventListener("mouseenter", () => clearTimeout(halo.minuteur));
$("nouvelle").addEventListener("mouseleave", () => { halo.minuteur = setTimeout(fermerNouvelle, 5000); });

async function guetterNouvelles() {
  if (!halo.actif) return;
  let l; try { l = await (await fetch("/api/actualites/direct")).json(); } catch { return; }
  if (!Array.isArray(l) || !l.length) return;
  const cle = (a) => a.lien || a.titre;
  if (!halo.connues) { halo.connues = new Set(l.map(cle)); return; }       // au lancement : tout est déjà connu
  const neuves = l.filter(a => !halo.connues.has(cle(a))); neuves.forEach(a => halo.connues.add(cle(a)));
  // « En direct » : publiée depuis moins de deux heures (les vieux articles qui remontent dans un flux ne comptent pas)
  const fraiches = neuves.filter(a => a.date && Date.now() - new Date(a.date) < 72e5);
  if (!fraiches.length || !halo.actif) return;
  allumerHalo(fraiches[0], fraiches.length - 1); chargerActus();
}
$("bouton-halo").addEventListener("click", () => { halo.actif = !halo.actif; localStorage.setItem("halo", halo.actif ? "oui" : "non"); halo.connues = null; majBoutonHalo(); if (halo.actif) guetterNouvelles(); else fermerNouvelle(); });
$("halo-apercu").addEventListener("click", () => allumerHalo({ titre: "Aperçu : voici comment une nouvelle s'annonce", source: "Vigie" }));
majBoutonHalo(); guetterNouvelles(); setInterval(guetterNouvelles, 90000);

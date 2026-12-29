// =====================================================================
// DOCUMENTS : rapports PDF de 8 pages (chargé après risque.js : utilise $, portefeuille, courant, tickerCourant…)
// =====================================================================
const docu = { genre: "analyse", source: "action", theme: "sombre", action: null, nom: null, demande: 0, enCours: false };

window.ouvertureDocuments = function (m) {
  if (m !== "documents") return;
  if (!docu.action) docu.action = tickerCourant() || lireRecents()[0] || null;
  majDocuments();
};
function choisirActionDoc(a) { docu.action = { ticker: a.ticker, nom: a.nom }; docu.source = "action"; majDocuments(); }

function versDocument(genre) {      // depuis le rapport d'une action
  const a = tickerCourant(); allerMode("documents"); docu.genre = genre;
  if (a) choisirActionDoc(a); else majDocuments();
}
$("vers-analyse").addEventListener("click", () => versDocument("analyse"));
$("vers-risque").addEventListener("click", () => versDocument("risque"));

function majDocuments() {
  const pret = portefeuille.some(l => +l.montant > 0 && l.ticker !== "SANS_RISQUE");
  if (docu.genre === "analyse" || (docu.source === "portefeuille" && !pret)) docu.source = "action";
  document.querySelectorAll("#doc-genre button").forEach(b => { const on = b.dataset.v === docu.genre; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  for (const [id, v] of [["doc-source", docu.source], ["doc-theme", docu.theme]]) $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  const pf = document.querySelector('#doc-source [data-v="portefeuille"]');
  pf.disabled = !pret; pf.title = pret ? "" : "Ajoute d'abord des actions et des montants dans l'onglet Portefeuille";
  $("doc-source-ligne").hidden = docu.genre === "analyse";
  $("doc-action-ligne").hidden = docu.source !== "action";
  $("doc-action").textContent = docu.action ? `${docu.action.nom} (${docu.action.ticker})` : "à choisir dans la barre de recherche, en haut";
  $("doc-action").classList.toggle("vide", !docu.action);
  $("doc-creer").disabled = docu.enCours || (docu.source === "action" && !docu.action);
}
$("doc-genre").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { docu.genre = b.dataset.v; majDocuments(); } });
$("doc-source").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.disabled) { docu.source = b.dataset.v; majDocuments(); } });
$("doc-theme").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { docu.theme = b.dataset.v; majDocuments(); } });

$("doc-creer").addEventListener("click", async () => {
  const n = ++docu.demande, etat = $("doc-etat");
  docu.enCours = true; majDocuments();
  $("doc-enregistrer").hidden = true; $("doc-apercu").hidden = true; etat.textContent = "Démarrage…";
  const fin = (texte) => { if (n !== docu.demande) return; docu.enCours = false; etat.textContent = texte; majDocuments(); };
  try {
    const { id, erreur } = await (await fetch("/api/document", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ genre: docu.genre, source: docu.source, theme: docu.theme, ticker: docu.action?.ticker, nom: docu.action?.nom }) })).json();
    if (!id) return fin(erreur || "Demande impossible.");
    for (;;) {
      const s = await (await fetch(`/api/statut/${id}`)).json();
      if (n !== docu.demande) return;
      if (s.statut === "erreur") return fin(s.message);
      if (s.statut === "termine") {
        docu.nom = s.nom;
        $("doc-apercu").src = `${s.apercu}?v=${Date.now()}`; $("doc-apercu").hidden = false; $("doc-enregistrer").hidden = false;
        return fin("Document prêt.");
      }
      etat.textContent = s.etape.replace(/\[\d\/\d\]\s*/, "");
      await new Promise(r => setTimeout(r, 500));
    }
  } catch { fin("Impossible de joindre le serveur local."); }
});
$("doc-enregistrer").addEventListener("click", async () => {
  if (window.pywebview && window.pywebview.api) {
    const chemin = await window.pywebview.api.enregistrer("pdf", docu.nom);
    $("doc-etat").textContent = chemin ? "Enregistré : " + chemin.split(/[\\/]/).pop() : "";
  } else window.location.href = `/api/export/pdf/${encodeURIComponent(docu.nom)}`;
});

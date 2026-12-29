// =====================================================================
// MUSIQUE D'AMBIANCE : une boucle de deux minutes composée pour l'app (outils/musique.py). Coupée tant qu'on ne l'a pas demandée ;
// le choix et le volume sont retenus. Elle se tait quand la fenêtre n'est plus visible.
// =====================================================================
const mu = { active: localStorage.getItem("musique") === "oui", volume: Math.min(1, Math.max(0, +(localStorage.getItem("musique-volume") ?? .4) || 0)), ctx: null, gain: null, source: null, charge: null, panne: false };
const MU_DEBUT = .5, MU_BOUCLE = 128;      // le fichier déborde d'une seconde de chaque côté : on boucle à l'intérieur, sans couture

function majMusique() {
  const b = $("bouton-musique"), t = $("musique-tete"); b.textContent = mu.panne ? "Musique indisponible" : mu.active ? "Musique : activée" : "Musique : coupée"; b.setAttribute("aria-pressed", mu.active);
  t.setAttribute("aria-pressed", mu.active); t.title = mu.active ? "Couper la musique" : "Mettre la musique"; t.setAttribute("aria-label", t.title); t.classList.toggle("joue", mu.active && !!mu.source && mu.ctx.state === "running"); $("musique-volume").value = Math.round(mu.volume * 100);
}
function doserMusique(duree = .8) {      // le volume glisse toujours, jamais de coupure sèche
  if (!mu.gain) return; const but = mu.active && !document.hidden ? Math.pow(mu.volume, 1.6) : 0, t = mu.ctx.currentTime; mu.gain.gain.cancelScheduledValues(t); mu.gain.gain.setTargetAtTime(but, t, duree / 3);
  clearTimeout(mu.repos); if (!but) mu.repos = setTimeout(() => { if (!mu.active || document.hidden) mu.ctx.suspend().then(majMusique); }, duree * 2000);
}
async function jouerMusique() {
  try {
    if (!mu.ctx) { mu.ctx = new (window.AudioContext || window.webkitAudioContext)(); mu.gain = mu.ctx.createGain(); mu.gain.gain.value = 0; mu.gain.connect(mu.ctx.destination); mu.ctx.onstatechange = majMusique; }
    clearTimeout(mu.repos); mu.ctx.resume();      // refusé tant qu'on n'a pas cliqué dans la fenêtre : le premier clic relance
    mu.charge ||= fetch("musique.m4a").then(r => { if (!r.ok) throw new Error("musique absente"); return r.arrayBuffer(); }).then(d => new Promise((ok, non) => mu.ctx.decodeAudioData(d, ok, non)));
    const son = await mu.charge; mu.panne = false;
    if (!mu.source) { mu.source = mu.ctx.createBufferSource(); mu.source.buffer = son; mu.source.loop = true; mu.source.loopStart = MU_DEBUT; mu.source.loopEnd = MU_DEBUT + MU_BOUCLE; mu.source.connect(mu.gain); mu.source.start(0, MU_DEBUT); }
    doserMusique(2.5);
  } catch { mu.panne = true; mu.active = false; mu.charge = null; }
  majMusique();
}
function basculerMusique() { mu.active = !mu.active; try { localStorage.setItem("musique", mu.active ? "oui" : "non"); } catch {} if (mu.active) jouerMusique(); else doserMusique(.6); majMusique(); }
$("bouton-musique").addEventListener("click", basculerMusique); $("musique-tete").addEventListener("click", basculerMusique);
$("musique-volume").addEventListener("input", (e) => { mu.volume = e.target.value / 100; try { localStorage.setItem("musique-volume", mu.volume); } catch {} doserMusique(.2); });
document.addEventListener("visibilitychange", () => { if (!mu.active || !mu.ctx) return; if (!document.hidden) mu.ctx.resume(); doserMusique(document.hidden ? .8 : 1.6); });
["pointerdown", "keydown"].forEach(n => addEventListener(n, () => { if (mu.active && mu.ctx && mu.ctx.state !== "running") { mu.ctx.resume(); doserMusique(2.5); } }, true));
majMusique(); if (mu.active) jouerMusique();

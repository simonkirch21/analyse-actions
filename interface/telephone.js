// =====================================================================
// TÉLÉPHONE : Vigie sur l'écran de l'iPhone (même Wi-Fi, code d'accès) et notifications par ntfy (menu Réglages)
// =====================================================================
const tel = { e: null, msg: "" };
const telQuand = (s) => new Date(s).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
async function telAppel(url, corps) {
  const r = await fetch(url, corps === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }).then(z => z.json()).catch(() => ({ erreur: "Vigie ne répond pas. Réessaie dans un instant." }));
  return r;
}
async function telRegler(corps) { const r = await telAppel("/api/telephone", corps); if (r.erreur) tel.msg = r.erreur; else { tel.e = r; tel.msg = ""; } telAfficher(); }
const telQr = (Q, nom) => { const n = Q.length; return `<svg class="mob-qr" viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="${echapper(nom)}"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/><path fill="#000" d="${Q.map((l, y) => [...l].map((c, x) => c === "1" ? `M${x} ${y}h1v1h-1z` : "").join("")).join("")}"/></svg>`; };
function telPush(p) {
  if (!p.possible) return ""; const t = `<h4 class="ps-t">Avec le logo de Vigie</h4>`;
  if (p.relies) return `${t}<p>${p.relies > 1 ? `${p.relies} téléphones reliés.` : "Ton iPhone est relié."} ${p.seul ? "Les alertes arrivent au nom de Vigie. Si l'envoi échoue, ntfy prend le relais." : "Les alertes arrivent aussi par ntfy, le temps que tu vérifies que tout marche."}</p><div class="tel-bas"><button class="fx-lien" data-tel="${p.seul ? "aussi" : "seul"}">${p.seul ? "Recevoir aussi par ntfy" : "Ne plus passer par ntfy"}</button><button class="fx-lien" data-tel="oublier">Oublier cet iPhone</button></div>`;
  return `${t}${p.perdu ? `<p>Ton iPhone n'accepte plus ces notifications : relie-le à nouveau. En attendant, elles passent par ntfy.</p>` : ""}<div class="mob-haut">${telQr(p.qr, "QR code vers la page Vigie alertes")}<ol><li>Scanne ce QR code, puis dans Safari : <b>Partager</b>, <b>Sur l'écran d'accueil</b>.</li><li>Ouvre <b>Vigie alertes</b> depuis son icône, active les notifications et copie le code.</li><li>Dans Vigie sur l'iPhone : <b>Actus</b>, <b>Relier Vigie alertes</b>, puis colle-le.</li></ol></div>`;
}
function telAfficher() {
  const z = $("tel-corps"), e = tel.e; if (!e) { z.innerHTML = `<p>${echapper(tel.msg || "Lecture des réglages…")}</p>`; return; }
  const confid = `<p class="note-a">${e.push.seul ? "Les messages sont chiffrés sur ton Mac et passent par le service de notifications d'Apple ; ntfy.sh ne sert plus que de secours." : "Les messages passent par ntfy.sh, un service extérieur."} Vigie n'envoie que des phrases sur une action, un marché ou l'actualité, jamais tes montants ni tes quantités. Le nom du canal sert de mot de passe : ne le partage pas.</p>`;
  if (!e.actif) { z.innerHTML = `<p>Vigie peut t'écrire sur ton iPhone quand quelque chose change sur tes actions, dans un détroit ou sur le pétrole.</p><div class="tel-bas"><button class="bouton" data-tel="oui">Activer</button><span class="note-a" role="status">${echapper(tel.msg)}</span></div>${confid}`; return; }
  const P = e.problemes || [], pb = P.length ? ` Sans réponse à ce moment-là : ${P.map(p => p === "envoi" ? "ntfy" : (e.familles[p] || p).toLowerCase()).join(", ")}. Vigie réessaie au passage suivant.` : "";
  z.innerHTML = `${e.push.seul ? "" : `<ol><li>Sur ton iPhone, installe <b>ntfy</b> depuis l'App Store (gratuit, sans compte).</li><li>Ouvre-la, touche <b>+</b>, puis recopie ce nom de canal :<div class="tel-canal"><code>${echapper(e.canal)}</code><button class="fx-lien" data-tel="copier">Copier</button></div></li><li>Accepte les notifications quand l'iPhone le demande.</li></ol>`}
    ${telPush(e.push)}<div class="tel-bas"><button class="bouton" data-tel="essai">Envoyer un essai</button><span class="note-a" role="status">${echapper(tel.msg)}</span></div>
    <h4 class="ps-t">Me prévenir pour</h4><div class="tel-choix">${Object.entries(e.familles).map(([k, t]) => `<label><input type="checkbox" data-f="${k}" ${e.choix[k] ? "checked" : ""}>${echapper(t)}</label>`).join("")}</div>
    <p class="note-a">Tes actions sont celles de ton portefeuille et de ta liste de suivi. Chaque événement n'est annoncé qu'une fois, et sans son entre 22 h et 7 h.</p>
    <h4 class="ps-t">Surveillance</h4><p>${e.fond ? "Vérification toutes les 30 minutes, même quand Vigie est fermée. Ton Mac doit être allumé et connecté ; s'il est en veille, elle reprend à son réveil." : "Vérification toutes les 30 minutes, tant que Vigie est ouverte."}${e.derniere ? ` Dernière : ${telQuand(e.derniere)}.` : ""}${echapper(pb)}</p>
    ${e.envois.length ? `<h4 class="ps-t">Derniers envois</h4><ul class="tel-envois">${e.envois.map(x => `<li><time>${telQuand(x.quand)}</time>${echapper(x.texte).replace(/\n/g, "<br>")}</li>`).join("")}</ul>` : ""}
    ${confid}<div class="tel-bas">${e.push.seul ? "" : `<button class="fx-lien" data-tel="canal">Changer de canal</button>`}<button class="fx-lien" data-tel="non">Désactiver</button></div>`;
}
const mob = { e: null, msg: "" };
async function mobRegler(corps) { const r = await telAppel("/api/mobile", corps); mob.msg = r.erreur && !("actif" in r) ? r.erreur : ""; if (!mob.msg) mob.e = r; mobAfficher(); }
function mobAfficher() {
  const z = $("mob-corps"), m = mob.e; if (!m) { z.innerHTML = `<p>${echapper(mob.msg || "Lecture des réglages…")}</p>`; return; } const err = mob.msg || m.erreur;
  if (!m.actif || !m.marche) { z.innerHTML = `<p>Ton portefeuille, ta liste de suivi, les actus et la fiche de chaque action, sur l'écran de ton iPhone. Sans App Store.</p><div class="tel-bas"><button class="bouton" data-mob="oui">Activer</button><span class="note-a" role="status">${echapper(err)}</span></div><p class="note-a">L'iPhone doit être sur le même Wi-Fi que ton Mac (ou lui partager sa connexion), et Vigie ouverte. La liaison n'est pas chiffrée : active-la chez toi, pas sur un Wi-Fi public.</p>`; return; }
  const qr = telQr(m.qr, `QR code vers ${m.adresse}`);
  z.innerHTML = `<div class="mob-haut">${qr}<ol><li>Scanne ce QR code avec l'appareil photo de l'iPhone.</li><li>Dans Safari : <b>Partager</b>, puis <b>Sur l'écran d'accueil</b>.</li><li>Ouvre Vigie depuis son icône et entre ce code :</li></ol></div><p class="mob-code">${m.code.slice(0, 3)} ${m.code.slice(3)}</p>
    <p class="note-a">Adresse : ${echapper(m.adresse)}${m.secours ? `, ou ${echapper(m.secours)} si elle ne s'ouvre pas` : ""}. L'iPhone doit être sur le même Wi-Fi, et Vigie ouverte sur ce Mac. La liaison n'est pas chiffrée : garde-la pour chez toi, pas pour un Wi-Fi public.</p>
    <p>${m.appareils ? `${m.appareils} connexion${m.appareils > 1 ? "s" : ""} enregistrée${m.appareils > 1 ? "s" : ""}.` : "Aucun appareil connecté pour l'instant."} <span class="note-a" role="status">${echapper(err)}</span></p><div class="tel-bas"><button class="fx-lien" data-mob="deconnecter">Déconnecter tous les appareils</button><button class="fx-lien" data-mob="non">Désactiver</button></div>`;
}
$("mob-corps").addEventListener("click", (e) => { const b = e.target.closest("[data-mob]"); if (!b) return; b.disabled = true; mobRegler(b.dataset.mob === "deconnecter" ? { deconnecter: true } : { actif: b.dataset.mob === "oui" }); });
async function ouvrirTel() {
  mob.msg = ""; mobAfficher(); telAppel("/api/mobile").then(r => { if (r.erreur && !("actif" in r)) mob.msg = r.erreur; else mob.e = r; mobAfficher(); });
  const t = $("tiroir-tel"); t.hidden = false; requestAnimationFrame(() => t.classList.add("ouvert")); $("fermer-tel").focus(); tel.msg = ""; telAfficher();
  const r = await telAppel("/api/telephone"); if (r.erreur) tel.msg = r.erreur; else tel.e = r; telAfficher();
}
function fermerTel() { $("tiroir-tel").classList.remove("ouvert"); setTimeout(() => { $("tiroir-tel").hidden = true; }, 220); }
$("ouvrir-tel").addEventListener("click", ouvrirTel); $("fermer-tel").addEventListener("click", fermerTel);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("tiroir-tel").hidden) fermerTel(); });
$("tel-corps").addEventListener("change", (e) => { if (e.target.dataset.f) telRegler({ choix: { [e.target.dataset.f]: e.target.checked } }); });
$("tel-corps").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-tel]"); if (!b) return; const a = b.dataset.tel; b.disabled = true;
  if (a === "oui" || a === "non") return telRegler({ actif: a === "oui" });
  if (a === "seul" || a === "aussi" || a === "oublier") { const r = await telAppel("/api/telephone/push", a === "oublier" ? { oublier: true } : { seul: a === "seul" }); if (r.erreur) tel.msg = r.erreur; else { tel.e = r; tel.msg = ""; } return telAfficher(); }
  if (a === "canal") { await telRegler({ nouveau_canal: true }); if (!tel.msg) { tel.msg = "Nouveau canal créé : abonne ton iPhone à ce nom, et supprime l'ancien."; telAfficher(); } return; }
  if (a === "copier") { try { await navigator.clipboard.writeText(tel.e.canal); tel.msg = "Nom du canal copié."; } catch { tel.msg = "Copie impossible : sélectionne le nom à la main."; } return telAfficher(); }
  const r = await telAppel("/api/telephone/essai", {}); tel.msg = r.erreur || "Essai envoyé. S'il n'arrive pas en une minute, vérifie les réglages de notifications de l'iPhone."; telAfficher();
});

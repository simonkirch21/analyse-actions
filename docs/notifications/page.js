// VIGIE ALERTES : donne à l'iPhone l'autorisation de recevoir les notifications de Vigie. Rien n'est envoyé à ce site.
"use strict";
const $ = (i) => document.getElementById(i), dire = (t) => { $("etat").textContent = t; };
const ecran = (titre, corps) => { $("titre").textContent = titre; $("corps").innerHTML = corps; dire(""); };
const CLE = /^B[A-Za-z0-9_-]{86}$/, octets = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)), b64 = (o) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const garder = (k) => { try { localStorage.setItem("cle", k); } catch { /* stockage refusé : on s'en passe */ } }, relire = () => { try { return localStorage.getItem("cle") || ""; } catch { return ""; } };
const demandee = new URLSearchParams(location.search).get("c") || ""; let cle = CLE.test(demandee) ? demandee : relire();
const installee = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches, iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function codeDe(a) { return b64(new TextEncoder().encode(JSON.stringify({ e: a.endpoint, p: b64(a.getKey("p256dh")), a: b64(a.getKey("auth")) }))); }
function active(a) {
  ecran("Notifications activées", `<p>Dernière étape : relie cet iPhone à ton ordinateur.</p><button id="copier">Copier le code</button><p></p><ol><li>Ouvre <b>Vigie</b> sur ton iPhone, onglet <b>Actus</b>.</li><li>Touche <b>Relier Vigie alertes</b>, puis colle le code.</li></ol><p>C'est déjà fait ? Tu peux fermer cette page. Garde son icône : la supprimer couperait les notifications.</p><textarea id="code" rows="3" readonly hidden aria-label="Code de liaison"></textarea>`);
  $("code").value = codeDe(a); $("copier").onclick = async () => { try { await navigator.clipboard.writeText($("code").value); dire("Code copié. Ne l'envoie à personne."); } catch { $("code").hidden = false; $("code").select(); dire("Copie impossible : sélectionne le code ci-dessus et copie-le."); } };
}
async function activer() {
  const b = $("oui"); b.disabled = true; dire("");
  try {
    if (await Notification.requestPermission() !== "granted") return refus();
    const r = await navigator.serviceWorker.ready; let a = await r.pushManager.getSubscription(); if (a && b64(a.options.applicationServerKey) !== cle) { await a.unsubscribe(); a = null; }
    a = a || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cle) }); garder(cle); active(a);
  } catch { b.disabled = false; dire("L'iPhone n'a pas pu s'abonner. Vérifie ta connexion et réessaie."); }
}
function refus() { ecran("Notifications refusées", `<p>Pour les autoriser : <b>Réglages</b> de l'iPhone, <b>Notifications</b>, <b>Vigie alertes</b>. Rouvre ensuite cette icône.</p>`); }
function proposer() { ecran("Recevoir les alertes de Vigie", `<p>L'iPhone va te demander ton accord. Les alertes viendront de ton ordinateur, chiffrées, et rien n'est enregistré sur ce site.</p><button id="oui">Activer les notifications</button>`); $("oui").onclick = activer; }
function demander() {
  ecran("Il manque la clé de ton ordinateur", `<p>Dans <b>Vigie</b> sur ton iPhone : onglet <b>Actus</b>, <b>Relier Vigie alertes</b>, <b>Copier la clé</b>. Colle-la ici.</p><textarea id="cle" rows="3" aria-label="Clé" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea><button id="ok">Continuer</button>`);
  $("ok").onclick = () => { const k = $("cle").value.replace(/\s/g, ""); if (!CLE.test(k)) return dire("Cette clé n'est pas complète. Copie-la à nouveau."); cle = k; garder(k); proposer(); };
}
(async () => {
  dire("Un instant…");
  if (iPhone && !installee) return ecran("Ajoute Vigie alertes à ton écran d'accueil", `<ol><li>Dans Safari, touche <b>Partager</b>.</li><li>Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li><li>Ouvre <b>Vigie alertes</b> depuis sa nouvelle icône.</li></ol><p>L'iPhone n'autorise les notifications que de cette façon.</p>`);
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return ecran("Notifications indisponibles", `<p>Cet appareil ne les accepte pas. Sur iPhone, il faut iOS 16.4 ou plus récent.</p>`);
  if (Notification.permission === "denied") return refus();
  try { const r = await Promise.race([navigator.serviceWorker.register("sw.js"), new Promise((_, non) => setTimeout(non, 10000))]), a = await r.pushManager.getSubscription(); if (a && Notification.permission === "granted" && (!cle || b64(a.options.applicationServerKey) === cle)) return active(a); } catch { return ecran("La page ne s'est pas chargée", `<p>Vérifie ta connexion, puis réessaie.</p><button>Réessayer</button>`), ($("corps").querySelector("button").onclick = () => location.reload()); }
  cle ? proposer() : demander();
})();

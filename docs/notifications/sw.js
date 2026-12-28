// Affiche les notifications envoyées par Vigie depuis l'ordinateur de l'utilisateur. Rien n'est enregistré ici.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* message illisible : on prévient quand même */ }
  e.waitUntil(self.registration.showNotification(m.titre || "Vigie", { body: m.texte || "Une nouvelle alerte t'attend dans Vigie.", icon: "icone-192.png", lang: "fr", silent: !!m.silencieux, data: { lien: /^https:\/\//.test(m.lien || "") ? m.lien : "" } }));
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); if (e.notification.data && e.notification.data.lien) e.waitUntil(self.clients.openWindow(e.notification.data.lien)); });

// Kando Kids — service worker: mostra as notificações push e abre o ecrã certo ao tocar.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// Necessário para a app ser instalável; os pedidos seguem normalmente para a rede.
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(data.title || "Kando Kids", {
    body: data.body || "",
    icon: new URL("pwa-192.png", scope).href,
    badge: new URL("badge-96.png", scope).href,
    tag: data.tag,
    renotify: Boolean(data.tag),
    lang: "pt",
    data: { url: data.url || scope },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : "./", self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && "focus" in client) {
        await client.focus();
        if ("navigate" in client) return client.navigate(url);
        return;
      }
    }
    return self.clients.openWindow(url);
  })());
});

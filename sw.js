self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (event.request.mode !== "navigate" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>COMANDASS</title><p>Sem conexão. Reconecte para consultar ou enviar pedidos.</p>',
    {headers: {"Content-Type": "text/html; charset=utf-8"}}
  )));
});

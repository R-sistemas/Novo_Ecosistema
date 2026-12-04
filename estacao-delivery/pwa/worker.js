const versao = "ed-raiz-v1";
const pasta = "/estacao-delivery/pwa/";
const shell = pasta + "offline.html";
const snapshot = pasta + "snapshot-local";
const origens = new Set([shell, pasta + "offline.mjs", "/cardapio.css", "/estacao-delivery/assets/ed-192.png"]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(versao).then(cache => cache.addAll([...origens])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const chaves = await caches.keys();
    await Promise.all(chaves.filter(k => k.startsWith("ed-raiz-") && k !== versao).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", e => {
  const dados = e.data;
  if (!e.source?.url || new URL(e.source.url).origin !== self.location.origin || dados?.tipo !== "cidade" ||
      typeof dados.nome !== "string" || !dados.nome.trim() || dados.nome.length > 100) return;
  e.waitUntil(caches.open(versao).then(cache => cache.put(snapshot, Response.json({
    nome: dados.nome, consultado: Date.now()
  }))));
});

async function offline() {
  const cache = await caches.open(versao);
  return await cache.match(shell) ?? Response.error();
}

self.addEventListener("fetch", e => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== "GET" || url.origin !== self.location.origin || url.search) return;
  if (r.mode === "navigate" && url.pathname === "/") {
    e.respondWith(fetch(r, {cache:"no-store"}).then(async resp => {
      if (resp.ok && resp.headers.get("X-ED-PWA") !== "1") {
        await self.registration.unregister();
        await caches.delete(versao);
      }
      return resp;
    }).catch(offline));
  } else if (url.pathname === snapshot && r.mode !== "navigate") {
    e.respondWith(caches.open(versao).then(async cache => {
      const valor = await cache.match(snapshot);
      if (!valor) return new Response(null, {status:404});
      const {consultado} = await valor.clone().json();
      if (Date.now() - consultado <= 86400000) return valor;
      await cache.delete(snapshot);
      return new Response(null, {status:404});
    }));
  } else if (r.mode !== "navigate" && origens.has(url.pathname)) {
    e.respondWith(caches.open(versao).then(async cache => await cache.match(r) ?? fetch(r)));
  }
});

/* 這是樣板。build.py 會填入版本號與離線檔案清單，輸出成 docs/sw.js。
   不要直接改 docs/sw.js，下次重建就會被蓋掉；要改請改這個檔。 */
const VERSION = "__VERSION__";
const CACHE = `millers-flashcard-${VERSION}`;
const ASSETS = __ASSETS__;

// 題庫檔每次重建都會變，優先拿新的；其餘檔案的網址已含版本或雜湊，直接吃快取。
const isData = (url) => /\/data\/cards\.(js|json)$/.test(url.pathname);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .catch(() => {/* 有單一檔案抓不到時不要讓整包安裝失敗 */})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names.filter((n) => n.startsWith("millers-flashcard-") && n !== CACHE)
           .map((n) => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

// 使用者在「有新版」提示上點下去時，立刻換成新的 worker
self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 開啟頁面：先試網路（拿得到新版就用新版），沒網路就回快取的首頁
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match("./index.html")) ||
               (await cache.match("./")) ||
               Response.error();
      }
    })());
    return;
  }

  if (isData(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) cache.put(request, fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    } catch {
      return Response.error();
    }
  })());
});

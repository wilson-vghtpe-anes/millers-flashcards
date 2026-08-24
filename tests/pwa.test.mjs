/* 驗證「加到主畫面」需要的東西，以及離線是否真的能用。 */
import assert from "node:assert/strict";
import { launch, reporter, SITE } from "./launch.mjs";



const { check, finish } = reporter();
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 860, isMobile: true });
await page.goto(SITE, { waitUntil: "networkidle0" });

let manifest;
await check("有 manifest 且內容合法", async () => {
  const href = await page.$eval('link[rel="manifest"]', (n) => n.href);
  manifest = await page.evaluate(async (u) => (await fetch(u)).json(), href);
  for (const key of ["name", "short_name", "start_url", "display", "icons"]) {
    assert.ok(manifest[key], `manifest 缺少 ${key}`);
  }
  assert.equal(manifest.display, "standalone", "display 必須是 standalone 才會全螢幕");
});

await check("圖示齊全：192 / 512 / maskable 都有", async () => {
  const sizes = manifest.icons.map((i) => `${i.sizes}:${i.purpose ?? "any"}`);
  assert.ok(sizes.some((s) => s.startsWith("192x192")), "缺 192x192");
  assert.ok(sizes.some((s) => s.startsWith("512x512")), "缺 512x512");
  assert.ok(sizes.some((s) => s.includes("maskable")), "缺 maskable（Android 會自己裁）");
});

await check("所有圖示檔真的抓得到且畫得出來", async () => {
  const srcs = [...manifest.icons.map((i) => i.src), "assets/icons/apple-touch-icon.png"];
  const loaded = await page.evaluate((list) => {
    const probe = (src) => new Promise((res) => {
      const img = new Image();
      img.onload = () => res({ src, w: img.naturalWidth });
      img.onerror = () => res({ src, w: 0 });
      img.src = src;
    });
    return Promise.all(list.map(probe));
  }, srcs);
  for (const { src, w } of loaded) assert.ok(w > 0, `${src} 載入失敗`);
});

await check("iOS 需要的 apple-touch-icon 與全螢幕標記都在", async () => {
  const meta = await page.evaluate(() => ({
    appleIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
    capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
    title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content,
    themeCount: document.querySelectorAll('meta[name="theme-color"]').length,
  }));
  assert.ok(meta.appleIcon, "缺 apple-touch-icon");
  assert.equal(meta.capable, "yes", "iOS 不會全螢幕開啟");
  assert.ok(meta.title, "缺主畫面上的名稱");
  assert.ok(meta.themeCount >= 1, "缺 theme-color");
});

await check("service worker 註冊成功並啟用", async () => {
  const state = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const worker = reg.active;
    // ready 解析時 worker 可能還在 activating，等它真的 activated 再看
    if (worker && worker.state !== "activated") {
      await new Promise((resolve) => {
        const done = () => { if (worker.state === "activated") resolve(); };
        worker.addEventListener("statechange", done);
        setTimeout(resolve, 5000);
      });
    }
    return { scope: reg.scope, active: worker?.state };
  });
  assert.equal(state.active, "activated", `worker 狀態是 ${state.active}`);
  assert.ok(state.scope.endsWith("/"), `scope 不對：${state.scope}`);
});

await check("題庫與圖片都已放進離線快取", async () => {
  const info = await page.evaluate(async () => {
    const names = await caches.keys();
    const cache = await caches.open(names[0]);
    const keys = await cache.keys();
    return { names, urls: keys.map((r) => new URL(r.url).pathname) };
  });
  assert.equal(info.names.length, 1, `快取版本數不對：${info.names.join(",")}`);
  assert.ok(info.urls.some((u) => u.endsWith("/data/cards.js")), "題庫沒被快取");
  const images = info.urls.filter((u) => u.includes("/assets/img/"));
  assert.ok(images.length >= 10, `只快取了 ${images.length} 張題目圖片`);
});

// ── 真的把網路關掉 ────────────────────────────────────────
await check("斷網後重新開啟，仍然可以練習", async () => {
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".deck", { timeout: 10000 });

  const summary = await page.$eval("#homeSummary", (n) => n.textContent);
  assert.match(summary, /張卡/, `離線首頁顯示的是「${summary}」`);

  await page.click(".deck");
  await page.waitForSelector("#studyView:not([hidden])");
  const img = await page.$eval("#cardImages img", (n) => n.naturalWidth);
  assert.ok(img > 0, "離線時題目圖片載不出來");

  await page.keyboard.press("Space");
  const answer = await page.$eval("#answerTitle", (n) => n.textContent.trim());
  assert.ok(answer.length > 0, "離線時翻不出答案");
});

await check("重新整理會留在原本那個題庫（網址記得住）", async () => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#studyView:not([hidden])", { timeout: 10000 });
  assert.match(page.url(), /#hemodynamic-monitor$/);
});

await check("恢復連線後一切正常", async () => {
  await page.setOfflineMode(false);
  await page.evaluate(() => { location.hash = ""; });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".deck", { timeout: 10000 });
  assert.ok(await page.$("#homeView:not([hidden])"));
});

await finish(browser);

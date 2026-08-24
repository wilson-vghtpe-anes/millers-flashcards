/* 用真的 Chrome 跑，才驗得到 CSS 疊層（jsdom 對 [hidden] 的優先權處理不真實）。 */
import assert from "node:assert/strict";
import { launch, reporter, shownIn, SITE } from "./launch.mjs";



const { check, finish } = reporter();
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 860, isMobile: true });   // 用手機尺寸測
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });

await page.goto(SITE, { waitUntil: "networkidle0" });

const shown = shownIn(page);
const boxOf = (sel) => page.$eval(sel, (n) => {
  const r = n.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) };
});
// 畫面正中央實際會被點到的是哪個元素
const topElementAtCenter = () => page.evaluate(() => {
  const n = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  return n ? (n.id || n.className || n.tagName) : null;
});

await check("首頁載入且列出題庫", async () => {
  assert.ok(await shown("#homeView"));
  assert.equal((await page.$$(".deck")).length, 1);
  assert.match(await page.$eval("#homeSummary", (n) => n.textContent), /\d+ 張卡/);
});

// ── 這一段就是使用者回報的問題 ────────────────────────────
await check("放大檢視預設不可見（不能蓋住畫面）", async () => {
  assert.equal(await shown("#lightbox"), false, "#lightbox 沒有被藏起來");
});
await check("提示訊息預設不可見", async () => {
  assert.equal(await shown("#toast"), false, "#toast 沒有被藏起來");
});
await check("畫面中央可以點到內容、沒有被透明遮罩擋住", async () => {
  const hit = await topElementAtCenter();
  assert.ok(!String(hit).includes("lightbox"), `中央被 ${hit} 擋住`);
});

await page.click(".deck");
await page.waitForSelector("#studyView:not([hidden])");

await check("練習畫面：翻面前只看得到題目", async () => {
  assert.equal(await shown("#answerFace"), false, "答案面不該可見");
  assert.equal(await shown("#ratingRow"), false, "評分列不該可見");
  assert.equal(await shown("#answerDetail"), false, "答案說明不該可見");
  assert.ok(await shown("#revealBtn"), "『顯示答案』應該可見");
  assert.ok(await shown("#skipBtn"), "『跳過』應該可見");
});

await check("題目圖片真的有畫出來（不是壞掉的圖）", async () => {
  const img = await page.$eval("#cardImages img", (n) => ({
    complete: n.complete, w: n.naturalWidth, h: n.naturalHeight,
    box: Math.round(n.getBoundingClientRect().width),
  }));
  assert.ok(img.complete && img.w > 0, "圖片沒載入成功");
  assert.ok(img.box > 100, `圖片顯示寬度只有 ${img.box}px`);
});

await check("卡片在手機寬度下不會超出畫面", async () => {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `橫向溢出 ${overflow}px`);
});

await page.keyboard.press("Space");
await check("翻面後答案與評分列出現、『顯示答案』消失", async () => {
  assert.ok(await shown("#answerFace"));
  assert.ok(await shown("#ratingRow"));
  assert.equal(await shown("#revealBtn"), false, "『顯示答案』翻面後應消失");
  const title = await page.$eval("#answerTitle", (n) => n.textContent.trim());
  assert.ok(title.length > 0);
});

await check("三個評分按鈕都排得下、可以點", async () => {
  const boxes = await page.$$eval(".rate", (ns) =>
    ns.map((n) => { const r = n.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
  assert.equal(boxes.length, 3);
  for (const b of boxes) assert.ok(b.w > 60 && b.h >= 40, `按鈕太小：${JSON.stringify(b)}`);
});

await page.keyboard.press("3");
await check("評分後進度前進", async () => {
  const text = await page.$eval("#studyCounter", (n) => n.textContent);
  assert.match(text, /^1 \/ \d+ 完成/);
});

// ── 放大檢視真的能開能關 ─────────────────────────────────
await page.click("#cardImages img");
await check("點圖片會開啟放大檢視", async () => {
  assert.ok(await shown("#lightbox"), "放大檢視應該打開");
  const box = await boxOf("#lightbox img");
  assert.ok(box.w > 200, `放大後的圖只有 ${box.w}px`);
});
await page.keyboard.press("Escape");
await check("Esc 關掉放大檢視後又藏起來", async () => {
  assert.equal(await shown("#lightbox"), false);
});

await check("整個流程沒有 console 錯誤", async () => {
  assert.equal(consoleErrors.length, 0, consoleErrors.join(" | "));
});

await finish(browser);

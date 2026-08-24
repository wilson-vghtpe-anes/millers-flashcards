/* 找出這台電腦上的 Chrome 或 Edge，並開一個無頭瀏覽器。 */
import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";

const CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

export const SITE = process.argv[2] || "http://localhost:8123/";

export function findBrowser() {
  const found = CANDIDATES.find(existsSync);
  if (!found) {
    console.error("找不到 Chrome 或 Edge，測試需要其中一個。");
    process.exit(2);
  }
  return found;
}

export const launch = () =>
  puppeteer.launch({ executablePath: findBrowser(), headless: "new" });

/* 累積結果、最後一次印出來，單一項失敗不會中斷其他測試。 */
export function reporter() {
  const results = [];
  return {
    async check(name, fn) {
      try { await fn(); results.push(["PASS", name]); }
      catch (e) { results.push(["FAIL", `${name} — ${e.message}`]); }
    },
    finish(browser) {
      for (const [s, n] of results) console.log(`${s === "PASS" ? "  ✔" : "  ✘"} ${n}`);
      const failed = results.filter(([s]) => s === "FAIL").length;
      console.log(`\n${results.length - failed} / ${results.length} 通過`);
      return browser.close().then(() => process.exit(failed ? 1 : 0));
    },
  };
}

/* 沿著父層檢查 computed style —— 只看 hidden 屬性會漏掉被 CSS 蓋掉的情況。 */
export const shownIn = (page) => (sel) => page.$eval(sel, (n) => {
  for (let e = n; e && e.nodeType === 1; e = e.parentElement) {
    const style = getComputedStyle(e);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
});

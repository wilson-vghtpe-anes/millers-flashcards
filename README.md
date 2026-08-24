# Miller's 閃卡

**網站：<https://wilson-vghtpe-anes.github.io/millers-flashcards/>**

把簡報變成線上閃卡。`flashcard_database/` 裡的每個 `.pptx` 就是一個題目類型，
每一頁投影片變成一張卡：**投影片標題 = 答案，圖片／內容 = 題目**。

## 怎麼更新題庫

1. 把新的簡報放進 `flashcard_database\`（檔名就是類型名稱，例如 `airway.pptx` → 「Airway」）
2. 雙擊 **`更新並上線.bat`**

就這樣。網站約一分鐘後就會有新題目，手機重新整理即可看到。

其他兩個捷徑：

| 檔案 | 用途 |
| --- | --- |
| `更新題庫.bat` | 只重新抽題，不上傳（適合先確認抽出來對不對） |
| `本機預覽.bat` | 在這台電腦開 <http://localhost:8000> 試玩，不需要網路 |
| `更新並上線.bat` | 重新抽題並推上 GitHub Pages |

## 做簡報時要注意的事

抽題完全依賴投影片的**標題版面配置**，所以：

- 每頁都要有標題（用 PowerPoint 的「標題」版面配置框，不是自己拉一個文字方塊）
- 標題第一行是答案，第二行以後會變成答案下方的說明條列
  （為了排版而在括號中間按 Shift+Enter 斷開的句子會自動接回一行）
- 題目圖片直接貼在該頁即可，可以貼多張
- 標題以外的文字方塊會被當成題目文字顯示 —— 別把答案寫在那裡
- 沒有標題、或整頁空白的投影片會自動跳過
- 講者備忘稿會顯示在答案下方，可以拿來寫補充說明

執行 `更新題庫.bat` 時，任何被跳過的頁面或可能的答案外洩都會列在「提醒」裡。

## 裝到手機上

用手機瀏覽器開網站，然後：

- **iPhone / iPad（Safari）**：分享鈕 → 「加入主畫面」
- **Android（Chrome）**：右上角選單 → 「安裝應用程式」／「加到主畫面」

裝好之後就跟一般 app 一樣：主畫面有自己的圖示、點開是全螢幕（沒有網址列）、
而且**題目與圖片全部存在手機裡，沒有網路也能練**。

題庫更新後再打開時，畫面下方會跳出「有新版題庫，點這裡更新」，點一下就換成最新的。

## 練習畫面能做什麼

- **三種出題順序**：隨機、依投影片順序、加強弱點（只挑不熟的）
- **評分**：不熟／普通／熟。答「不熟」的卡會在本輪稍後再出現一次
- **熟練度**：每張卡 0～5 級，存在瀏覽器裡，換裝置不會共用
- **鍵盤**：`空白鍵` 翻面 →　`1` 不熟　`2` 普通　`3` 熟　`←` 回上一張　`Esc` 回題庫
- 點圖片可以放大，右上角可切換深／淺色

## 技術細節

```
build.py              從 PPTX 抽題，產生題庫、圖片與 service worker
make_icons.py         由 icon.svg 產生 app 圖示各尺寸（改了圖才需要跑）
icon.svg              app 圖示原稿
sw.template.js        離線快取的樣板，build.py 會填入版本號與檔案清單
update.ps1            重建 / 預覽 / 部署，三個 .bat 都是叫它
flashcard_database/   題庫來源（.pptx）
docs/                 靜態網站本體，GitHub Pages 直接吃這個資料夾
  index.html app.js style.css
  manifest.webmanifest  「加到主畫面」用的設定
  sw.js               離線快取（自動產生，不要手改）
  data/cards.json     題庫（同時輸出 cards.js，讓 file:// 直接開也能用）
  assets/img/         從簡報抽出的圖片，以內容雜湊命名、自動去重
  assets/icons/       app 圖示
tests/                真瀏覽器測試（選用）
```

需求：Python 3 加上 `python-pptx` 與 `Pillow`。

```powershell
pip install python-pptx Pillow
```

### 測試（選用）

改過 `docs/` 裡的程式碼後，可以跑一輪自動測試確認沒弄壞東西。
需要 Node.js 與 Chrome／Edge：

```powershell
本機預覽.bat                      # 另開一個視窗讓網站跑在 localhost:8000
cd tests; npm install; npm test -- http://localhost:8000/
```

`ui.test.mjs` 測操作流程與版面，`pwa.test.mjs` 測「加到主畫面」與離線功能
（會真的把網路關掉再試一次）。

圖片以內容雜湊命名，所以重複貼同一張圖只會存一份；題庫裡不再用到的舊圖會在重建時自動刪除。

### 原始簡報不在 repo 裡

`flashcard_database/` 被列在 `.gitignore`，原始 `.pptx` 只留在這台電腦上，不會上傳到公開的 repo。
換電腦時記得把這個資料夾一起帶過去，否則沒辦法重新抽題（網站本身照常運作，因為圖片已經在 `docs/` 裡了）。

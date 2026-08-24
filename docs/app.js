/* Miller's 閃卡 —— 題庫由 build.py 從 PPTX 產生，這裡只負責出題與記錄熟練度。 */
(() => {
  "use strict";

  const PROGRESS_KEY = "millers-flashcard/progress/v1";
  const PREFS_KEY = "millers-flashcard/prefs/v1";
  const ALL_DECKS = "__all__";
  const MAX_LEVEL = 5;          // 熟練度 0（沒看過）～ 5（很熟）
  const WEAK_LEVEL = 2;         // 這個等級以下算「不熟」
  const AGAIN_GAP = 4;          // 答「不熟」後隔幾張再出現

  const $ = (id) => document.getElementById(id);
  const el = {
    homeView: $("homeView"), studyView: $("studyView"), doneView: $("doneView"),
    deckGrid: $("deckGrid"), homeSummary: $("homeSummary"), buildStamp: $("buildStamp"),
    topbarTitle: $("topbarTitle"), topbarSub: $("topbarSub"),
    backBtn: $("backBtn"), themeBtn: $("themeBtn"),
    progressFill: $("progressFill"), studyCounter: $("studyCounter"), modeSwitch: $("modeSwitch"),
    cardImages: $("cardImages"), cardPrompt: $("cardPrompt"),
    answerFace: $("answerFace"), answerTitle: $("answerTitle"),
    answerDetail: $("answerDetail"), answerNote: $("answerNote"),
    revealBtn: $("revealBtn"), ratingRow: $("ratingRow"),
    prevBtn: $("prevBtn"), skipBtn: $("skipBtn"),
    doneSummary: $("doneSummary"), againBtn: $("againBtn"), weakBtn: $("weakBtn"), homeBtn: $("homeBtn"),
    lightbox: $("lightbox"), lightboxImg: $("lightboxImg"), toast: $("toast"), card: $("card"),
  };

  let decks = [];
  let cardsById = new Map();
  let progress = load(PROGRESS_KEY, {});
  let prefs = load(PREFS_KEY, { mode: "random", theme: "auto" });
  let session = null;
  let toastTimer = null;

  /* ──────────────────────────── 儲存 ──────────────────────────── */

  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
    } catch {
      return { ...fallback };
    }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 無痕模式 */ }
  }

  const levelOf = (id) => progress[id]?.l ?? 0;

  /* ──────────────────────────── 題庫載入 ──────────────────────────── */

  async function loadData() {
    if (window.FLASHCARD_DATA) return window.FLASHCARD_DATA;
    const res = await fetch("data/cards.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function indexData(data) {
    decks = (data.decks || []).filter((d) => d.cards?.length);
    cardsById = new Map();
    for (const deck of decks) {
      for (const card of deck.cards) {
        card.deckId = deck.id;
        card.deckName = deck.name;
        cardsById.set(card.id, card);
      }
    }
    // 題庫更新後，已經不存在的卡片就把紀錄清掉
    let stale = false;
    for (const id of Object.keys(progress)) {
      if (!cardsById.has(id)) { delete progress[id]; stale = true; }
    }
    if (stale) save(PROGRESS_KEY, progress);
  }

  /* ──────────────────────────── 題庫列表 ──────────────────────────── */

  function deckCards(deckId) {
    return deckId === ALL_DECKS ? [...cardsById.values()]
                                : decks.find((d) => d.id === deckId)?.cards ?? [];
  }

  function mastery(cards) {
    if (!cards.length) return { pct: 0, learned: 0, weak: 0 };
    let sum = 0, learned = 0, weak = 0;
    for (const card of cards) {
      const level = levelOf(card.id);
      sum += level;
      if (level > 0) learned += 1;
      if (level <= WEAK_LEVEL) weak += 1;
    }
    return { pct: Math.round((sum / (cards.length * MAX_LEVEL)) * 100), learned, weak };
  }

  function deckButton(id, name, cards, isAll) {
    const { pct, learned } = mastery(cards);
    const node = document.createElement("button");
    node.className = isAll ? "deck all" : "deck";
    node.innerHTML = `
      <span class="deck-name"></span>
      <span class="bar"><i style="width:${pct}%"></i></span>
      <span class="deck-stats"><span>${cards.length} 張</span><span>熟練度 ${pct}%</span></span>
      <span class="deck-stats muted"><span>${learned} 張學過</span></span>`;
    node.querySelector(".deck-name").textContent = name;
    node.addEventListener("click", () => startSession(id, prefs.mode));
    return node;
  }

  function renderHome() {
    session = null;
    show(el.homeView);
    el.backBtn.hidden = true;
    el.topbarTitle.textContent = "Miller's 閃卡";
    el.topbarSub.textContent = "";

    const all = [...cardsById.values()];
    const { pct } = mastery(all);
    el.homeSummary.textContent =
      `${decks.length} 個類型 · ${all.length} 張卡 · 整體熟練度 ${pct}%`;

    el.deckGrid.replaceChildren();
    for (const deck of decks) {
      el.deckGrid.append(deckButton(deck.id, deck.name, deck.cards, false));
    }
    if (decks.length > 1) {
      el.deckGrid.append(deckButton(ALL_DECKS, "全部混合", all, true));
    }
  }

  /* ──────────────────────────── 出題 ──────────────────────────── */

  function shuffle(items) {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function buildQueue(cards, mode) {
    if (mode === "ordered") {
      return [...cards].sort((a, b) =>
        a.deckName.localeCompare(b.deckName) || a.slide - b.slide);
    }
    if (mode === "weak") {
      const weak = cards.filter((c) => levelOf(c.id) <= WEAK_LEVEL);
      return shuffle(weak).sort((a, b) => levelOf(a.id) - levelOf(b.id));
    }
    return shuffle(cards);
  }

  function startSession(deckId, mode) {
    const cards = deckCards(deckId);
    if (!cards.length) return;

    let queue = buildQueue(cards, mode);
    if (!queue.length && mode === "weak") {
      toast("這個題庫已經沒有不熟的卡了，改成全部練一輪");
      mode = "random";
      queue = buildQueue(cards, mode);
    }

    prefs.mode = mode;
    save(PREFS_KEY, prefs);

    session = {
      deckId,
      deckName: deckId === ALL_DECKS ? "全部混合"
                                     : decks.find((d) => d.id === deckId)?.name ?? "",
      mode,
      queue,
      total: queue.length,
      done: new Set(),
      pending: new Set(),   // 答過「不熟」、本輪還要再問一次的卡
      history: [],
      tally: { again: 0, ok: 0, good: 0 },
      revealed: false,
    };

    if (location.hash !== `#${deckId}`) location.hash = `#${deckId}`;
    renderStudy();
  }

  function show(view) {
    for (const v of [el.homeView, el.studyView, el.doneView]) v.hidden = v !== view;
  }

  function renderStudy() {
    const card = session.queue[0];
    if (!card) return renderDone();

    show(el.studyView);
    el.backBtn.hidden = false;
    el.topbarTitle.textContent = session.deckName;
    el.topbarSub.textContent = session.deckId === ALL_DECKS ? "" : card.deckName;

    for (const btn of el.modeSwitch.querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === session.mode));
    }

    const finished = session.done.size;
    el.studyCounter.textContent =
      `${finished} / ${session.total} 完成` +
      (session.pending.size ? ` · ${session.pending.size} 張待複習` : "");
    el.progressFill.style.width = `${(finished / session.total) * 100}%`;

    el.cardImages.replaceChildren();
    for (const image of card.images ?? []) {
      const img = document.createElement("img");
      img.src = image.src;
      img.alt = "題目圖片";
      img.loading = "eager";
      if (image.w) { img.width = image.w; img.height = image.h; }
      img.addEventListener("click", () => openLightbox(image.src));
      el.cardImages.append(img);
    }
    preload(session.queue[1]);

    el.cardPrompt.textContent = card.prompt || "";
    el.cardPrompt.hidden = !card.prompt;

    setRevealed(false);
    el.prevBtn.disabled = session.history.length === 0;
  }

  function preload(card) {
    for (const image of card?.images ?? []) new Image().src = image.src;
  }

  function setRevealed(revealed) {
    session.revealed = revealed;
    el.answerFace.hidden = !revealed;
    el.revealBtn.hidden = revealed;
    el.ratingRow.hidden = !revealed;
    el.skipBtn.hidden = revealed;

    if (!revealed) return;
    const card = session.queue[0];
    el.answerTitle.textContent = card.answer;

    const details = (card.answerDetail || "").split("\n").filter(Boolean);
    el.answerDetail.replaceChildren(...details.map((line) => {
      const li = document.createElement("li");
      li.textContent = line;
      return li;
    }));
    el.answerDetail.hidden = details.length === 0;

    el.answerNote.textContent = card.note || "";
    el.answerNote.hidden = !card.note;
  }

  function reveal() {
    if (session && !session.revealed) setRevealed(true);
  }

  /* ──────────────────────────── 評分 ──────────────────────────── */

  function snapshot() {
    session.history.push({
      queue: [...session.queue],
      done: new Set(session.done),
      pending: new Set(session.pending),
      tally: { ...session.tally },
      entry: JSON.stringify(progress[session.queue[0].id] ?? null),
      cardId: session.queue[0].id,
    });
    if (session.history.length > 60) session.history.shift();
  }

  function rate(rating) {
    if (!session || !session.revealed) return;
    const card = session.queue[0];
    snapshot();

    const current = progress[card.id] ?? { l: 0, s: 0 };
    const level = current.l ?? 0;
    let next = level;
    if (rating === 0) next = Math.max(0, level - 1);
    else if (rating === 1) next = Math.max(1, level);
    else next = Math.min(MAX_LEVEL, level + 1);

    progress[card.id] = { l: next, s: (current.s ?? 0) + 1, t: Date.now() };
    save(PROGRESS_KEY, progress);

    session.queue.shift();
    if (rating === 0) {
      session.tally.again += 1;
      // 不熟的卡先留在本輪，隔幾張後再問一次
      session.pending.add(card.id);
      session.queue.splice(Math.min(AGAIN_GAP, session.queue.length), 0, card);
    } else {
      session.tally[rating === 1 ? "ok" : "good"] += 1;
      session.pending.delete(card.id);
      session.done.add(card.id);
    }
    renderStudy();
  }

  function undo() {
    const previous = session?.history.pop();
    if (!previous) return;
    session.queue = previous.queue;
    session.done = previous.done;
    session.pending = previous.pending;
    session.tally = previous.tally;
    const entry = JSON.parse(previous.entry);
    if (entry) progress[previous.cardId] = entry;
    else delete progress[previous.cardId];
    save(PROGRESS_KEY, progress);
    renderStudy();
    setRevealed(true);
  }

  function skip() {
    if (!session || session.queue.length < 2) return;
    session.queue.push(session.queue.shift());
    renderStudy();
  }

  /* ──────────────────────────── 完成 ──────────────────────────── */

  function renderDone() {
    show(el.doneView);
    el.backBtn.hidden = false;
    el.progressFill.style.width = "100%";
    const { good, ok, again } = session.tally;
    const { pct } = mastery(deckCards(session.deckId));
    el.doneSummary.textContent =
      `${session.total} 張 · 熟 ${good}、普通 ${ok}、需要再看 ${again} 次 · ` +
      `${session.deckName} 熟練度 ${pct}%`;
  }

  /* ──────────────────────────── 雜項 UI ──────────────────────────── */

  function toast(message, onClick) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    el.toast.classList.toggle("tappable", Boolean(onClick));
    el.toast.onclick = onClick ?? null;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, onClick ? 12000 : 2600);
  }

  /* ──────────────────────────── 離線與更新 ──────────────────────────── */

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || location.protocol === "file:") return;

    // 第一次安裝時 clients.claim() 也會觸發 controllerchange，那次不該重載頁面；
    // 只有「本來就在用舊版、換成新版」才需要重新整理。
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });

    navigator.serviceWorker.register("sw.js").then((registration) => {
      const offerUpdate = (worker) => {
        // 只有本來就已經在用快取版本的人才需要提示；第一次安裝不用吵他
        if (worker.state !== "installed" || !navigator.serviceWorker.controller) return;
        toast("有新版題庫，點這裡更新", () => {
          el.toast.hidden = true;
          worker.postMessage("skipWaiting");
        });
      };

      if (registration.waiting) offerUpdate(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => offerUpdate(worker));
      });
    }).catch(() => {/* 離線功能失敗不影響正常使用 */});
  }

  function openLightbox(src) {
    el.lightboxImg.src = src;
    el.lightbox.hidden = false;
  }

  const darkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");

  function applyTheme() {
    const dark = prefs.theme === "dark" ||
      (prefs.theme === "auto" && !!darkQuery?.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }

  function goHome() {
    if (location.hash) location.hash = "";
    else renderHome();
  }

  /* ──────────────────────────── 事件 ──────────────────────────── */

  function wireEvents() {
    el.revealBtn.addEventListener("click", reveal);
    el.card.addEventListener("click", (event) => {
      if (event.target.tagName !== "IMG") reveal();
    });
    el.ratingRow.addEventListener("click", (event) => {
      const button = event.target.closest("[data-rating]");
      if (button) rate(Number(button.dataset.rating));
    });
    el.modeSwitch.addEventListener("click", (event) => {
      const button = event.target.closest("[data-mode]");
      if (button && session) startSession(session.deckId, button.dataset.mode);
    });

    el.prevBtn.addEventListener("click", undo);
    el.skipBtn.addEventListener("click", skip);
    el.backBtn.addEventListener("click", goHome);
    el.homeBtn.addEventListener("click", goHome);
    el.againBtn.addEventListener("click", () => startSession(session.deckId, session.mode));
    el.weakBtn.addEventListener("click", () => startSession(session.deckId, "weak"));

    el.lightbox.addEventListener("click", () => { el.lightbox.hidden = true; });
    el.themeBtn.addEventListener("click", () => {
      prefs.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      save(PREFS_KEY, prefs);
      applyTheme();
    });
    const onSchemeChange = () => { if (prefs.theme === "auto") applyTheme(); };
    // 舊版 Safari 的 MediaQueryList 只有 addListener
    darkQuery?.addEventListener?.("change", onSchemeChange) ??
      darkQuery?.addListener?.(onSchemeChange);

    window.addEventListener("hashchange", route);

    document.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (!el.lightbox.hidden) {
        if (event.key === "Escape") el.lightbox.hidden = true;
        return;
      }
      if (event.key === "Escape") return goHome();
      if (!session || el.studyView.hidden) return;

      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        return session.revealed ? rate(2) : reveal();
      }
      if (["1", "2", "3"].includes(event.key)) return rate(Number(event.key) - 1);
      if (event.key === "ArrowLeft") return undo();
      if (event.key === "ArrowRight") return session.revealed ? rate(1) : skip();
    });
  }

  function route() {
    const deckId = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (!deckId) return renderHome();

    const known = deckId === ALL_DECKS ? cardsById.size > 0
                                       : decks.some((d) => d.id === deckId);
    if (!known) { location.hash = ""; return renderHome(); }
    if (!session || session.deckId !== deckId) startSession(deckId, prefs.mode);
  }

  /* ──────────────────────────── 啟動 ──────────────────────────── */

  applyTheme();
  wireEvents();
  registerServiceWorker();

  loadData().then((data) => {
    indexData(data);
    if (!decks.length) {
      el.homeSummary.textContent =
        "題庫是空的。把 .pptx 放進 flashcard_database 資料夾，再執行 build.py。";
      show(el.homeView);
      return;
    }
    if (data.generatedAt) {
      const stamp = new Date(data.generatedAt);
      el.buildStamp.textContent = `題庫更新於 ${stamp.toLocaleString("zh-TW", {
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit",
      })}`;
    }
    route();
  }).catch((error) => {
    el.homeSummary.textContent = `題庫載入失敗：${error.message}`;
    show(el.homeView);
  });
})();

/* 나란히 뉴스 — 보기 전용 정적 사이트 (v3)
   페이지 종류는 <body data-page="list|issue|about|principles"> 로 구분합니다. */
(() => {
  "use strict";
  const CFG = window.SITE_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $("#app");
  const PAGE = document.body.dataset.page || "list";
  const isMobile = () => window.matchMedia("(max-width: 640px)").matches;

  // 예전 주소(#/i/…, #/about) → 새 주소로 이동
  const h = location.hash;
  if (h.startsWith("#/i/")) { location.replace(`i/${h.slice(4)}.html`); return; }
  if (h === "#/about") { location.replace("principles.html"); return; }

  let META = null;
  const store = {
    get(k, d) { try { const v = localStorage.getItem("nr:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("nr:" + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  let blind = store.get("blind", false);
  let revealed = false;
  let alias = {};

  // ───────── 유틸 ─────────
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (iso, withTime = true) => {
    if (!iso) return "";
    const o = { timeZone: "Asia/Seoul", month: "long", day: "numeric" };
    if (withTime) Object.assign(o, { hour: "numeric", minute: "2-digit" });
    return new Date(iso).toLocaleString("ko-KR", o);
  };
  const fmtTime = (d) => d.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  const ago = (iso) => {
    const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (m < 1) return "방금";
    if (m < 60) return `${m}분 전`;
    const hr = Math.floor(m / 60);
    if (hr < 24) return `${hr}시간 전`;
    const d = Math.floor(hr / 24);
    return d < 7 ? `${d}일 전` : fmt(iso, false);
  };
  const fmtDay = (d, weekday = true) => new Date(`${d}T12:00:00+09:00`).toLocaleDateString("ko-KR",
    Object.assign({ timeZone: "Asia/Seoul", month: "long", day: "numeric" }, weekday ? { weekday: "short" } : {}));
  const todayKST = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const kstDay = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const hidden = () => blind && !revealed;
  const realName = (k) => (META.channels.find((c) => c.key === k) || {}).name || k;
  const chName = (k) => hidden() ? (alias[k] || "방송사 ?") : realName(k);
  const anonTitle = (t) => {
    if (!hidden()) return t;
    let s = t.replace(/#\S+/g, "");
    [...(META.brand_words || [])].sort((a, b) => b.length - a.length).forEach((w) => { s = s.split(w).join(""); });
    s = s.replace(/\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\.?/g, "").replace(/\[[\s/|·,]*\]|\([\s/|·,]*\)/g, "");
    return s.replace(/(\s*[/|]\s*)+$/, "").replace(/\s{2,}/g, " ").trim();
  };
  const chips = (keys) => `<span class="chips">${(keys || []).map((k) => `<span class="chip">${esc(chName(k))}</span>`).join("")}</span>`;
  const newAliases = (keys) => { alias = {}; keys.forEach((k, i) => { alias[k] = `방송사 ${i + 1}`; }); };
  const getJSON = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const thumbUrl = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
  const thumb = (id, cls = "") => (META.mock || !id)
    ? `<span class="thumb ${cls} thumb-empty" aria-hidden="true">▶</span>`
    : `<span class="thumb ${cls} ${hidden() ? "thumb-blind" : ""}"><img src="${thumbUrl(id)}" alt="" loading="lazy" onerror="this.parentNode.classList.add('thumb-empty');this.remove()"><i aria-hidden="true">▶</i></span>`;
  const kwChips = (kws, n = 6) => (kws || []).slice(0, n).map((k) => `<a class="kw-chip" href="./?q=${encodeURIComponent(k)}">${esc(k)}</a>`).join("");

  // 다음 자동 수집 예상 시각 (.github/workflows/update.yml 의 cron 과 같아야 함)
  function nextUpdate() {
    const hours = CFG.UPDATE_UTC_HOURS || [0, 6, 12, 18], minute = CFG.UPDATE_UTC_MINUTE ?? 17;
    const now = new Date();
    for (let add = 0; add < 2; add++) {
      for (const hr of hours) {
        const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, hr, minute));
        if (t > now) return t;
      }
    }
    return null;
  }
  const updateLine = () => {
    const n = nextUpdate();
    return `<span class="upd"><b>${esc(ago(META.generated_at))} 갱신</b> (${esc(fmt(META.generated_at))})${n ? ` · 다음 갱신 약 ${esc(fmtTime(n))}` : ""}</span>`;
  };

  // ───────── 다크모드·글씨 크기 ─────────
  function applyPrefs() {
    const d = document.documentElement;
    const theme = store.get("theme", "auto");
    if (theme === "auto") delete d.dataset.theme; else d.dataset.theme = theme;
    d.dataset.font = String(store.get("font", 0));
    const dark = theme === "dark" || (theme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const tb = $("#theme-btn");
    if (tb) { tb.textContent = dark ? "☀" : "☾"; tb.title = dark ? "밝은 화면으로" : "어두운 화면으로"; tb.setAttribute("aria-label", tb.title); }
    const fb = $("#font-btn");
    if (fb) { const f = store.get("font", 0); fb.textContent = ["가", "가+", "가++"][f]; fb.title = `글씨 크기 (${["보통", "크게", "아주 크게"][f]})`; fb.setAttribute("aria-label", fb.title); }
  }
  function initPrefs() {
    if (!$("#theme-btn") || !$("#font-btn")) return; // 예전 페이지 틀(다음 자동 실행 전)에서는 건너뜀
    $("#theme-btn").onclick = () => {
      const dark = document.documentElement.dataset.theme === "dark" ||
        (!document.documentElement.dataset.theme && window.matchMedia("(prefers-color-scheme: dark)").matches);
      store.set("theme", dark ? "light" : "dark");
      applyPrefs();
    };
    $("#font-btn").onclick = () => { store.set("font", (store.get("font", 0) + 1) % 3); applyPrefs(); };
    applyPrefs();
  }

  // ───────── 시청 분포 ─────────
  function renderBalance() {
    // 첫 화면에서는 대표 영역 아래 자리(#balance-slot)에, 기록이 있을 때만 보여줌
    const slot = $("#balance-slot");
    if (slot) $("#balance").innerHTML = "";
    const el = slot || $("#balance");
    if (PAGE === "about" || PAGE === "principles") { el.innerHTML = ""; return; }
    const views = store.get("views", {});
    const total = Object.values(views).reduce((a, b) => a + b, 0);
    if (!total && slot) { el.innerHTML = ""; return; }
    if (!total) {
      el.innerHTML = `<div class="balance-card"><span class="balance-label">내가 열어본 방송사</span><span class="balance-note">영상을 열어보면 어느 방송사 영상을 주로 봤는지 여기에 쌓입니다. (이 브라우저에만 저장)</span></div>`;
      return;
    }
    const max = Math.max(...META.channels.map((c) => views[c.key] || 0), 1);
    const bars = META.channels.map((c) => {
      const n = views[c.key] || 0;
      return `<div class="balance-bar" title="${blind ? "" : esc(c.name) + " "}${n}회"><i style="height:${Math.round((n / max) * 30) + 2}px"></i><span>${blind ? "·" : esc(c.name)}</span></div>`;
    }).join("");
    const seen = META.channels.filter((c) => views[c.key]).length;
    el.innerHTML = `<div class="balance-card">
      <span class="balance-label">내가 열어본 방송사<br><b>${seen} / ${META.channels.length}곳</b> · ${total}회</span>
      <div class="balance-bars" aria-hidden="true">${bars}</div>
      <button class="btn-ghost" id="balance-reset">초기화</button></div>`;
    $("#balance-reset").onclick = () => { store.set("views", {}); renderBalance(); };
  }

  // ───────── 플레이어 ─────────
  function openPlayer(videoId, title, ch) {
    const f = $("#player-iframe");
    if (META.mock) {
      f.removeAttribute("src");
      f.srcdoc = `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#111;color:#ccc;font-family:sans-serif">예시 데이터라 재생할 영상이 없습니다</body>`;
    } else {
      f.removeAttribute("srcdoc");
      f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&playsinline=1`;
    }
    $("#player-title").textContent = `${chName(ch)} · ${anonTitle(title)}`;
    $("#player-blind").hidden = !hidden();
    $("#player").hidden = false;
    const views = store.get("views", {});
    views[ch] = (views[ch] || 0) + 1;
    store.set("views", views);
    renderBalance();
  }
  function closePlayer() { $("#player").hidden = true; const f = $("#player-iframe"); f.removeAttribute("src"); f.removeAttribute("srcdoc"); }
  $("#player-close").onclick = closePlayer;
  $("#player").addEventListener("click", (e) => { if (e.target.id === "player") closePlayer(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePlayer(); });

  // ───────── 공유 ─────────
  async function share(title) {
    const url = location.href.split("#")[0].split("?")[0];
    if (navigator.share && isMobile()) {
      try { await navigator.share({ title, url }); return "shared"; } catch (e) { if (e.name === "AbortError") return "cancel"; }
    }
    try { await navigator.clipboard.writeText(url); return "copied"; }
    catch { prompt("아래 주소를 복사하세요", url); return "prompt"; }
  }

  // ───────── 검색 자동완성 ─────────
  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const choseong = (s) => [...s].map((c) => {
    const code = c.charCodeAt(0) - 0xac00;
    return code >= 0 && code < 11172 ? CHO[Math.floor(code / 588)] : c;
  }).join("");
  const isChoQuery = (q) => /^[ㄱ-ㅎ\s]+$/.test(q);

  function buildSuggest(entries) {
    const kw = new Map();
    entries.forEach((e, idx) => {
      const recency = 1 / (1 + idx / 20); // 최근 쟁점일수록 가중치
      (e.k || []).forEach((k) => {
        const o = kw.get(k) || { term: k, n: 0, score: 0 };
        o.n += 1; o.score += 1 + recency;
        kw.set(k, o);
      });
    });
    const kws = [...kw.values()].map((o) => ({ ...o, type: "kw", cho: choseong(o.term).replace(/\s/g, "") }));
    const titles = entries.map((e) => ({ type: "issue", term: e.t, id: e.id, cho: choseong(e.t).replace(/\s/g, ""), score: 0 }));
    return { kws, titles };
  }
  function suggest(S, q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const cho = isChoQuery(q);
    const qq = q.replace(/\s/g, "");
    const hit = (o) => cho ? o.cho.includes(qq) : o.term.toLowerCase().includes(q);
    const starts = (o) => (cho ? o.cho.startsWith(qq) : o.term.toLowerCase().startsWith(q)) ? 1 : 0;
    const k = S.kws.filter(hit).sort((a, b) => starts(b) - starts(a) || b.score - a.score).slice(0, 5);
    const t = S.titles.filter(hit).slice(0, 8 - k.length);
    return [...k, ...t];
  }
  function attachAutocomplete(input, onPick, getEntries) {
    const box = document.createElement("ul");
    box.className = "ac"; box.id = "ac-list"; box.setAttribute("role", "listbox"); box.hidden = true;
    input.parentNode.appendChild(box);
    input.setAttribute("role", "combobox"); input.setAttribute("aria-controls", "ac-list"); input.setAttribute("aria-autocomplete", "list");
    let items = [], active = -1, S = null;
    const close = () => { box.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); };
    const draw = () => {
      box.innerHTML = items.map((o, i) => `<li role="option" id="ac-${i}" class="${i === active ? "on" : ""}" data-i="${i}">
        <span class="ac-type">${o.type === "kw" ? "키워드" : "쟁점"}</span><span class="ac-term">${esc(o.term)}</span>${o.type === "kw" ? `<span class="ac-n">${o.n}건</span>` : ""}</li>`).join("");
      box.hidden = !items.length;
      input.setAttribute("aria-expanded", String(!!items.length));
      if (active >= 0) input.setAttribute("aria-activedescendant", `ac-${active}`); else input.removeAttribute("aria-activedescendant");
    };
    const refresh = async () => {
      if (!S) S = buildSuggest(await getEntries());
      items = suggest(S, input.value); active = -1; draw();
    };
    input.addEventListener("input", refresh);
    input.addEventListener("focus", () => { if (input.value) refresh(); });
    input.addEventListener("keydown", (e) => {
      if (box.hidden || e.isComposing) return;
      if (e.key === "ArrowDown") { e.preventDefault(); active = (active + 1) % items.length; draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = (active - 1 + items.length) % items.length; draw(); }
      else if (e.key === "Enter" && active >= 0) { e.preventDefault(); const o = items[active]; close(); onPick(o); }
      else if (e.key === "Escape") close();
    });
    box.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li"); if (!li) return;
      e.preventDefault(); const o = items[+li.dataset.i]; close(); onPick(o);
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
    return { reset: () => { S = null; }, close };
  }

  // ───────── 목록 ─────────
  const TABS = () => ["HOT", "전체", ...(META.categories || ["정치", "경제", "사회", "국제·안보"]), "이번 주"];
  const PAGE_N = 20;
  let RECENT = [], ARCHIVE = null;
  async function loadArchive() {
    if (ARCHIVE) return ARCHIVE;
    try { ARCHIVE = await getJSON("data/index-archive.json"); } catch { ARCHIVE = []; }
    return ARCHIVE;
  }

  function covRow(e) {
    const n = META.channels.length;
    const cells = blind
      ? META.channels.map((_, k) => `<span class="cov-cell ${k < e.ch.length ? "on" : ""}">&nbsp;</span>`).join("")
      : META.channels.map((c) => `<span class="cov-cell ${e.ch.includes(c.key) ? "on" : ""}" title="${esc(c.name)}">${esc(c.name)}</span>`).join("");
    return `<div class="cov-row" aria-label="${e.ch.length}곳 보도">${cells}<span class="cov-count">${e.ch.length} / ${n}곳</span></div>`;
  }
  function card(e, big = false) {
    const isToday = kstDay(e.u) === todayKST();
    return `<article class="issue-card ${big ? "big" : ""}">
      <a class="card-link" href="i/${encodeURIComponent(e.id)}.html" aria-label="${esc(e.t)}"></a>
      ${thumb(e.th && e.th.length ? pick(e.th) : null, "card-thumb")}
      <div class="card-body">
        <div class="card-top">${e.hot ? `<span class="badge badge-hot">HOT ${e.hot}</span>` : ""}${e.cat ? `<span class="badge">${esc(e.cat)}</span>` : ""}${isToday ? `<span class="badge badge-dark">오늘</span>` : ""}${e.n >= 2 ? `<span class="badge">${e.n}일째</span>` : ""}</div>
        <h2>${esc(e.t)}</h2>
        <div class="issue-sub"><span>${esc(ago(e.u))} 갱신</span>${e.hot ? `<span>최근 24시간 ${e.h24}곳 보도</span>` : ""}</div>
        ${e.s ? `<p class="snippet">${esc(e.s)}</p>` : ""}
        ${e.k && e.k.length ? `<div class="kw-row">${kwChips(e.k, big ? 6 : 4)}</div>` : ""}
        ${covRow(e)}
      </div>
    </article>`;
  }
  function row(e) {
    return `<a class="issue-row" href="i/${encodeURIComponent(e.id)}.html">
      <span class="row-title">${esc(e.t)}</span>
      <span class="row-meta">${e.ch.length}/${META.channels.length}곳${e.n >= 2 ? ` · ${e.n}일째` : ""} · ${esc(ago(e.u))}</span></a>`;
  }

  async function renderList() {
    newAliases(shuffle(META.channels.map((c) => c.key)));
    try { RECENT = await getJSON("data/index-recent.json"); } catch { RECENT = []; }
    const params = new URLSearchParams(location.search);
    const q0 = params.get("q") || "";
    let tab = TABS().includes(params.get("tab")) ? params.get("tab") : "HOT";
    let shown = PAGE_N;

    app.innerHTML = `
      <section class="hero" aria-label="사이트 소개">
        <div class="hero-mark" aria-hidden="true"><i></i><i></i></div>
        <div class="hero-text">
          <h1>${esc(CFG.SITE_NAME || "나란히 뉴스")}</h1>
          <p class="hero-tag">${esc(CFG.SITE_TAGLINE || "같은 쟁점, 여러 방송사의 보도를 나란히")}</p>
        </div>
        <div class="hero-cells" aria-hidden="true">${[1, 1, 0, 1, 1, 0, 1, 0, 1].map((on, k) => `<span class="${on ? "on" : ""}" style="--d:${k * 70}ms"></span>`).join("")}</div>
        <p class="hero-cap">판단은 읽는 사람의 몫입니다 <a href="about.html">이 사이트에 대해 →</a></p>
      </section>
      <p class="upd-line">${updateLine()}</p>
      <div id="balance-slot" class="balance-slot"></div>
      <form class="search" role="search" id="search-form" autocomplete="off">
        <div class="search-wrap">
          <input type="search" id="q" placeholder="쟁점·인물·기관 검색 (초성도 가능: ㅈㅎㄷ)" value="${esc(q0)}" aria-label="검색어">
        </div>
        <button class="btn" type="submit">검색</button>
      </form>
      <nav class="tabs" id="tabs" role="tablist" aria-label="분야"></nav>
      <div class="toolbar"><span id="count"></span>
        <label id="single-wrap"><input type="checkbox" id="show-single"> 한 곳에서만 수집된 쟁점도 보기</label></div>
      <div id="list"></div>
      <div class="more-wrap"><button class="btn secondary" id="more" hidden>더 보기</button></div>
      <p class="section-note list-foot" id="list-foot"></p>`;

    renderBalance();
    const showSingle = $("#show-single");
    showSingle.checked = store.get("showSingle", false);
    const base = () => RECENT.filter((e) => showSingle.checked || e.ch.length >= 2);
    const weekCut = Date.now() - 7 * 864e5;
    const inTab = (t) => {
      const b = base();
      if (t === "HOT") return RECENT.filter((e) => e.hot).sort((a, b) => a.hot - b.hot);
      if (t === "전체") return b;
      if (t === "이번 주") return b.filter((e) => new Date(e.u) >= weekCut);
      return b.filter((e) => e.cat === t);
    };
    const drawTabs = () => {
      $("#tabs").innerHTML = TABS().map((t) => {
        const n = t === "HOT" ? "" : ` <span class="tab-n">${inTab(t).length}</span>`;
        return `<button role="tab" data-tab="${esc(t)}" aria-selected="${t === tab}" class="${t === "HOT" ? "tab-hot" : ""}">${t === "HOT" ? "🔥 HOT" : esc(t)}${n}</button>`;
      }).join("");
      $$("#tabs button").forEach((b) => b.onclick = () => {
        tab = b.dataset.tab; shown = PAGE_N; $("#q").value = "";
        const url = new URL(location.href); url.searchParams.delete("q");
        if (tab === "HOT") url.searchParams.delete("tab"); else url.searchParams.set("tab", tab);
        history.replaceState(null, "", url);
        update();
      });
      const sel = $("#tabs [aria-selected=true]"); if (sel) sel.scrollIntoView({ block: "nearest", inline: "center" });
    };

    const update = async () => {
      const q = $("#q").value.trim();
      const url = new URL(location.href);
      if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
      history.replaceState(null, "", url);
      $("#tabs").hidden = !!q;
      $("#more").hidden = true;
      $("#single-wrap").hidden = !!q || tab === "HOT";
      if (!q) drawTabs();
      let html = "", label = "", foot = "";

      if (q) {
        const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
        const all = RECENT.concat(await loadArchive());
        const cho = isChoQuery(q);
        const list = all.filter((e) => {
          const hay = `${e.t} ${(e.k || []).join(" ")} ${e.s} ${e.vt}`.toLowerCase();
          return cho ? choseong(`${e.t}${(e.k || []).join("")}`).replace(/\s/g, "").includes(q.replace(/\s/g, "")) : tokens.every((t) => hay.includes(t));
        });
        label = `‘${esc(q)}’ 검색 결과 ${list.length}개 <button class="btn-ghost" id="clear-q" type="button">검색 지우기</button>`;
        html = list.slice(0, shown).map((e) => card(e)).join("") || `<div class="empty">검색 결과가 없습니다. 다른 단어로 찾아보세요.</div>`;
        $("#more").hidden = list.length <= shown;
      } else if (tab === "HOT") {
        const hot = inTab("HOT");
        const todayRest = base().filter((e) => !e.hot && kstDay(e.u) === todayKST());
        label = `최근 24시간 동안 가장 많은 방송사(${META.rules.hot_min_channels || 3}곳 이상)가 보도한 쟁점`;
        html = (hot.length ? `<div class="hot-grid">${hot.map((e) => card(e, true)).join("")}</div>`
          : `<div class="empty">지금은 HOT 기준(최근 24시간 동안 ${META.rules.hot_min_channels || 3}곳 이상 보도)을 넘는 쟁점이 없습니다.</div>`)
          + (todayRest.length ? `<h2 class="list-h">오늘 갱신된 다른 쟁점 <span class="tab-n">${todayRest.length}</span></h2><div class="rows">${todayRest.slice(0, shown - 10).map(row).join("")}</div>` : "");
        $("#more").hidden = todayRest.length <= shown - 10;
        foot = `HOT은 조회수가 아니라 ‘보도한 방송사 수’로 정합니다. <a href="principles.html#hot">기준 보기</a>`;
      } else if (tab === "이번 주") {
        const list = inTab("이번 주");
        label = `지난 7일 쟁점 ${list.length}개 · 분야별로 보도한 방송사가 많은 순`;
        const cats = [...(META.categories || []), ""];
        html = cats.map((c) => {
          const g = list.filter((e) => (e.cat || "") === c).sort((a, b) => b.ch.length - a.ch.length || b.n - a.n);
          if (!g.length) return "";
          return `<section class="week-group"><h2 class="list-h">${esc(c || "기타")} <span class="tab-n">${g.length}</span></h2>
            <div class="rows">${g.slice(0, 8).map(row).join("")}</div>
            ${g.length > 8 && c ? `<button class="btn-ghost week-more" data-tab="${esc(c)}">${esc(c)} 전체 보기</button>` : ""}</section>`;
        }).join("") || `<div class="empty">지난 7일 동안의 쟁점이 없습니다.</div>`;
      } else {
        const list = inTab(tab);
        label = `${tab === "전체" ? "최근" : esc(tab) + " ·"} ${META.rules.recent_days}일 쟁점 ${list.length}개`;
        html = list.slice(0, shown).map((e) => card(e)).join("") || `<div class="empty">아직 표시할 쟁점이 없습니다.</div>`;
        $("#more").hidden = list.length <= shown;
        foot = "그보다 오래된 쟁점은 검색으로 찾을 수 있습니다.";
      }
      $("#count").innerHTML = label;
      $("#list").innerHTML = `<div class="issues">${html}</div>`;
      $("#list-foot").innerHTML = foot;
      const cq = $("#clear-q"); if (cq) cq.onclick = () => { $("#q").value = ""; update(); };
      $$(".week-more").forEach((b) => b.onclick = () => { $(`#tabs [data-tab="${b.dataset.tab}"]`).click(); window.scrollTo({ top: 0 }); });
      // 카드 안의 키워드 누르면 그 단어로 검색
      $$("#list .kw-chip").forEach((a) => a.onclick = (ev) => {
        ev.preventDefault(); $("#q").value = a.textContent; shown = PAGE_N; update(); window.scrollTo({ top: 0, behavior: "smooth" });
      });
    };

    const ac = attachAutocomplete($("#q"), (o) => {
      if (o.type === "issue") { location.href = `i/${encodeURIComponent(o.id)}.html`; return; }
      $("#q").value = o.term; shown = PAGE_N; update();
    }, async () => RECENT.concat(await loadArchive()));
    let timer;
    $("#search-form").onsubmit = (e) => { e.preventDefault(); ac.close(); shown = PAGE_N; update(); };
    $("#q").addEventListener("input", (e) => {
      if (e.isComposing) return;
      clearTimeout(timer); timer = setTimeout(() => { shown = PAGE_N; update(); }, 400);
    });
    $("#q").addEventListener("compositionend", () => { clearTimeout(timer); timer = setTimeout(() => { shown = PAGE_N; update(); }, 400); });
    $("#more").onclick = () => { shown += PAGE_N; update(); };
    showSingle.onchange = () => { store.set("showSingle", showSingle.checked); shown = PAGE_N; update(); };
    update();
  }

  // ───────── 쟁점 상세 ─────────
  let ISSUE = null, DAY = null, BASE_ORDER = [], SEL = [], SELECTING = false;
  async function renderIssue() {
    const id = document.body.dataset.issue;
    try { ISSUE = await getJSON(`data/issues/${encodeURIComponent(id)}.json`); }
    catch { app.innerHTML = `<a class="back" href="./">← 쟁점 목록</a><div class="empty">쟁점을 찾을 수 없습니다. 보관 기간(${META.rules.archive_days}일)이 지났을 수 있습니다.</div>`; return; }
    BASE_ORDER = shuffle(META.channels.map((c) => c.key));
    newAliases(BASE_ORDER);
    const withCov = ISSUE.days.filter((d) => Object.keys(d.coverage).length);
    DAY = (withCov[withCov.length - 1] || ISSUE.days[ISSUE.days.length - 1] || {}).date || "all";
    drawIssue();
  }

  function dayCoverage() {
    if (DAY !== "all") return (ISSUE.days.find((d) => d.date === DAY) || { coverage: {} }).coverage;
    const all = {};
    ISSUE.days.forEach((d) => Object.entries(d.coverage).forEach(([k, l]) => { (all[k] = all[k] || []).push(...l); }));
    Object.values(all).forEach((l) => l.sort((a, b) => b.published_at.localeCompare(a.published_at)));
    return all;
  }

  function comparePanel(cov, a) {
    if (SEL.length < 2) return "";
    const per = (a && a.per_channel) || {};
    const cols = SEL.map((k) => {
      const v = (cov[k] || [])[0];
      const facts = a ? a.partial_facts.filter((p) => p.channels.includes(k)) : [];
      const frames = a ? a.framing_differences.flatMap((f) => f.positions.filter((p) => p.channels.includes(k)).map((p) => ({ point: f.point, d: p.description }))) : [];
      return `<div class="cmp-col">
        <h3>${esc(chName(k))}</h3>
        ${v ? `<button class="cmp-video" data-play="${esc(v.id)}" data-ch="${esc(k)}" data-title="${esc(v.title)}">${thumb(v.id, "cmp-thumb")}<span>${esc(anonTitle(v.title))}</span></button>` : ""}
        ${per[k] ? `<p class="cmp-one"><b>AI 한 줄</b> ${esc(per[k])}</p>` : ""}
        ${facts.length ? `<div class="cmp-sub"><b>일부만 다룬 사실 중 이 방송사가 다룬 것</b><ul>${facts.map((p) => `<li>${esc(p.fact)}</li>`).join("")}</ul></div>` : ""}
        ${frames.length ? `<div class="cmp-sub"><b>해석·강조</b><ul>${frames.map((f) => `<li><span class="cmp-point">${esc(f.point)}</span> ${esc(f.d)}</li>`).join("")}</ul></div>` : ""}
        ${!a ? `<p class="section-note">이날은 AI 비교가 없어 영상만 보여줍니다.</p>` : ""}
      </div>`;
    }).join("");
    return `<section class="section cmp" id="cmp">
      <h2>골라서 비교 <span class="ai-tag">AI 비교 결과를 방송사별로 다시 모은 것</span><button class="btn-ghost cmp-close" id="cmp-close">비교 닫기</button></h2>
      <div class="cmp-grid cols-${SEL.length}">${cols}</div>
      <p class="section-note">고르지 않은 방송사의 보도도 아래 매트릭스에서 함께 확인해 보세요.</p>
    </section>`;
  }

  function drawIssue() {
    const i = ISSUE;
    const allCh = new Set(); i.days.forEach((d) => Object.keys(d.coverage).forEach((k) => allCh.add(k)));
    const dayObj = i.days.find((d) => d.date === DAY);
    const a = DAY === "all" ? null : (dayObj || {}).analysis;
    const cov = dayCoverage();
    const per = (a && a.per_channel) || {};
    const multi = i.days.length >= 2;
    const mobile = isMobile();
    const yKST = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
    const pendingMsg = (d, n) => n < 2 ? "한 곳의 영상만 수집되어 비교 없음" : (d < yKST ? "비교 분석 없음" : "비교 분석 대기 중");
    SEL = SEL.filter((k) => cov[k]);

    const timeline = multi ? `<section class="section">
      <h2>지금까지의 경과 ${i.progress ? `<span class="ai-tag">AI 자동 생성 · 공통 사실만 사용</span>` : ""}</h2>
      ${i.progress ? `<p class="summary">${esc(i.progress.overview)}</p>` : `<p class="section-note">비교 분석이 이틀 이상 쌓이면 경과 요약이 여기에 표시됩니다.</p>`}
      <ol class="timeline">${i.days.map((d) => {
        const n = Object.keys(d.coverage).length;
        const line = d.analysis ? esc(d.analysis.headline || d.analysis.summary) : (n ? pendingMsg(d.date, n) : "");
        return `<li class="${d.date === DAY ? "active" : ""}">
          <button class="tl-btn" data-day="${d.date}" aria-pressed="${d.date === DAY}">
            <span class="tl-date">${esc(fmtDay(d.date))}</span><span class="tl-line">${line}</span><span class="tl-n">${n}곳</span>
          </button></li>`;
      }).join("")}</ol>
      <p class="section-note">날짜를 누르면 그날의 보도와 AI 비교를 아래에서 볼 수 있습니다.</p>
    </section>` : "";

    const tabs = multi ? `<div class="day-tabs" role="tablist" aria-label="날짜 선택">
      ${i.days.map((d) => `<button role="tab" data-day="${d.date}" aria-selected="${d.date === DAY}">${esc(fmtDay(d.date, false))}</button>`).join("")}
      <button role="tab" data-day="all" aria-selected="${DAY === "all"}">전체 기간</button></div>` : "";

    const covered = BASE_ORDER.filter((k) => cov[k]);
    const missing = BASE_ORDER.filter((k) => !cov[k]);
    const rows = covered.map((k) => {
      const vids = cov[k];
      const v = vids[0];
      const more = vids.length > 1
        ? `<details class="more"><summary>다른 영상 ${vids.length - 1}개</summary><ul>${vids.slice(1).map((o) =>
            `<li><a href="#" data-play="${esc(o.id)}" data-ch="${esc(k)}" data-title="${esc(o.title)}">${esc(anonTitle(o.title))}</a> <span>${esc(fmt(o.published_at))}</span></li>`).join("")}</ul></details>` : "";
      const checked = SEL.includes(k);
      return `<div class="mrow ${SELECTING ? "selecting" : ""} ${checked ? "checked" : ""}">
        ${SELECTING ? `<label class="msel"><input type="checkbox" data-sel="${esc(k)}" ${checked ? "checked" : ""} ${!checked && SEL.length >= 3 ? "disabled" : ""}><span class="sr">${esc(chName(k))} 선택</span></label>` : ""}
        <button class="mthumb" data-play="${esc(v.id)}" data-ch="${esc(k)}" data-title="${esc(v.title)}" aria-label="${esc(chName(k))} 영상 재생">${thumb(v.id)}</button>
        <div class="mbody">
          <div class="mhead"><b class="mch">${esc(chName(k))}</b>${vids.length > 1 ? `<span class="mcount">영상 ${vids.length}</span>` : ""}<span class="mtime">${esc(fmt(v.published_at))}</span></div>
          <div class="mtitle">${esc(anonTitle(v.title))}</div>
          ${per[k] ? `<div class="mone">AI 한 줄 · ${esc(per[k])}</div>` : ""}
          ${more}
        </div>
      </div>`;
    }).join("");
    const dayLabel = DAY === "all" ? "전체 기간" : fmtDay(DAY);

    let analysisHtml;
    if (a) {
      const excluded = covered.filter((k) => !a.analyzed_channels.includes(k));
      const open = mobile ? "" : "open";
      analysisHtml = `<section class="section">
        <h2>AI 비교 · ${esc(dayLabel)} <span class="ai-tag">AI 자동 생성 · 오류가 있을 수 있음</span></h2>
        <p class="section-note">AI에게는 방송사 이름을 가린 채 그날의 영상만 보여주고 비교하게 했습니다. 방송사 표시는 분석이 끝난 뒤 붙인 것입니다.</p>
        <details class="fold" open><summary>공통으로 전한 사실 <span class="tab-n">${a.common_facts.length}</span></summary>
          ${a.common_facts.length ? `<ul class="facts">${a.common_facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}</details>
        <details class="fold" ${open}><summary>일부만 다룬 사실 <span class="tab-n">${a.partial_facts.length}</span></summary>
          <p class="section-note">다른 방송사가 이 사실을 부정했다는 뜻이 아니라, 수집된 영상에서 다루지 않았다는 뜻입니다.</p>
          ${a.partial_facts.length ? `<ul class="facts">${a.partial_facts.map((p) => `<li><span>${esc(p.fact)}</span>${chips(p.channels)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}</details>
        <details class="fold" ${open}><summary>해석·강조가 갈린 지점 <span class="tab-n">${a.framing_differences.length}</span></summary>
          ${a.framing_differences.length ? a.framing_differences.map((f) => `<div class="frame"><div class="frame-point">${esc(f.point)}</div>
            <div class="positions">${f.positions.map((p) => `<div class="position">${chips(p.channels)}<div>${esc(p.description)}</div></div>`).join("")}</div></div>`).join("") : `<p class="section-note">뚜렷한 차이가 발견되지 않았습니다.</p>`}</details>
        ${a.caution ? `<div class="caution"><b>분석의 한계</b> · ${esc(a.caution)}</div>` : ""}
        <div class="analysis-foot">분석에 포함: ${a.analyzed_channels.map((k) => esc(chName(k))).join(", ")}${excluded.length ? ` · 영상 길이 한도 또는 분석 이후 수집으로 제외: ${excluded.map((k) => esc(chName(k))).join(", ")}` : ""} · ${esc(fmt(a.analyzed_at))} 분석 · 모델 ${esc(a.model)}</div>
      </section>`;
    } else {
      const msg = DAY === "all" ? "날짜를 고르면 그날의 AI 비교를 볼 수 있습니다."
        : covered.length < 2 ? "이날은 한 곳의 영상만 수집되어 비교할 대상이 없습니다."
        : DAY < yKST ? "이날의 보도는 비교 분석되지 않았습니다. (분석은 수집 당일과 다음 날까지만 진행합니다.)"
        : `비교 분석 대기 중입니다. 같은 쟁점은 ${META.rules.analyze_interval_hours}시간에 한 번씩 분석합니다.`;
      analysisHtml = `<section class="section"><h2>AI 비교 · ${esc(dayLabel)}</h2><p class="section-note" style="margin:0">${msg}</p></section>`;
    }

    app.innerHTML = `
      <a class="back" href="./">← 쟁점 목록</a>
      <div class="issue-head">
        <div class="card-top">${i.category ? `<span class="badge">${esc(i.category)}</span>` : ""}${multi ? `<span class="badge">${i.days.length}일째</span>` : ""}</div>
        <h1>${esc(i.title)}</h1>
        <div class="issue-sub"><span><b>${esc(ago(i.updated_at))} 갱신</b> (${esc(fmt(i.updated_at))})</span><span>처음 수집 ${esc(fmt(i.created_at))}</span><span>${allCh.size} / ${META.channels.length}곳 보도</span></div>
        ${i.keywords.length ? `<div class="kw-row">${kwChips(i.keywords, 8)}</div>` : ""}
        <div class="row-actions">
          <button class="btn share-btn" id="share">공유하기</button>
          ${hidden() ? `<button class="btn secondary" id="reveal">방송사 이름 공개</button>` : ""}
        </div>
      </div>
      ${timeline}
      <div id="day-view">
        ${tabs}
        ${a ? `<section class="section"><h2>한눈에 보기 · ${esc(dayLabel)} <span class="ai-tag">AI 자동 생성</span></h2>
          <p class="summary">${esc(a.summary)}</p>
          ${a.background ? `<div class="background"><b>배경</b> <span class="bg-note">영상에서 설명된 내용</span><p>${esc(a.background)}</p></div>` : ""}
        </section>` : ""}
        ${comparePanel(cov, a)}
        <section class="section">
          <h2>보도 매트릭스 · ${esc(dayLabel)}
            ${covered.length >= 2 ? `<button class="btn-ghost sel-toggle" id="sel-toggle">${SELECTING ? "고르기 취소" : "방송사 골라 비교"}</button>` : ""}</h2>
          <p class="section-note">${DAY === "all" ? "이 쟁점으로 묶인 모든 날짜의 영상입니다." : "이날(한국 시간) 각 방송사 공식 유튜브 채널에 올라와 이 쟁점으로 묶인 영상입니다."} 썸네일을 누르면 바로 재생됩니다. 순서는 무작위입니다.</p>
          ${SELECTING ? `<div class="sel-bar">비교할 방송사를 2~3곳 고르세요 · <b>${SEL.length}곳 선택</b> <button class="btn" id="sel-go" ${SEL.length < 2 ? "disabled" : ""}>비교하기</button></div>` : ""}
          <div class="matrix-list">${rows}</div>
          ${missing.length ? `<p class="missing"><b>수집된 영상 없음</b> ${missing.map((k) => esc(chName(k))).join(" · ")}<br><span class="section-note">‘수집된 영상 없음’이 곧 ‘보도하지 않음’을 뜻하지는 않습니다.</span></p>` : ""}
        </section>
        ${analysisHtml}
      </div>
      <button class="fab-share" id="fab-share" aria-label="이 쟁점 공유하기">공유</button>`;

    $$("[data-play]", app).forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      openPlayer(b.dataset.play, b.dataset.title, b.dataset.ch);
    }));
    $$("[data-day]", app).forEach((b) => b.addEventListener("click", () => {
      const fromTimeline = b.classList.contains("tl-btn");
      DAY = b.dataset.day; SEL = []; SELECTING = false;
      drawIssue();
      if (fromTimeline) $("#day-view").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    $$("[data-sel]", app).forEach((c) => c.onchange = () => {
      const k = c.dataset.sel;
      SEL = c.checked ? [...SEL, k].slice(0, 3) : SEL.filter((x) => x !== k);
      drawIssue();
    });
    const st = $("#sel-toggle"); if (st) st.onclick = () => { SELECTING = !SELECTING; if (!SELECTING) SEL = []; drawIssue(); };
    const go = $("#sel-go"); if (go) go.onclick = () => { SELECTING = false; drawIssue(); $("#cmp").scrollIntoView({ behavior: "smooth", block: "start" }); };
    const cc = $("#cmp-close"); if (cc) cc.onclick = () => { SEL = []; drawIssue(); };
    const r = $("#reveal");
    if (r) r.onclick = () => { revealed = true; drawIssue(); };
    const doShare = async (btn, label) => {
      const res = await share(i.title);
      if (res === "copied") { btn.textContent = "✓ 링크 복사됨"; setTimeout(() => { btn.textContent = label; }, 2000); }
    };
    $("#share").onclick = () => doShare($("#share"), "공유하기");
    $("#fab-share").onclick = () => doShare($("#fab-share"), "공유");
  }
  // ───────── 소개 + 댓글 ─────────
  function renderAboutPage() {
    app.innerHTML = `<div class="about">
      <h1>${esc(CFG.SITE_NAME || "나란히 뉴스")} 소개</h1>
      <p class="lead">같은 쟁점을 여러 방송사가 어떻게 보도했는지 나란히 놓아, 서로 다른 관점을 한자리에서 보도록 돕는 사이트입니다.</p>

      <section class="section"><h2>왜 만들었나</h2>
        <p>한 언론사의 보도만 계속 보다 보면, 그 언론사가 고른 사실과 관점이 어느새 내 관점이 되기 쉽습니다. 다른 입장을 접할 기회가 줄어들면 생각이 다른 사람과 대화하기도 어려워집니다.</p>
        <p>이 사이트는 그 거리를 조금이라도 좁혀 보려는 시도입니다. 같은 일을 두고 어떤 방송사는 무엇을 전했고 다른 방송사는 무엇을 전했는지, 어디까지가 공통된 사실이고 어디서부터 해석이 갈리는지를 직접 비교해 볼 수 있게 했습니다.</p></section>

      <section class="section"><h2>무엇을 하고, 무엇을 하지 않나</h2>
        <ul>
          <li><b>뉴스를 만들지 않습니다.</b> 각 방송사 공식 유튜브 채널에 올라온 영상을 모아 쟁점별로 묶을 뿐입니다.</li>
          <li><b>무엇이 옳은지 판정하지 않습니다.</b> AI 요약도 사실과 해석을 나눠 보여줄 뿐, 어느 쪽 손을 들어주지 않습니다.</li>
          <li><b>판단은 읽는 사람의 몫입니다.</b> 이 사이트의 목표는 정답을 알려주는 것이 아니라, 판단에 필요한 재료를 고르게 펼쳐 놓는 것입니다.</li>
        </ul></section>

      <section class="section"><h2>중립을 어떻게 지키나</h2>
        <p>‘우리는 중립적이다’라고 선언하는 대신, 누구나 확인할 수 있는 절차로 중립을 지키려 합니다.</p>
        <ol>
          <li><b>모든 방송사에 같은 규칙</b> — 수집 대상, 수집 주기, 제외 기준이 모든 방송사에 똑같이 적용됩니다.</li>
          <li><b>성향 라벨 없음</b> — 방송사에 ‘진보/보수’ 꼬리표를 붙이지 않습니다. 쟁점마다 실제 보도를 나란히 보여줄 뿐입니다.</li>
          <li><b>블라인드 분석</b> — AI가 보도를 비교할 때 방송사 이름을 가리고 ‘영상 A, B…’로만 보여줍니다.</li>
          <li><b>운영자가 내용에 손대지 않음</b> — 쟁점 묶기와 요약은 공개된 지시문에 따라 자동으로 이루어집니다. 오류는 지시문을 고쳐서 바로잡고, 그 지시문도 공개합니다.</li>
          <li><b>순서와 색의 중립</b> — 방송사 순서는 매번 무작위로 섞고, 정당을 연상시키는 색은 쓰지 않습니다.</li>
          <li><b>기준 전부 공개</b> — 수집 기준, AI 지시문 전문, 한계를 <a href="principles.html">운영 원칙</a> 페이지에 모두 공개합니다.</li>
        </ol>
        <p class="section-note">그래도 완벽한 중립은 어렵습니다. 어떤 쟁점이 묶이고 어떤 영상이 수집되는지에 따라 보이는 모습이 달라질 수 있습니다. 치우쳐 보이는 부분이 있다면 아래에 의견을 남겨 주세요.</p></section>

      <section class="section"><h2>추천하는 사용법</h2>
        <ul>
          <li>첫 화면의 <b>🔥 HOT</b>에서 지금 가장 많은 방송사가 다루는 쟁점을, <b>분야 탭</b>에서 정치·경제·사회·국제·안보별 쟁점을, <b>이번 주</b>에서 지난 7일 쟁점을 볼 수 있습니다.</li>
          <li>상단의 <b>블라인드</b> 스위치를 켜면 방송사 이름을 가린 채 내용부터 볼 수 있습니다.</li>
          <li>쟁점 페이지의 <b>방송사 골라 비교</b>로 2~3곳의 보도를 나란히 놓고 볼 수 있습니다.</li>
          <li>평소에 잘 보지 않던 방송사의 영상을 하나 열어 보세요. 첫 화면의 ‘내가 열어본 방송사’ 막대가 고르게 채워질수록 다양한 관점을 접한 것입니다.</li>
          <li>며칠씩 이어지는 쟁점은 ‘지금까지의 경과’에서 날짜를 눌러 그날의 보도를 볼 수 있습니다.</li>
        </ul></section>

      <section class="section" id="comments"><h2>의견 보내기</h2>
        <p class="section-note">사이트의 좋은 점, 아쉬운 점, 고칠 점을 알려 주세요. 로그인 없이 보낼 수 있고, 운영자에게만 전달됩니다.</p>
        <div id="comment-box"></div>
      </section>
    </div>`;
    initComments($("#comment-box"));
  }

  // 비공개 의견함: 방문자는 보내기만 하고, 내용은 운영자만 Supabase 관리 화면에서 읽음
  async function initComments(box) {
    let C = {};
    try { C = await getJSON("comments-config.json"); } catch { /* 설정 없음 */ }
    if (!C.SUPABASE_URL || !C.SUPABASE_KEY) {
      box.innerHTML = `<p class="empty" style="padding:24px 0">의견함을 준비하고 있습니다.</p>`;
      return;
    }
    const API = `${C.SUPABASE_URL.trim().replace(/(\/rest\/v1)?\/*$/, "")}/rest/v1/comments`; // 주소 끝의 /rest/v1 은 자동으로 정리
    const H = { apikey: C.SUPABASE_KEY };
    const KINDS = ["좋은 점", "아쉬운 점", "고칠 점", "기타"];
    box.innerHTML = `
      <form class="c-form" id="c-form" novalidate>
        <div class="c-row">
          <input id="c-nick" maxlength="20" placeholder="이름 또는 닉네임 (선택)" autocomplete="nickname">
          <select id="c-kind" aria-label="의견 종류">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select>
        </div>
        <textarea id="c-body" maxlength="500" rows="5" placeholder="사이트에 대한 의견을 자유롭게 적어 주세요 (500자 이내)" required></textarea>
        <input id="c-hp" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" placeholder="비워 두세요">
        <div class="c-actions"><span id="c-len" class="section-note">0 / 500</span><span id="c-msg" class="c-msg" role="status"></span><button class="btn" type="submit" id="c-submit">보내기</button></div>
      </form>
      <div class="c-privacy">
        <b>🔒 비공개로 전달됩니다</b>
        <ul>
          <li>보낸 의견은 다른 방문자에게 보이지 않고 운영자만 읽습니다.</li>
          <li>의견함에 저장되는 내용은 닉네임(선택)·의견 종류·내용·보낸 시각입니다. 이메일·전화번호 같은 개인정보는 적지 말아 주세요.</li>
          <li>받은 의견은 사이트 개선에만 쓰며, 반영한 내용은 운영 원칙 페이지 등에 정리해 알립니다.</li>
        </ul>
      </div>`;
    const msg = $("#c-msg");
    $("#c-body").oninput = (e) => { $("#c-len").textContent = `${e.target.value.length} / 500`; };
    $("#c-form").onsubmit = async (e) => {
      e.preventDefault();
      msg.textContent = "";
      const body = $("#c-body").value.trim();
      if (body.length < 2) { msg.textContent = "내용을 두 글자 이상 적어 주세요."; return; }
      if ($("#c-hp").value) { $("#c-form").reset(); msg.textContent = "전달되었습니다. 고맙습니다!"; return; } // 자동 등록 봇
      const last = store.get("lastComment", 0);
      if (Date.now() - last < 60_000) { msg.textContent = "1분 뒤에 다시 보낼 수 있습니다."; return; }
      $("#c-submit").disabled = true;
      try {
        const r = await fetch(API, {
          method: "POST",
          headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ nickname: $("#c-nick").value.trim() || null, kind: $("#c-kind").value, body }),
        });
        if (!r.ok) throw new Error(await r.text());
        store.set("lastComment", Date.now());
        $("#c-form").reset(); $("#c-len").textContent = "0 / 500";
        msg.textContent = "전달되었습니다. 고맙습니다!";
      } catch (err) {
        msg.textContent = String(err.message || "").includes("잠시 후") ? "지금 의견이 몰리고 있습니다. 잠시 후 다시 시도해 주세요." : "보내지 못했습니다. 잠시 후 다시 시도해 주세요.";
      } finally { $("#c-submit").disabled = false; }
    };
  }


  // ───────── 운영 원칙 ─────────
  function renderPrinciples() {
    const R = META.rules;
    const cats = META.categories || ["정치", "경제", "사회", "국제·안보"];
    app.innerHTML = `<div class="about">
      <h1>운영 원칙</h1>
      <p class="lead">이 사이트가 무엇을, 어떤 기준으로, 어떻게 보여주는지 모두 공개합니다. 사이트를 만든 이유는 <a href="about.html">소개</a>에 있습니다.</p>

      <section class="section"><h2>무엇을 모으나</h2>
        <dl class="kv">
          <dt>대상</dt><dd>${META.channels.map((c) => esc(c.name)).join(", ")} — 각 방송사 공식 유튜브 채널</dd>
          <dt>주기</dt><dd>${esc(CFG.UPDATE_INTERVAL_TEXT || "")} 자동 수집 · 각 채널의 최신 영상 50개 중 최근 ${R.lookback_hours}시간 이내 영상</dd>
          <dt>제외</dt><dd>${R.min_video_sec}초 미만(예고·쇼츠), ${Math.round(R.max_video_sec / 60)}분 초과(전체 방송 다시보기), 라이브, 비공개·퍼가기 금지 영상, 같은 방송사의 같은 제목 재업로드</dd>
          <dt>보관</dt><dd>첫 화면에는 최근 ${R.recent_days}일 안에 갱신된 쟁점, 검색으로는 최근 ${R.archive_days}일 쟁점까지</dd>
        </dl></section>

      <section class="section"><h2>어떻게 처리하나</h2>
        <ol>
          <li><b>쟁점 묶기</b> — AI가 영상 제목과 설명만 보고 공적 쟁점인지 판단하고, 같은 구체적 사안을 다룬 영상끼리 묶습니다. 같은 사안의 후속 전개(예: 파업 예고 → 협상 → 합의)는 한 쟁점으로 이어 붙이되, 같은 사안인지 확실하지 않으면 합치지 않도록 지시했습니다.</li>
          <li><b>분야와 키워드</b> — 쟁점을 묶을 때 분야(${cats.map(esc).join(" / ")}) 하나와 검색용 키워드를 함께 정합니다. 키워드는 인물·기관·법안·절차 같은 고유한 이름만 쓰고, 평가가 담긴 말이나 특정 진영의 용어는 쓰지 않도록 지시했습니다.</li>
          <li><b>날짜별 블라인드 비교</b> — 날짜(한국 시간)마다 방송사별 그날의 최신 영상 1개씩을 AI에게 보여줍니다. 이때 방송사 이름은 ‘영상 A, B…’로 가리고, 제목에 붙은 방송사·프로그램 이름도 지웁니다. 무료로 운영하기 위해 AI는 각 영상의 앞 ${Math.round((R.video_max_sec || 180) / 60)}분까지만, 화면은 ${R.video_frame_every_sec || 5}초에 한 장씩 봅니다(음성은 전부 듣습니다). 같은 쟁점은 ${R.analyze_interval_hours}시간에 한 번만 다시 분석합니다.</li>
          <li><b>분리 정리</b> — 요약(공통 사실만) / 배경(영상에서 설명된 내용만) / 공통 사실 / 일부만 다룬 사실 / 해석이 갈린 지점을 나눠 적게 합니다. 어느 쪽이 옳은지는 판정하지 않습니다.</li>
          <li><b>경과 요약</b> — 이틀 이상 이어진 쟁점은 날짜별 <b>공통 사실만</b>으로 경과를 정리합니다. 해석이 갈린 내용은 경과 요약에 쓰지 않고 날짜별 비교에서만 보여줍니다.</li>
        </ol>
        <p>운영자는 쟁점 묶기와 요약에 손대지 않습니다. 오류는 의견을 받아 기준(지시문)을 고치는 방식으로 대응하며, 지시문을 바꾸면 이 페이지에 그대로 반영됩니다.</p></section>

      <section class="section"><h2>분야는 어떻게 나누나</h2>
        <p>분야를 나누는 일에도 관점이 들어갈 수 있습니다. 예를 들어 노동 쟁점을 ‘경제’로 볼지 ‘사회’로 볼지는 해석의 문제입니다. 그래서 AI가 따르는 분류 기준을 그대로 공개합니다.</p>
        <pre>${esc(META.category_rules || "")}</pre></section>

      <section class="section" id="hot"><h2>🔥 HOT은 어떻게 정하나</h2>
        <p><b>조회수나 클릭 수가 아니라, 최근 24시간 동안 그 쟁점을 보도한 방송사 수</b>로 정합니다. ${R.hot_min_channels || 3}곳 이상이 보도한 쟁점 가운데 보도한 방송사가 많은 순서로 ${R.hot_count || 3}개를 고르고, 같으면 영상 수, 그다음 최근 갱신 순입니다.</p>
        <p class="section-note">많은 방송사가 함께 다룬 사안일수록 공적으로 중요할 가능성이 높다고 보았기 때문입니다. 반대로 일부 방송사만 다룬 쟁점은 HOT에 오르기 어렵습니다. 그런 쟁점은 분야 탭과 검색에서 똑같이 볼 수 있습니다.</p></section>

      <section class="section"><h2>일부러 하지 않는 것</h2>
        <ul>
          <li><b>방송사에 ‘진보/보수’ 라벨을 붙이지 않습니다.</b> 성향 평가는 시기와 쟁점에 따라 달라지고, 라벨 자체가 판단을 미리 정해 버리기 때문입니다.</li>
          <li><b>방송사 순서를 고정하지 않습니다.</b> 매번 무작위로 섞고, 첫 화면 카드의 썸네일도 여러 방송사 영상 중 무작위로 고릅니다.</li>
          <li><b>특정 방송사만 골라 보는 기능은 두지 않습니다.</b> 대신 2~3곳을 골라 ‘나란히 비교’하는 기능을 두었고, 고르지 않은 방송사의 보도도 늘 함께 보입니다.</li>
          <li><b>정당을 연상시키는 색을 쓰지 않습니다.</b> 화면은 무채색으로만 구성했습니다.</li>
          <li><b>조회수·인기순으로 줄 세우지 않습니다.</b> 쟁점은 최근 갱신순, HOT은 보도한 방송사 수로 정하며 추천·비추천 기능을 두지 않습니다.</li>
          <li><b>공개 댓글창을 두지 않습니다.</b> 정치 쟁점의 공개 댓글은 진영 싸움으로 흐르기 쉬워, 의견은 운영자에게만 전달되는 비공개 의견함으로 받습니다.</li>
        </ul></section>

      <section class="section"><h2>한계</h2>
        <ul>
          <li>AI 요약은 틀릴 수 있습니다. 판단의 근거는 반드시 원본 영상으로 확인해 주세요.</li>
          <li>방송사 이름을 가려도 영상 속 로고·앵커를 통해 AI가 방송사를 짐작할 가능성은 남아 있습니다.</li>
          <li>AI가 영상의 앞부분만 보기 때문에, 긴 영상의 뒷부분 내용은 비교에 반영되지 않을 수 있습니다.</li>
          <li>유튜브에 올라오지 않은 보도, 수집 기간 밖의 보도는 반영되지 않습니다. ‘수집된 영상 없음’이 ‘보도하지 않음’을 뜻하지는 않습니다.</li>
          <li>한 번의 비교에 넣을 수 있는 영상 길이에 한도가 있어, 일부 방송사가 비교에서 빠질 수 있습니다. 빠진 경우 쟁점 페이지에 표시합니다.</li>
          <li>쟁점 묶기와 분야 분류가 잘못될 수 있습니다.</li>
        </ul></section>

      <section class="section"><h2>AI 지시문 전문</h2>
        <p class="section-note">사용 모델: ${esc(META.model)} · 아래 지시문이 실제로 쓰이는 그대로입니다.</p>
        <details><summary>① 쟁점 묶기 지시문</summary><pre>${esc(META.prompts.group)}</pre></details>
        <details><summary>② 날짜별 비교 분석 지시문</summary><pre>${esc(META.prompts.analyze)}</pre></details>
        ${META.prompts.progress ? `<details><summary>③ 경과 요약 지시문</summary><pre>${esc(META.prompts.progress)}</pre></details>` : ""}
        ${META.prompts.categorize ? `<details><summary>④ 분야·키워드 정리 지시문 (분야가 비어 있는 쟁점에만 사용)</summary><pre>${esc(META.prompts.categorize)}</pre></details>` : ""}</section>

      <section class="section"><h2>의견</h2>
        <p>불공정해 보이는 요약, 잘못 묶이거나 분류된 쟁점, 빠진 관점이 있다면 <a href="about.html#comments">소개 페이지의 의견함</a>으로 보내 주세요. 운영자에게만 전달됩니다.</p></section>
    </div>`;
    if (location.hash === "#hot") $("#hot").scrollIntoView();
  }

  // ───────── 시작 ─────────
  async function init() {
    initPrefs();
    const tg = $("#blind-toggle");
    tg.checked = blind;
    $$("[data-nav]").forEach((a) => { if (a.dataset.nav === PAGE) a.setAttribute("aria-current", "page"); });
    try { META = await getJSON("data/meta.json"); }
    catch { app.innerHTML = `<div class="empty">데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>`; return; }
    $("#mock-banner").hidden = !META.mock;
    $("#foot-updated").innerHTML = `마지막 수집: ${updateLine()}`;
    const render = () => {
      revealed = false; closePlayer(); renderBalance();
      if (PAGE === "issue") return ISSUE ? drawIssue() : renderIssue();
      if (PAGE === "about") return renderAboutPage();
      if (PAGE === "principles") return renderPrinciples();
      return renderList();
    };
    tg.onchange = () => {
      blind = tg.checked; store.set("blind", blind);
      if (PAGE === "issue" && ISSUE) { newAliases(BASE_ORDER); revealed = false; renderBalance(); drawIssue(); }
      else render();
    };
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyPrefs);
    render();
  }
  init();
})();

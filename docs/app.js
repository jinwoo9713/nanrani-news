/* 나란히 뉴스 — 보기 전용 정적 사이트
   페이지 종류는 <body data-page="list|issue|about|principles"> 로 구분합니다. */
(() => {
  "use strict";
  const CFG = window.SITE_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const app = $("#app");
  const PAGE = document.body.dataset.page || "list";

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
  const fmtDay = (d, weekday = true) => new Date(`${d}T12:00:00+09:00`).toLocaleDateString("ko-KR",
    Object.assign({ timeZone: "Asia/Seoul", month: "long", day: "numeric" }, weekday ? { weekday: "short" } : {}));
  const todayKST = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const kstDay = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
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

  // ───────── 시청 분포 ─────────
  function renderBalance() {
    const el = $("#balance");
    if (PAGE === "about" || PAGE === "principles") { el.innerHTML = ""; return; }
    const views = store.get("views", {});
    const total = Object.values(views).reduce((a, b) => a + b, 0);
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
      f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`;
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

  // ───────── 목록 + 검색 ─────────
  let RECENT = [], ARCHIVE = null;
  async function loadArchive() {
    if (ARCHIVE) return ARCHIVE;
    try { ARCHIVE = await getJSON("data/index-archive.json"); } catch { ARCHIVE = []; }
    return ARCHIVE;
  }
  function card(e) {
    const n = META.channels.length;
    const cells = blind
      ? META.channels.map((_, k) => `<span class="cov-cell ${k < e.ch.length ? "on" : ""}">&nbsp;</span>`).join("")
      : META.channels.map((c) => `<span class="cov-cell ${e.ch.includes(c.key) ? "on" : ""}">${esc(c.name)}</span>`).join("");
    const isToday = kstDay(e.u) === todayKST();
    return `<a class="issue-card" href="i/${encodeURIComponent(e.id)}.html">
      <h2>${esc(e.t)}</h2>
      <div class="issue-sub"><span>최근 갱신 ${esc(fmt(e.u))}</span>${isToday ? `<span class="badge badge-dark">오늘 갱신</span>` : ""}${e.n >= 2 ? `<span class="badge">${e.n}일간 보도</span>` : ""}${e.a ? `<span class="badge">AI 비교 있음</span>` : ""}</div>
      ${e.s ? `<p class="snippet">${esc(e.s)}</p>` : ""}
      <div class="cov-row" aria-label="${e.ch.length}곳 보도">${cells}<span class="cov-count">${e.ch.length} / ${n}곳</span></div>
    </a>`;
  }
  function matches(e, tokens) {
    const hay = `${e.t} ${(e.k || []).join(" ")} ${e.s} ${e.vt}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }
  async function renderList() {
    newAliases(shuffle(META.channels.map((c) => c.key)));
    try { RECENT = await getJSON("data/index-recent.json"); } catch { RECENT = []; }
    const q0 = new URLSearchParams(location.search).get("q") || "";
    app.innerHTML = `
      <div class="page-head"><h1>${esc(CFG.SITE_TAGLINE || "쟁점 목록")}</h1>
        <p>쟁점을 누르면 방송사별 보도, 날짜별 경과, AI 비교 요약을 볼 수 있습니다. 진하게 표시된 칸은 해당 쟁점의 영상이 수집된 방송사입니다.</p></div>
      <form class="search" role="search" id="search-form">
        <input type="search" id="q" placeholder="쟁점·키워드·영상 제목 검색 (지난 ${META.rules.archive_days}일)" value="${esc(q0)}" autocomplete="off" aria-label="검색어">
        <button class="btn" type="submit">검색</button>
      </form>
      <div class="toolbar"><span id="count"></span>
        <label id="single-wrap"><input type="checkbox" id="show-single"> 한 곳에서만 수집된 쟁점도 보기</label></div>
      <div class="issues" id="issues"></div>
      <p class="section-note list-foot" id="list-foot"></p>`;
    const showSingle = $("#show-single");
    showSingle.checked = store.get("showSingle", false);
    let timer;
    const update = async () => {
      const q = $("#q").value.trim();
      const url = new URL(location.href);
      if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
      history.replaceState(null, "", url);
      let list, label;
      if (q) {
        const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
        const all = RECENT.concat(await loadArchive());
        list = all.filter((e) => matches(e, tokens));
        label = `‘${esc(q)}’ 검색 결과 ${list.length}개`;
        $("#single-wrap").hidden = true;
        $("#list-foot").textContent = "";
      } else {
        list = RECENT.filter((e) => showSingle.checked || e.ch.length >= 2);
        label = `최근 ${META.rules.recent_days}일 쟁점 ${list.length}개`;
        $("#single-wrap").hidden = false;
        $("#list-foot").textContent = `그보다 오래된 쟁점은 검색으로 찾을 수 있습니다.`;
      }
      $("#count").innerHTML = label;
      $("#issues").innerHTML = list.map(card).join("") || `<div class="empty">${q ? "검색 결과가 없습니다. 다른 단어로 찾아보세요." : "아직 표시할 쟁점이 없습니다."}</div>`;
    };
    $("#search-form").onsubmit = (e) => { e.preventDefault(); update(); };
    $("#q").oninput = () => { clearTimeout(timer); timer = setTimeout(update, 250); };
    showSingle.onchange = () => { store.set("showSingle", showSingle.checked); update(); };
    update();
  }

  // ───────── 쟁점 상세 ─────────
  let ISSUE = null, DAY = null, BASE_ORDER = [];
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

  function drawIssue() {
    const i = ISSUE;
    const allCh = new Set(); i.days.forEach((d) => Object.keys(d.coverage).forEach((k) => allCh.add(k)));
    const dayObj = i.days.find((d) => d.date === DAY);
    const a = DAY === "all" ? null : (dayObj || {}).analysis;
    const cov = dayCoverage();
    const per = (a && a.per_channel) || {};
    const multi = i.days.length >= 2;
    // 분석은 '오늘·어제'만 대상 → 그보다 오래된 날은 앞으로도 분석되지 않음
    const yKST = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
    const pendingMsg = (d, n) => n < 2 ? "한 곳의 영상만 수집되어 비교 없음" : (d < yKST ? "비교 분석 없음" : "비교 분석 대기 중");

    // 타임라인
    const timeline = multi ? `<section class="section">
      <h2>지금까지의 경과 ${i.progress ? `<span class="ai-tag">AI 자동 생성 · 공통 사실만 사용</span>` : ""}</h2>
      ${i.progress ? `<p class="summary">${esc(i.progress.overview)}</p>` : `<p class="section-note">비교 분석이 이틀 이상 쌓이면 경과 요약이 여기에 표시됩니다.</p>`}
      <ol class="timeline">${i.days.map((d) => {
        const n = Object.keys(d.coverage).length;
        const line = d.analysis ? esc(d.analysis.headline || d.analysis.summary) :
          (n ? pendingMsg(d.date, n) : "");
        return `<li class="${d.date === DAY ? "active" : ""}">
          <button class="tl-btn" data-day="${d.date}" aria-pressed="${d.date === DAY}">
            <span class="tl-date">${esc(fmtDay(d.date))}</span>
            <span class="tl-line">${line}</span>
            <span class="tl-n">${n}곳</span>
          </button></li>`;
      }).join("")}</ol>
      <p class="section-note">날짜를 누르면 그날의 보도와 AI 비교를 아래에서 볼 수 있습니다.</p>
    </section>` : "";

    // 날짜 선택
    const tabs = multi ? `<div class="day-tabs" role="tablist" aria-label="날짜 선택">
      ${i.days.map((d) => `<button role="tab" data-day="${d.date}" aria-selected="${d.date === DAY}">${esc(fmtDay(d.date, false))}</button>`).join("")}
      <button role="tab" data-day="all" aria-selected="${DAY === "all"}">전체 기간</button></div>` : "";

    const covered = Object.keys(cov);
    const order = [...BASE_ORDER.filter((k) => cov[k]), ...BASE_ORDER.filter((k) => !cov[k])];
    const rows = order.map((k) => {
      const vids = cov[k] || [];
      if (!vids.length) return `<tr class="off"><td class="ch">${esc(chName(k))}</td><td class="num">0</td><td class="ttl">수집된 영상 없음</td><td></td></tr>`;
      const v = vids[0];
      const more = vids.length > 1
        ? `<details class="more"><summary>다른 영상 ${vids.length - 1}개</summary><ul>${vids.slice(1).map((o) =>
            `<li><a href="#" data-play="${esc(o.id)}" data-ch="${esc(k)}" data-title="${esc(o.title)}">${esc(anonTitle(o.title))}</a> <span>${esc(fmt(o.published_at))}</span></li>`).join("")}</ul></details>` : "";
      return `<tr><td class="ch">${esc(chName(k))}</td><td class="num">${vids.length}</td>
        <td class="ttl">${esc(anonTitle(v.title))}<small>${esc(fmt(v.published_at))}${per[k] ? ` · AI 한 줄: ${esc(per[k])}` : ""}</small>${more}</td>
        <td class="play"><button data-play="${esc(v.id)}" data-ch="${esc(k)}" data-title="${esc(v.title)}">▶ 보기</button></td></tr>`;
    }).join("");
    const dayLabel = DAY === "all" ? "전체 기간" : fmtDay(DAY);

    let analysisHtml;
    if (a) {
      const excluded = covered.filter((k) => !a.analyzed_channels.includes(k));
      analysisHtml = `<section class="section">
        <h2>AI 비교 · ${esc(dayLabel)} <span class="ai-tag">AI 자동 생성 · 오류가 있을 수 있음</span></h2>
        <p class="section-note">AI에게는 방송사 이름을 가린 채 그날의 영상만 보여주고 비교하게 했습니다. 방송사 표시는 분석이 끝난 뒤 붙인 것입니다.</p>
        <h3 class="sub-h">공통으로 전한 사실</h3>
        ${a.common_facts.length ? `<ul class="facts">${a.common_facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}
        <h3 class="sub-h">일부만 다룬 사실</h3>
        <p class="section-note">다른 방송사가 이 사실을 부정했다는 뜻이 아니라, 수집된 영상에서 다루지 않았다는 뜻입니다.</p>
        ${a.partial_facts.length ? `<ul class="facts">${a.partial_facts.map((p) => `<li><span>${esc(p.fact)}</span>${chips(p.channels)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}
        <h3 class="sub-h">해석·강조가 갈린 지점</h3>
        ${a.framing_differences.length ? a.framing_differences.map((f) => `<div class="frame"><div class="frame-point">${esc(f.point)}</div>
          <div class="positions">${f.positions.map((p) => `<div class="position">${chips(p.channels)}<div>${esc(p.description)}</div></div>`).join("")}</div></div>`).join("") : `<p class="section-note">뚜렷한 차이가 발견되지 않았습니다.</p>`}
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
      <div class="issue-head"><h1>${esc(i.title)}</h1>
        <div class="issue-sub"><span>처음 수집 ${esc(fmt(i.created_at))}</span><span>최근 갱신 ${esc(fmt(i.updated_at))}</span><span>${allCh.size} / ${META.channels.length}곳</span>${multi ? `<span>${i.days.length}일간</span>` : ""}</div>
        ${i.keywords.length ? `<div class="kw">${i.keywords.map((k) => `<span class="badge">${esc(k)}</span>`).join("")}</div>` : ""}
        <div class="row-actions">
          <button class="btn secondary" id="share">🔗 링크 복사</button>
          ${hidden() ? `<button class="btn" id="reveal">방송사 이름 공개</button>` : ""}
        </div>
      </div>
      ${timeline}
      <div id="day-view">
        ${tabs}
        ${a ? `<section class="section"><h2>한눈에 보기 · ${esc(dayLabel)} <span class="ai-tag">AI 자동 생성</span></h2><p class="summary">${esc(a.summary)}</p></section>` : ""}
        <section class="section">
          <h2>보도 매트릭스 · ${esc(dayLabel)}</h2>
          <p class="section-note">${DAY === "all" ? "이 쟁점으로 묶인 모든 날짜의 영상입니다." : "이날(한국 시간) 각 방송사 공식 유튜브 채널에 올라와 이 쟁점으로 묶인 영상입니다."} ‘수집된 영상 없음’이 곧 ‘보도하지 않음’을 뜻하지는 않습니다. 영상이 있는 방송사를 위에 두되, 그 안의 순서는 무작위입니다.</p>
          <table class="matrix"><thead><tr><th>방송사</th><th class="num">영상</th><th>최신 영상 제목</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        </section>
        ${analysisHtml}
      </div>`;

    app.querySelectorAll("[data-play]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      openPlayer(b.dataset.play, b.dataset.title, b.dataset.ch);
    }));
    app.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => {
      const fromTimeline = b.classList.contains("tl-btn");
      DAY = b.dataset.day;
      drawIssue();
      if (fromTimeline) $("#day-view").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    const r = $("#reveal");
    if (r) r.onclick = () => { revealed = true; drawIssue(); };
    $("#share").onclick = async () => {
      const url = location.href.split("#")[0].split("?")[0];
      try { await navigator.clipboard.writeText(url); $("#share").textContent = "✓ 복사됨"; }
      catch { prompt("아래 주소를 복사하세요", url); }
      setTimeout(() => { const s = $("#share"); if (s) s.textContent = "🔗 링크 복사"; }, 2000);
    };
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
          <li>상단의 <b>블라인드</b> 스위치를 켜면 방송사 이름을 가린 채 내용부터 볼 수 있습니다.</li>
          <li>평소에 잘 보지 않던 방송사의 영상을 하나 열어 보세요. 첫 화면의 ‘내가 열어본 방송사’ 막대가 고르게 채워질수록 다양한 관점을 접한 것입니다.</li>
          <li>며칠씩 이어지는 쟁점은 ‘지금까지의 경과’에서 날짜를 눌러 그날의 보도를 볼 수 있습니다.</li>
        </ul></section>

      <section class="section" id="comments"><h2>의견 남기기</h2>
        <p class="section-note">사이트의 좋은 점, 아쉬운 점, 고칠 점을 자유롭게 남겨 주세요. 로그인 없이 쓸 수 있으며 최신순으로 보입니다. 욕설·비방·개인정보가 담긴 글이나 사이트와 관계없는 광고는 삭제될 수 있습니다.</p>
        <div id="comment-box"></div>
      </section>
    </div>`;
    initComments($("#comment-box"));
  }

  async function initComments(box) {
    let C = {};
    try { C = await getJSON("comments-config.json"); } catch { /* 설정 없음 */ }
    if (!C.SUPABASE_URL || !C.SUPABASE_KEY) {
      box.innerHTML = `<p class="empty" style="padding:24px 0">댓글 기능을 준비하고 있습니다.</p>`;
      return;
    }
    const API = `${C.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/comments`;
    const H = { apikey: C.SUPABASE_KEY };
    const KINDS = ["좋은 점", "아쉬운 점", "고칠 점", "기타"];
    box.innerHTML = `
      <form class="c-form" id="c-form" novalidate>
        <div class="c-row">
          <input id="c-nick" maxlength="20" placeholder="닉네임 (선택)" autocomplete="nickname">
          <select id="c-kind" aria-label="의견 종류">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select>
        </div>
        <textarea id="c-body" maxlength="500" rows="4" placeholder="의견을 적어 주세요 (500자 이내)" required></textarea>
        <input id="c-hp" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" placeholder="비워 두세요">
        <div class="c-actions"><span id="c-len" class="section-note">0 / 500</span><span id="c-msg" class="c-msg" role="status"></span><button class="btn" type="submit" id="c-submit">등록</button></div>
      </form>
      <ul class="c-list" id="c-list"></ul>
      <div class="row-actions"><button class="btn secondary" id="c-more" hidden>더 보기</button></div>`;
    const list = $("#c-list"), more = $("#c-more"), msg = $("#c-msg");
    let offset = 0;
    const PAGE_N = 20;
    const item = (c) => `<li class="c-item"><div class="c-head"><b>${esc(c.nickname || "익명")}</b><span class="chip">${esc(c.kind)}</span><span class="c-time">${esc(fmt(c.created_at))}</span></div><p>${esc(c.body)}</p></li>`;
    async function load(reset) {
      if (reset) { offset = 0; list.innerHTML = ""; }
      try {
        const r = await fetch(`${API}?select=id,created_at,nickname,kind,body&order=created_at.desc&limit=${PAGE_N}&offset=${offset}`, { headers: H });
        if (!r.ok) throw new Error(r.status);
        const rows = await r.json();
        list.insertAdjacentHTML("beforeend", rows.map(item).join(""));
        if (!offset && !rows.length) list.innerHTML = `<li class="c-empty">아직 의견이 없습니다. 첫 의견을 남겨 주세요.</li>`;
        offset += rows.length;
        more.hidden = rows.length < PAGE_N;
      } catch { list.innerHTML = `<li class="c-empty">댓글을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</li>`; }
    }
    more.onclick = () => load(false);
    $("#c-body").oninput = (e) => { $("#c-len").textContent = `${e.target.value.length} / 500`; };
    $("#c-form").onsubmit = async (e) => {
      e.preventDefault();
      msg.textContent = "";
      const body = $("#c-body").value.trim();
      if (body.length < 2) { msg.textContent = "내용을 두 글자 이상 적어 주세요."; return; }
      if ($("#c-hp").value) { $("#c-form").reset(); return; } // 자동 등록 봇
      const last = store.get("lastComment", 0);
      if (Date.now() - last < 60_000) { msg.textContent = "1분 뒤에 다시 등록할 수 있습니다."; return; }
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
        msg.textContent = "등록되었습니다. 감사합니다!";
        load(true);
      } catch (err) {
        msg.textContent = String(err.message || "").includes("잠시 후") ? "지금 의견이 몰리고 있습니다. 잠시 후 다시 시도해 주세요." : "등록하지 못했습니다. 잠시 후 다시 시도해 주세요.";
      } finally { $("#c-submit").disabled = false; }
    };
    load(true);
  }

  // ───────── 운영 원칙 ─────────
  function renderPrinciples() {
    const R = META.rules;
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
          <li><b>날짜별 블라인드 비교</b> — 날짜(한국 시간)마다 방송사별 그날의 최신 영상 1개씩을 AI에게 보여줍니다. 이때 방송사 이름은 ‘영상 A, B…’로 가리고, 제목에 붙은 방송사·프로그램 이름도 지웁니다. 같은 쟁점은 ${R.analyze_interval_hours}시간에 한 번만 다시 분석합니다.</li>
          <li><b>분리 정리</b> — 공통 사실 / 일부만 다룬 사실 / 해석이 갈린 지점을 나눠 적게 합니다. 어느 쪽이 옳은지는 판정하지 않습니다.</li>
          <li><b>경과 요약</b> — 이틀 이상 이어진 쟁점은 날짜별 <b>공통 사실만</b>으로 경과를 정리합니다. 무엇을 넣고 뺄지 고르는 과정에서 관점이 끼어들지 않도록, 해석이 갈린 내용은 경과 요약에 쓰지 않고 날짜별 비교에서만 보여줍니다. 지난 날짜의 비교는 지우지 않고 남겨 둡니다.</li>
        </ol>
        <p>운영자는 쟁점 묶기와 요약에 손대지 않습니다. 오류는 의견을 받아 기준(지시문)을 고치는 방식으로 대응하며, 지시문을 바꾸면 이 페이지에 그대로 반영됩니다.</p></section>

      <section class="section"><h2>일부러 하지 않는 것</h2>
        <ul>
          <li><b>방송사에 ‘진보/보수’ 라벨을 붙이지 않습니다.</b> 성향 평가는 시기와 쟁점에 따라 달라지고, 라벨 자체가 판단을 미리 정해 버리기 때문입니다.</li>
          <li><b>방송사 순서를 고정하지 않습니다.</b> 영상이 있는 방송사를 위에 두되, 그 안의 순서는 매번 무작위로 섞습니다.</li>
          <li><b>정당을 연상시키는 색을 쓰지 않습니다.</b> 화면은 무채색으로만 구성했습니다.</li>
          <li><b>조회수·인기순으로 줄 세우지 않습니다.</b> 쟁점은 최근 갱신순, 의견은 최신순이며 추천·비추천 기능을 두지 않습니다.</li>
        </ul></section>

      <section class="section"><h2>한계</h2>
        <ul>
          <li>AI 요약은 틀릴 수 있습니다. 판단의 근거는 반드시 원본 영상으로 확인해 주세요.</li>
          <li>방송사 이름을 가려도 영상 속 로고·앵커를 통해 AI가 방송사를 짐작할 가능성은 남아 있습니다.</li>
          <li>유튜브에 올라오지 않은 보도, 수집 기간 밖의 보도는 반영되지 않습니다. ‘수집된 영상 없음’이 ‘보도하지 않음’을 뜻하지는 않습니다.</li>
          <li>한 번의 비교에 넣을 수 있는 영상 길이에 한도가 있어, 일부 방송사가 비교에서 빠질 수 있습니다. 빠진 경우 쟁점 페이지에 표시합니다.</li>
          <li>쟁점 묶기가 잘못될 수 있습니다(서로 다른 사안이 한 쟁점에 들어가거나, 같은 사안이 둘로 나뉘는 경우).</li>
        </ul></section>

      <section class="section"><h2>AI 지시문 전문</h2>
        <p class="section-note">사용 모델: ${esc(META.model)} · 아래 지시문이 실제로 쓰이는 그대로입니다.</p>
        <details><summary>① 쟁점 묶기 지시문</summary><pre>${esc(META.prompts.group)}</pre></details>
        <details><summary>② 날짜별 비교 분석 지시문</summary><pre>${esc(META.prompts.analyze)}</pre></details>
        ${META.prompts.progress ? `<details><summary>③ 경과 요약 지시문</summary><pre>${esc(META.prompts.progress)}</pre></details>` : ""}</section>

      <section class="section"><h2>의견</h2>
        <p>불공정해 보이는 요약, 잘못 묶인 쟁점, 빠진 관점이 있다면 <a href="about.html#comments">소개 페이지의 의견란</a>에 남겨 주세요.</p></section>
    </div>`;
  }

  // ───────── 시작 ─────────
  async function init() {
    const tg = $("#blind-toggle");
    tg.checked = blind;
    document.querySelectorAll("[data-nav]").forEach((a) => { if (a.dataset.nav === PAGE) a.setAttribute("aria-current", "page"); });
    try { META = await getJSON("data/meta.json"); }
    catch { app.innerHTML = `<div class="empty">데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>`; return; }
    $("#mock-banner").hidden = !META.mock;
    $("#foot-updated").textContent = `마지막 수집: ${fmt(META.generated_at)} (${CFG.UPDATE_INTERVAL_TEXT || ""} 갱신)`;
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
    render();
  }
  init();
})();

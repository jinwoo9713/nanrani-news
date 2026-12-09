/* 나란히 뉴스 — 보기 전용 정적 사이트. data/issues.json, data/meta.json 만 읽습니다. */
(() => {
  "use strict";
  const CFG = window.SITE_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const app = $("#app");

  let META = null, ISSUES = [];
  const store = {
    get(k, d) { try { const v = localStorage.getItem("nr:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("nr:" + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  let blind = store.get("blind", false);
  let revealed = false;      // 현재 페이지에서만 방송사 공개
  let alias = {};            // 블라인드 모드용 임시 이름 (페이지마다 새로 섞음)

  // ───────── 유틸 ─────────
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (iso, withTime = true) => {
    if (!iso) return "";
    const o = { timeZone: "Asia/Seoul", month: "long", day: "numeric" };
    if (withTime) Object.assign(o, { hour: "numeric", minute: "2-digit" });
    return new Date(iso).toLocaleString("ko-KR", o);
  };
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const hidden = () => blind && !revealed;
  const chName = (k) => hidden() ? (alias[k] || "방송사 ?") : ((META.channels.find((c) => c.key === k) || {}).name || k);
  const anonTitle = (t) => {
    if (!hidden()) return t;
    let s = t.replace(/#\S+/g, "");
    [...(META.brand_words || [])].sort((a, b) => b.length - a.length).forEach((w) => { s = s.split(w).join(""); });
    s = s.replace(/\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\.?/g, "").replace(/\[[\s/|·,]*\]|\([\s/|·,]*\)/g, "");
    return s.replace(/(\s*[/|]\s*)+$/, "").replace(/\s{2,}/g, " ").trim();
  };
  const chips = (keys) => `<span class="chips">${(keys || []).map((k) => `<span class="chip">${esc(chName(k))}</span>`).join("")}</span>`;
  const feedbackUrl = (issue) => {
    if (!CFG.FEEDBACK_FORM_URL) return "";
    const u = CFG.FEEDBACK_FORM_URL;
    if (!issue || !CFG.FEEDBACK_ISSUE_ENTRY) return u;
    return `${u}${u.includes("?") ? "&" : "?"}usp=pp_url&${CFG.FEEDBACK_ISSUE_ENTRY}=${encodeURIComponent(`${issue.title} [${issue.id}]`)}`;
  };
  const feedbackBtn = (issue, label) => {
    const u = feedbackUrl(issue);
    return u
      ? `<a class="btn secondary" href="${esc(u)}" target="_blank" rel="noopener">${esc(label)}</a>`
      : `<a class="btn secondary" aria-disabled="true" title="config.js 에 설문지 주소를 넣으면 활성화됩니다">${esc(label)} (준비 중)</a>`;
  };
  const newAliases = (keys) => { alias = {}; keys.forEach((k, i) => { alias[k] = `방송사 ${i + 1}`; }); };

  // ───────── 시청 분포 ─────────
  function renderBalance() {
    const views = store.get("views", {});
    const total = Object.values(views).reduce((a, b) => a + b, 0);
    const el = $("#balance");
    if (!total) {
      el.innerHTML = `<div class="balance-card"><span class="balance-label">내가 열어본 방송사</span><span class="balance-note">영상을 열어보면 어느 방송사 영상을 주로 봤는지 여기에 쌓입니다. (이 브라우저에만 저장)</span></div>`;
      return;
    }
    const max = Math.max(...META.channels.map((c) => views[c.key] || 0), 1);
    const bars = META.channels.map((c) => {
      const n = views[c.key] || 0;
      const label = blind ? "·" : esc(c.name);
      return `<div class="balance-bar" title="${blind ? "" : esc(c.name) + " "}${n}회"><i style="height:${Math.round((n / max) * 30) + 2}px"></i><span>${label}</span></div>`;
    }).join("");
    const seen = META.channels.filter((c) => views[c.key]).length;
    el.innerHTML = `<div class="balance-card">
      <span class="balance-label">내가 열어본 방송사<br><b>${seen} / ${META.channels.length}곳</b> · ${total}회</span>
      <div class="balance-bars" aria-hidden="true">${bars}</div>
      <button class="btn-ghost" id="balance-reset">초기화</button>
    </div>`;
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

  // ───────── 목록 ─────────
  function renderList() {
    newAliases(shuffle(META.channels.map((c) => c.key)));
    const showSingle = store.get("showSingle", false);
    const n = META.channels.length;
    const list = ISSUES.filter((i) => showSingle || Object.keys(i.coverage).length >= 2);
    const cards = list.map((i) => {
      const covered = Object.keys(i.coverage);
      const cells = blind
        ? META.channels.map((_, k) => `<span class="cov-cell ${k < covered.length ? "on" : ""}">&nbsp;</span>`).join("")
        : META.channels.map((c) => `<span class="cov-cell ${i.coverage[c.key] ? "on" : ""}">${esc(c.name)}</span>`).join("");
      return `<a class="issue-card" href="#/i/${encodeURIComponent(i.id)}">
        <h2>${esc(i.title)}</h2>
        <div class="issue-sub"><span>최근 갱신 ${esc(fmt(i.updated_at))}</span>${i.analysis ? `<span class="badge">AI 비교 있음</span>` : ""}</div>
        <div class="cov-row" aria-label="${covered.length}곳 보도">${cells}<span class="cov-count">${covered.length} / ${n}곳</span></div>
      </a>`;
    }).join("");
    app.innerHTML = `
      <div class="page-head"><h1>${esc(CFG.SITE_TAGLINE || "쟁점 목록")}</h1>
        <p>각 쟁점을 누르면 방송사별 보도와 AI 비교 요약을 볼 수 있습니다. 진하게 표시된 칸이 해당 쟁점 영상이 수집된 방송사입니다.</p></div>
      <div class="toolbar"><span>쟁점 ${list.length}개</span>
        <label><input type="checkbox" id="show-single" ${showSingle ? "checked" : ""}> 한 곳에서만 수집된 쟁점도 보기</label></div>
      <div class="issues">${cards || `<div class="empty">아직 표시할 쟁점이 없습니다. 다음 수집 때 다시 확인해 주세요.</div>`}</div>`;
    $("#show-single").onchange = (e) => { store.set("showSingle", e.target.checked); renderList(); };
  }

  // ───────── 쟁점 상세 ─────────
  function renderIssue(id) {
    const i = ISSUES.find((x) => x.id === id);
    if (!i) { app.innerHTML = `<a class="back" href="#/">← 쟁점 목록</a><div class="empty">쟁점을 찾을 수 없습니다. 보관 기간(${META.rules.issue_keep_days}일)이 지났을 수 있습니다.</div>`; return; }
    // 영상이 있는 방송사 먼저(그 안에서는 무작위), 그다음 영상 없는 방송사(무작위)
    const keys = META.channels.map((c) => c.key);
    const order = [...shuffle(keys.filter((k) => i.coverage[k])), ...shuffle(keys.filter((k) => !i.coverage[k]))];
    newAliases(order);
    const a = i.analysis;
    const per = (a && a.per_channel) || {};

    const rows = order.map((k) => {
      const vids = i.coverage[k] || [];
      if (!vids.length) return `<tr class="off"><td class="ch">${esc(chName(k))}</td><td class="num">0</td><td class="ttl">수집된 영상 없음</td><td></td></tr>`;
      const v = vids[0];
      const more = vids.length > 1
        ? `<details class="more"><summary>다른 영상 ${vids.length - 1}개</summary><ul>${vids.slice(1).map((o) =>
            `<li><a href="#" data-play="${esc(o.id)}" data-ch="${esc(k)}" data-title="${esc(o.title)}">${esc(anonTitle(o.title))}</a> <span>${esc(fmt(o.published_at))}</span></li>`).join("")}</ul></details>` : "";
      return `<tr><td class="ch">${esc(chName(k))}</td><td class="num">${vids.length}</td>
        <td class="ttl">${esc(anonTitle(v.title))}<small>${esc(fmt(v.published_at))}${per[k] ? ` · AI 한 줄: ${esc(per[k])}` : ""}</small>${more}</td>
        <td class="play"><button data-play="${esc(v.id)}" data-ch="${esc(k)}" data-title="${esc(v.title)}">▶ 보기</button></td></tr>`;
    }).join("");

    const covered = Object.keys(i.coverage);
    let analysisHtml;
    if (a) {
      const excluded = covered.filter((k) => !a.analyzed_channels.includes(k));
      analysisHtml = `<section class="section">
        <h2>AI 비교 <span class="ai-tag">AI 자동 생성 · 오류가 있을 수 있음</span></h2>
        <p class="section-note">AI에게는 방송사 이름을 가린 채 영상만 보여주고 비교하게 했습니다. 방송사 표시는 분석이 끝난 뒤 붙인 것입니다.</p>
        <h3 class="sub-h">공통으로 전한 사실</h3>
        ${a.common_facts.length ? `<ul class="facts">${a.common_facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}
        <h3 class="sub-h">일부만 다룬 사실</h3>
        <p class="section-note">다른 방송사가 이 사실을 부정했다는 뜻이 아니라, 수집된 영상에서 다루지 않았다는 뜻입니다.</p>
        ${a.partial_facts.length ? `<ul class="facts">${a.partial_facts.map((p) => `<li><span>${esc(p.fact)}</span>${chips(p.channels)}</li>`).join("")}</ul>` : `<p class="section-note">없음</p>`}
        <h3 class="sub-h">해석·강조가 갈린 지점</h3>
        ${a.framing_differences.length ? a.framing_differences.map((f) => `<div class="frame"><div class="frame-point">${esc(f.point)}</div>
          <div class="positions">${f.positions.map((p) => `<div class="position">${chips(p.channels)}<div>${esc(p.description)}</div></div>`).join("")}</div></div>`).join("") : `<p class="section-note">뚜렷한 차이가 발견되지 않았습니다.</p>`}
        ${a.caution ? `<div class="caution"><b>분석의 한계</b> · ${esc(a.caution)}</div>` : ""}
        <div class="analysis-foot">분석에 포함: ${a.analyzed_channels.map((k) => esc(chName(k))).join(", ")}${excluded.length ? ` · 영상 길이 한도로 제외: ${excluded.map((k) => esc(chName(k))).join(", ")}` : ""} · ${esc(fmt(a.analyzed_at))} · 모델 ${esc(a.model)}</div>
      </section>`;
    } else {
      analysisHtml = `<section class="section"><h2>AI 비교</h2><p class="section-note" style="margin:0">${covered.length < 2
        ? "지금은 한 곳의 영상만 수집되어 비교할 대상이 없습니다. 다른 방송사 영상이 수집되면 자동으로 비교합니다."
        : "비교 분석 대기 중입니다. 다음 수집 때 분석됩니다."}</p></section>`;
    }

    app.innerHTML = `
      <a class="back" href="#/">← 쟁점 목록</a>
      <div class="issue-head"><h1>${esc(i.title)}</h1>
        <div class="issue-sub"><span>처음 수집 ${esc(fmt(i.created_at))}</span><span>최근 갱신 ${esc(fmt(i.updated_at))}</span><span>${covered.length} / ${META.channels.length}곳</span></div>
        ${i.keywords.length ? `<div class="kw">${i.keywords.map((k) => `<span class="badge">${esc(k)}</span>`).join("")}</div>` : ""}
      </div>
      ${a ? `<section class="section"><h2>한눈에 보기 <span class="ai-tag">AI 자동 생성</span></h2><p class="summary">${esc(a.summary)}</p>
        <div class="row-actions">${feedbackBtn(i, "이 쟁점에 대한 의견 보내기")}${hidden() ? `<button class="btn" id="reveal">방송사 이름 공개</button>` : ""}</div></section>` : ""}
      <section class="section">
        <h2>보도 매트릭스</h2>
        <p class="section-note">최근 ${META.rules.lookback_hours}시간 안에 각 방송사 공식 유튜브 채널에 올라온 영상 기준입니다. ‘수집된 영상 없음’이 곧 ‘보도하지 않음’을 뜻하지는 않습니다. 영상이 수집된 방송사를 위에 두되, 그 안의 순서는 볼 때마다 무작위로 바뀝니다.</p>
        <table class="matrix"><thead><tr><th>방송사</th><th class="num">영상</th><th>최신 영상 제목</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        ${!a ? `<div class="row-actions">${feedbackBtn(i, "이 쟁점에 대한 의견 보내기")}${hidden() ? `<button class="btn" id="reveal">방송사 이름 공개</button>` : ""}</div>` : ""}
      </section>
      ${analysisHtml}`;

    app.querySelectorAll("[data-play]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      openPlayer(b.dataset.play, b.dataset.title, b.dataset.ch);
    }));
    const r = $("#reveal");
    if (r) r.onclick = () => { revealed = true; renderIssue(id); };
    window.scrollTo(0, 0);
  }

  // ───────── 운영 원칙 ─────────
  function renderAbout() {
    const R = META.rules;
    const fb = feedbackUrl(null);
    app.innerHTML = `<div class="about">
      <h1>운영 원칙</h1>
      <p class="section-note">이 사이트가 무엇을, 어떤 기준으로, 어떻게 보여주는지 모두 공개합니다.</p>

      <section class="section"><h2>왜 만들었나</h2>
        <p>한 언론사의 보도만 보면 그 언론사가 고른 사실과 관점이 곧 내 관점이 되기 쉽습니다. 이 사이트는 뉴스를 직접 만들지 않고, 같은 쟁점을 여러 방송사가 어떻게 다뤘는지 나란히 놓아 차이를 직접 보도록 돕습니다.</p></section>

      <section class="section"><h2>무엇을 모으나</h2>
        <dl class="kv">
          <dt>대상</dt><dd>${META.channels.map((c) => esc(c.name)).join(", ")} — 각 방송사 공식 유튜브 채널</dd>
          <dt>주기</dt><dd>${esc(CFG.UPDATE_INTERVAL_TEXT || "")} 자동 수집 · 각 채널의 최신 영상 50개 중 최근 ${R.lookback_hours}시간 이내 영상</dd>
          <dt>제외</dt><dd>${R.min_video_sec}초 미만(예고·쇼츠), ${Math.round(R.max_video_sec / 60)}분 초과(전체 방송 다시보기), 라이브, 비공개·퍼가기 금지 영상, 같은 방송사의 같은 제목 재업로드</dd>
          <dt>보관</dt><dd>최근 ${R.issue_keep_days}일 안에 갱신된 쟁점</dd>
        </dl></section>

      <section class="section"><h2>어떻게 처리하나</h2>
        <ol>
          <li><b>쟁점 묶기</b> — AI가 영상 제목과 설명만 보고 공적 쟁점인지 판단하고, 같은 구체적 사건·법안·결정을 다룬 영상끼리 묶습니다. 확실하지 않으면 합치지 않도록 지시했습니다.</li>
          <li><b>블라인드 비교</b> — 같은 쟁점에서 방송사별 최신 영상 1개씩을 AI에게 보여줍니다. 이때 방송사 이름은 ‘영상 A, B…’로 가리고, 제목에 붙은 방송사·프로그램 이름도 지웁니다.</li>
          <li><b>분리 정리</b> — 공통 사실 / 일부만 다룬 사실 / 해석이 갈린 지점을 나눠 적게 합니다. 어느 쪽이 옳은지는 판정하지 않습니다.</li>
        </ol>
        <p>운영자는 쟁점 묶기와 요약에 손대지 않습니다. 오류는 아래 피드백으로 받아 기준(지시문)을 고치는 방식으로 대응하며, 지시문을 바꾸면 이 페이지에 그대로 반영됩니다.</p></section>

      <section class="section"><h2>일부러 하지 않는 것</h2>
        <ul>
          <li><b>방송사에 ‘진보/보수’ 라벨을 붙이지 않습니다.</b> 성향 평가는 시기와 쟁점에 따라 달라지고, 라벨 자체가 판단을 미리 정해 버리기 때문입니다. 대신 쟁점마다 실제 보도를 비교합니다.</li>
          <li><b>방송사 순서를 고정하지 않습니다.</b> 화면을 열 때마다 무작위로 섞습니다.</li>
          <li><b>정당을 연상시키는 색을 쓰지 않습니다.</b> 화면은 무채색으로만 구성했습니다.</li>
          <li><b>조회수·인기순으로 줄 세우지 않습니다.</b> 최근 갱신순입니다.</li>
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
        <details><summary>② 비교 분석 지시문</summary><pre>${esc(META.prompts.analyze)}</pre></details></section>

      <section class="section"><h2>피드백</h2>
        <p>불공정해 보이는 요약, 잘못 묶인 쟁점, 빠진 관점이 있다면 알려 주세요. 각 쟁점 페이지의 ‘의견 보내기’ 버튼을 쓰면 어느 쟁점인지 자동으로 적힙니다.</p>
        <div class="row-actions">${fb ? `<a class="btn" href="${esc(fb)}" target="_blank" rel="noopener">의견 보내기</a>` : `<a class="btn" aria-disabled="true">의견 보내기 (준비 중)</a>`}</div></section>
    </div>`;
    window.scrollTo(0, 0);
  }

  // ───────── 라우팅 ─────────
  function route() {
    revealed = false;
    closePlayer();
    const h = location.hash || "#/";
    if (h.startsWith("#/i/")) renderIssue(decodeURIComponent(h.slice(4)));
    else if (h === "#/about") renderAbout();
    else renderList();
  }

  async function init() {
    document.title = CFG.SITE_NAME || document.title;
    $("#site-name").textContent = CFG.SITE_NAME || "나란히 뉴스";
    const tg = $("#blind-toggle");
    tg.checked = blind;
    tg.onchange = () => { blind = tg.checked; store.set("blind", blind); renderBalance(); route(); };
    try {
      const [m, i] = await Promise.all([
        fetch("data/meta.json", { cache: "no-cache" }).then((r) => r.json()),
        fetch("data/issues.json", { cache: "no-cache" }).then((r) => r.json()),
      ]);
      META = m; ISSUES = i;
    } catch (e) {
      app.innerHTML = `<div class="empty">데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>`;
      return;
    }
    $("#mock-banner").hidden = !META.mock;
    $("#foot-updated").textContent = `마지막 수집: ${fmt(META.generated_at)} (${CFG.UPDATE_INTERVAL_TEXT || ""} 갱신)`;
    renderBalance();
    window.addEventListener("hashchange", route);
    route();
  }
  init();
})();

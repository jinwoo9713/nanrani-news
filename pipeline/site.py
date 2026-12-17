"""
사이트 출력.
  docs/index.html, about.html, principles.html   ← 템플릿에서 생성
  docs/i/<쟁점id>.html                           ← 쟁점마다 한 장 (카카오톡 등 공유 미리보기용 태그 포함)
  docs/data/index-recent.json                    ← 첫 화면 목록 (최근 RECENT_DAYS일)
  docs/data/index-archive.json                   ← 그보다 오래된 쟁점 (검색 때만 불러옴)
  docs/data/issues/<쟁점id>.json                 ← 쟁점 상세 (날짜별 보도·분석)
  docs/data/meta.json                            ← 운영 원칙 페이지용 설정·지시문
"""
import html
import json
import os
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, store
from .store import now_iso, parse_iso

KST = ZoneInfo("Asia/Seoul")
DOCS = config.ROOT / "docs"
DATA = DOCS / "data"
TEMPLATE = config.PROMPT_DIR.parent / "templates" / "page.html"


def cfg(name, default):
    return getattr(config, name, default)


def kst_day(iso):
    return parse_iso(iso).astimezone(KST).strftime("%Y-%m-%d")


def site_text():
    """docs/config.js 에서 사이트 이름·소개 문구 읽기"""
    js = (DOCS / "config.js").read_text(encoding="utf-8")
    name = re.search(r'SITE_NAME:\s*"([^"]*)"', js)
    tag = re.search(r'SITE_TAGLINE:\s*"([^"]*)"', js)
    return (name.group(1) if name else "나란히 뉴스"), (tag.group(1) if tag else "")


def resolve_site_url():
    """공유 미리보기용 사이트 주소.
    1) docs/CNAME 에 연결된 도메인이 있으면 그것을 씀 (GitHub Pages 사용자 도메인)
    2) 없으면 SITE_URL 변수 — 마크다운 링크 등이 섞여 들어와도 첫 번째 http(s) 주소만 골라냄
    """
    cname = DOCS / "CNAME"
    if cname.exists():
        lines = cname.read_text(encoding="utf-8").split()
        domain = lines[0].strip() if lines else ""
        if domain:
            return f"https://{domain}/"
    m = re.search(r"https?://[^\s\[\]()<>\"']+", os.environ.get("SITE_URL") or "")
    if not m:
        return ""
    url = m.group(0)
    return url if url.endswith("/") else url + "/"


def write_if_changed(path, text):
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return True


def render_page(tpl, *, base, page, issue_id, title, desc, url, site_name, site_url, noscript=""):
    a = lambda s: html.escape(s or "", quote=True)
    og_image = (site_url + "og.png") if site_url else "og.png"
    rep = {
        "{{BASE}}": a(base), "{{PAGE}}": a(page), "{{ISSUE}}": a(issue_id),
        "{{TITLE}}": a(title), "{{DESC}}": a(desc), "{{URL}}": a(url),
        "{{IMAGE}}": a(og_image), "{{SITE_NAME}}": a(site_name), "{{NOSCRIPT}}": noscript,
    }
    out = tpl
    for k, v in rep.items():
        out = out.replace(k, v)
    return out


def short(s, n):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def build_issue(i, videos):
    days = {}
    for vid in i["video_ids"]:
        v = videos.get(vid)
        if not v or v.get("status") != "assigned":
            continue
        d = kst_day(v["published_at"])
        days.setdefault(d, {}).setdefault(v["channel"], []).append(
            {"id": v["id"], "title": v["title"], "published_at": v["published_at"], "duration_sec": v["duration_sec"]})
    for cov in days.values():
        for lst in cov.values():
            lst.sort(key=lambda x: x["published_at"], reverse=True)
    analyses = {d: x.get("analysis") for d, x in i.get("days", {}).items()}
    all_days = sorted(set(days) | {d for d, a in analyses.items() if a})
    day_list = [{"date": d, "coverage": days.get(d, {}), "analysis": analyses.get(d)} for d in all_days]
    prog = i.get("progress")
    return {
        "id": i["id"], "title": i["title"], "keywords": i.get("keywords", []), "category": i.get("category"),
        "created_at": i["created_at"], "updated_at": i["updated_at"],
        "progress": {"overview": prog["overview"], "updated_at": prog["updated_at"]} if prog and prog.get("overview") else None,
        "days": day_list,
    }


def index_entry(d, now):
    chans, titles, latest_by_ch = [], [], {}
    ch24, v24 = set(), 0
    for day in d["days"]:
        for ch, lst in day["coverage"].items():
            if ch not in chans:
                chans.append(ch)
            titles += [x["title"] for x in lst]
            for x in lst:
                if ch not in latest_by_ch or x["published_at"] > latest_by_ch[ch]["published_at"]:
                    latest_by_ch[ch] = x
                if now - parse_iso(x["published_at"]) <= timedelta(hours=24):
                    ch24.add(ch)
                    v24 += 1
    latest = next((x["analysis"] for x in reversed(d["days"]) if x["analysis"]), None)
    snippet = (d["progress"] or {}).get("overview") or (latest or {}).get("summary") or ""
    return {"id": d["id"], "t": d["title"], "k": d["keywords"][:6], "cat": d.get("category") or "",
            "c": d["created_at"], "u": d["updated_at"],
            "ch": chans, "n": sum(1 for x in d["days"] if x["coverage"]), "a": bool(latest),
            "h24": len(ch24), "v24": v24,
            # 카드 썸네일은 화면에서 이 중 하나를 무작위로 고름 (특정 방송사가 대표가 되지 않도록)
            "th": [x["id"] for x in latest_by_ch.values()][:9],
            "s": short(snippet, 220), "vt": short(" / ".join(titles), 400)}


def export(videos, issues, yt_calls, mock=False):
    site_name, tagline = site_text()
    site_url = resolve_site_url()
    tpl = TEMPLATE.read_text(encoding="utf-8")
    now = datetime.now(timezone.utc)
    recent_cut = now - timedelta(days=cfg("RECENT_DAYS", 14))
    archive_cut = now - timedelta(days=cfg("ARCHIVE_DAYS", 180))

    recent, archive, keep = [], [], set()
    for i in issues.values():
        if parse_iso(i["updated_at"]) < archive_cut:
            continue
        d = build_issue(i, videos)
        if not d["days"]:
            continue
        keep.add(i["id"])
        write_if_changed(DATA / "issues" / f"{i['id']}.json", json.dumps(d, ensure_ascii=False))
        e = index_entry(d, now)
        (recent if parse_iso(i["updated_at"]) >= recent_cut else archive).append(e)

        latest = next((x["analysis"] for x in reversed(d["days"]) if x["analysis"]), None)
        desc = (d["progress"] or {}).get("overview") or (latest or {}).get("summary") \
            or f"{len(e['ch'])}개 방송사의 보도를 나란히 비교합니다."
        noscript = f"<h1>{html.escape(d['title'])}</h1><p>{html.escape(short(desc, 300))}</p>"
        write_if_changed(DOCS / "i" / f"{i['id']}.html", render_page(
            tpl, base="../", page="issue", issue_id=i["id"], title=f"{d['title']} · {site_name}",
            desc=short(desc, 110), url=f"{site_url}i/{i['id']}.html" if site_url else "",
            site_name=site_name, site_url=site_url, noscript=noscript))

    # 보관 기간이 지난 쟁점 파일 정리
    for folder, ext in ((DATA / "issues", ".json"), (DOCS / "i", ".html")):
        if folder.exists():
            for p in folder.glob(f"*{ext}"):
                if p.stem not in keep:
                    p.unlink()
    old = DATA / "issues.json"  # 예전 버전 파일
    if old.exists():
        old.unlink()

    # HOT: 최근 24시간 동안 보도한 방송사 수가 많은 순 (조회수·인기 지표는 쓰지 않음)
    hot_n, hot_min = cfg("HOT_COUNT", 3), cfg("HOT_MIN_CHANNELS", 3)
    ranked = [e for e in recent if e["h24"] >= hot_min]
    ranked = sorted(ranked, key=lambda e: (-e["h24"], -e["v24"], -parse_iso(e["u"]).timestamp()))
    for r, e in enumerate(ranked[:hot_n], 1):
        e["hot"] = r
    recent.sort(key=lambda x: x["u"], reverse=True)
    archive.sort(key=lambda x: x["u"], reverse=True)
    store.save(DATA / "index-recent.json", recent, pretty=False)
    store.save(DATA / "index-archive.json", archive, pretty=False)

    for fname, page, title, desc in (
        ("index.html", "list", site_name, tagline),
        ("about.html", "about", f"소개 · {site_name}", "이 사이트가 왜 만들어졌고, 중립을 어떻게 지키는지 설명합니다."),
        ("principles.html", "principles", f"운영 원칙 · {site_name}", "수집 기준, AI 처리 방식, 지시문 전문과 한계를 공개합니다."),
    ):
        write_if_changed(DOCS / fname, render_page(
            tpl, base="./", page=page, issue_id="", title=title, desc=desc,
            url=(site_url + ("" if fname == "index.html" else fname)) if site_url else "",
            site_name=site_name, site_url=site_url))

    from .ai import _prompt, _read
    prompts = {k: _prompt(k) for k in ("group", "analyze", "progress", "categorize")}
    meta = {
        "generated_at": now_iso(),
        "mock": mock,
        "channels": [{"key": c["key"], "name": c["name"]} for c in config.CHANNELS],
        "model": "예시 데이터(AI 미사용)" if mock else config.GEMINI_MODEL,
        "brand_words": config.BRAND_WORDS,
        "rules": {
            "lookback_hours": config.LOOKBACK_HOURS,
            "min_video_sec": config.MIN_VIDEO_SEC,
            "max_video_sec": config.MAX_VIDEO_SEC,
            "issue_active_days": cfg("ISSUE_ACTIVE_DAYS", 7),
            "recent_days": cfg("RECENT_DAYS", 14),
            "archive_days": cfg("ARCHIVE_DAYS", 180),
            "analyze_interval_hours": cfg("ANALYZE_INTERVAL_HOURS", 12),
            "video_max_sec": cfg("VIDEO_MAX_SEC", 180),
            "video_frame_every_sec": round(1 / cfg("VIDEO_FPS", 0.5)),
            "hot_count": hot_n,
            "hot_min_channels": hot_min,
        },
        "categories": ["정치", "경제", "사회", "국제·안보"],
        "category_rules": _read("category_rules"),
        "prompts": prompts,
        "stats": {"issues_recent": len(recent), "issues_archive": len(archive),
                  "videos_tracked": len(videos), "youtube_api_calls_this_run": yt_calls},
    }
    store.save(DATA / "meta.json", meta)
    print(f"  사이트 저장: 최근 쟁점 {len(recent)}개, 보관 {len(archive)}개, 쟁점 페이지 {len(keep)}개")

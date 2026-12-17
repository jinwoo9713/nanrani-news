"""
전체 파이프라인 1회 실행.

    python -m pipeline.run            # 실제 실행 (YOUTUBE_API_KEY, GEMINI_API_KEY 필요)
    python -m pipeline.run --mock     # 네트워크 없이 예시 데이터로 실행 (화면 확인용)

순서: ① 수집 → ② 중복 제거·필터 → ③ 쟁점 묶기(AI) → ④ 날짜별 비교 분석(AI) → ⑤ 경과 요약(AI) → ⑥ 사이트 출력
"""
import argparse
import os
import re
import string
import sys
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, store
from .store import now_iso, parse_iso

KST = ZoneInfo("Asia/Seoul")
START = time.time()


def out_of_time(stage):
    """실행 시간 예산(기본 30분)을 넘으면 AI 작업을 멈추고 지금까지 결과를 저장 → 다음 실행에서 이어서"""
    budget = cfg("RUN_TIME_BUDGET_MIN", 30) * 60
    if time.time() - START > budget:
        print(f"  ⏱ 실행 시간 {int((time.time() - START) // 60)}분 경과 — {stage}은(는) 다음 실행에서 이어서 합니다")
        return True
    return False


def cfg(name, default):
    """예전 config.py 에 없는 새 설정은 기본값을 씀 (config.py 를 덮어쓰지 않아도 동작하도록)"""
    return getattr(config, name, default)


CATEGORIES = ["정치", "경제", "사회", "국제·안보"]


def clean_category(c):
    c = (c or "").strip()
    if c in ("국제", "안보", "외교", "국제/안보", "국제안보"):
        c = "국제·안보"
    return c if c in CATEGORIES else None


def merge_keywords(new, old, cap=8):
    out = []
    for k in list(new or []) + list(old or []):
        k = (k or "").strip()
        if k and k not in out and len(k) <= 15:
            out.append(k)
    return out[:cap]


def state_files(mock=False):
    d = config.STATE_DIR.parent / "state_mock" if mock else config.STATE_DIR
    return {k: d / f"{k}.json" for k in ("channels", "videos", "issues", "usage")}


# ───────────────────────── 유틸 ─────────────────────────
def kst_day(iso: str) -> str:
    return parse_iso(iso).astimezone(KST).strftime("%Y-%m-%d")


def today_kst() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d")


def norm_title(t: str) -> str:
    """중복 판별용: 날짜·괄호·기호·공백 제거"""
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|【[^】]*】", "", t)
    t = re.sub(r"\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\.?", "", t)
    for w in config.BRAND_WORDS:
        t = t.replace(w, "")
    t = re.sub(rf"[\s{re.escape(string.punctuation)}…·“”‘’/|#]+", "", t)
    return t.lower()


def anonymize_title(t: str) -> str:
    """AI 블라인드 분석용: 방송사·프로그램 이름과 날짜 꼬리표, 해시태그 제거"""
    t = re.sub(r"#\S+", "", t)
    for w in sorted(config.BRAND_WORDS, key=len, reverse=True):
        t = t.replace(w, "")
    t = re.sub(r"\d{4}[.\-]\d{1,2}[.\-]\d{1,2}\.?", "", t)
    t = re.sub(r"(\s*[/|]\s*)+$", "", t.strip())
    t = re.sub(r"\[[\s/|·,]*\]|\([\s/|·,]*\)", "", t)
    return re.sub(r"\s{2,}", " ", t).strip(" /|-")


def budget_day() -> str:
    # Gemini 무료 한도는 태평양 시간 자정에 초기화된다고 보고 보수적으로 계산
    return datetime.now(ZoneInfo("America/Los_Angeles")).strftime("%Y-%m-%d")


def latest_text(issue) -> str:
    """쟁점 묶기 때 AI에게 알려줄 '가장 최근 진행' 한 줄"""
    if issue.get("progress", {}).get("overview"):
        return issue["progress"]["overview"][:200]
    days = issue.get("days", {})
    for d in sorted(days, reverse=True):
        a = days[d].get("analysis") or {}
        if a.get("headline") or a.get("summary"):
            return (a.get("headline") or a.get("summary"))[:200]
    return ""


# ───────────────────────── 예전 데이터 이전 ─────────────────────────
def migrate(issues, videos):
    """v1(쟁점당 분석 1개) → v2(날짜별 분석)"""
    n = 0
    for i in issues.values():
        if i.get("v") == 2:
            continue
        i.setdefault("days", {})
        old = i.pop("analysis", None)
        old_ids = i.pop("analyzed_video_ids", [])
        if old:
            pubs = [videos[v]["published_at"] for v in old_ids if v in videos]
            day = kst_day(max(pubs)) if pubs else kst_day(old.get("analyzed_at", i["updated_at"]))
            old.setdefault("headline", "")
            i["days"][day] = {"analysis": old, "analyzed_video_ids": old_ids}
            i["last_analyzed_at"] = old.get("analyzed_at")
        i["v"] = 2
        n += 1
    if n:
        print(f"  예전 형식 쟁점 {n}개를 새 형식으로 옮김")


# ───────────────────────── ① 수집 ─────────────────────────
def collect(yt, videos, channels_cache):
    cutoff = datetime.now(timezone.utc) - timedelta(hours=config.LOOKBACK_HOURS)
    new_ids = {}
    for c in config.CHANNELS:
        info = channels_cache.get(c["key"])
        if not info or info.get("handle") != c["handle"]:
            info = yt.resolve_channel(c["handle"])
            if not info:
                print(f"  ! {c['name']} 채널({c['handle']})을 찾지 못함 — config.py 핸들 확인 필요")
                continue
            info["handle"] = c["handle"]
            channels_cache[c["key"]] = info
        got = 0
        for vid, pub in yt.recent_upload_ids(info["uploads"]):
            if vid in videos or parse_iso(pub) < cutoff:
                continue
            new_ids[vid] = c["key"]
            got += 1
        print(f"  {c['name']:<8} 새 영상 {got}개")
    if not new_ids:
        return []

    details = yt.video_details(list(new_ids))
    added = []
    for vid, ch in new_ids.items():
        d = details.get(vid)
        if not d:
            continue
        v = {"id": vid, "channel": ch, **d, "issue_id": None, "status": "new"}
        if d["live"] or not d["public"] or not d["embeddable"]:
            v["status"] = "excluded:live_or_private"
        elif d["duration_sec"] < config.MIN_VIDEO_SEC:
            v["status"] = "excluded:too_short"
        elif d["duration_sec"] > config.MAX_VIDEO_SEC:
            v["status"] = "excluded:too_long"
        videos[vid] = v
        added.append(v)
    return added


# ───────────────────────── ② 중복 제거 ─────────────────────────
def mark_duplicates(videos, added):
    """같은 방송사가 같은 제목으로 다시 올린 영상 → 중복 처리"""
    seen, added_ids = {}, {v["id"] for v in added}
    for v in sorted(videos.values(), key=lambda x: x["published_at"]):
        if v["status"].startswith("excluded") or v["status"] == "duplicate":
            continue
        k = (v["channel"], norm_title(v["title"]))
        if k in seen and seen[k] != v["id"]:
            if v["id"] in added_ids:
                v["status"] = "duplicate"
                v["duplicate_of"] = seen[k]
        else:
            seen[k] = v["id"]


# ───────────────────────── ③ 쟁점 묶기 ─────────────────────────
def group(ai, videos, issues):
    pending = [v for v in videos.values() if v["status"] == "new"]
    if not pending:
        return
    active_cut = datetime.now(timezone.utc) - timedelta(days=cfg("ISSUE_ACTIVE_DAYS", 7))
    active = [i for i in issues.values() if parse_iso(i["updated_at"]) >= active_cut]
    for i in active:
        i["_latest"] = latest_text(i)
    n_new = 0
    for b in range(0, len(pending), config.GROUP_BATCH_SIZE):
        batch = pending[b:b + config.GROUP_BATCH_SIZE]
        try:
            res = ai.group(batch, active)
        except Exception as e:
            # Gemini 혼잡(503)·한도 초과(429) 등 → 이 영상들은 'new'로 남겨 두고 다음 실행에서 다시 묶음
            print(f"  ! 쟁점 묶기 실패 — 남은 영상 {len(pending) - b}개는 다음 실행에서 다시 시도: {str(e)[:200]}")
            break
        temp_map = {}
        for ni in res.get("new_issues", []):
            iid = "i" + datetime.now(timezone.utc).strftime("%y%m%d%H%M") + f"{len(issues):04d}"
            while iid in issues:
                iid += "x"
            issues[iid] = {"id": iid, "v": 2, "title": ni.get("title", "(제목 없음)")[:60],
                           "category": clean_category(ni.get("category")), "kw_v": 3,
                           "keywords": merge_keywords(ni.get("keywords"), []), "created_at": now_iso(),
                           "updated_at": now_iso(), "video_ids": [], "days": {}}
            temp_map[ni.get("temp_id")] = iid
            active.append(issues[iid])
            n_new += 1
        done = set()
        for a in res.get("assignments", []):
            v = videos.get(a.get("video_id"))
            if not v or v["status"] != "new":
                continue
            iid = a.get("issue_id")
            iid = temp_map.get(iid, iid)
            if iid and iid in issues:
                v["issue_id"], v["status"] = iid, "assigned"
                issues[iid]["video_ids"].append(v["id"])
                issues[iid]["updated_at"] = now_iso()
            else:
                v["status"] = "excluded:not_issue"
            done.add(v["id"])
        for v in batch:  # AI가 빠뜨린 영상은 다음 실행 때 다시 시도
            if v["id"] not in done:
                v["status"] = "new"
        if b + config.GROUP_BATCH_SIZE < len(pending):
            time.sleep(config.SLEEP_BETWEEN_AI_CALLS)
    for i in issues.values():
        i.pop("_latest", None)
    for iid in [k for k, i in issues.items() if not i["video_ids"]]:
        del issues[iid]
        n_new -= 1
    print(f"  쟁점 묶기 완료: 새 쟁점 {max(n_new, 0)}개, 처리 영상 {len(pending)}개")


# ───────────────────────── ④ 날짜별 비교 분석 ─────────────────────────
def day_representatives(issue, videos, day):
    """그날 올라온 영상 중 방송사별 최신 1개씩, 총길이 상한 안에서"""
    by_ch = {}
    for vid in issue["video_ids"]:
        v = videos.get(vid)
        if not v or v["status"] != "assigned" or kst_day(v["published_at"]) != day:
            continue
        if v["channel"] not in by_ch or v["published_at"] > by_ch[v["channel"]]["published_at"]:
            by_ch[v["channel"]] = v
    picked, total = [], 0
    cap = cfg("VIDEO_MAX_SEC", 180)  # AI는 각 영상의 앞부분만 봄
    for v in sorted(by_ch.values(), key=lambda x: x["duration_sec"]):
        sec = min(v["duration_sec"], cap)
        if total + sec > config.MAX_REQUEST_VIDEO_SEC or len(picked) >= 10:
            continue
        picked.append(v)
        total += sec
    return picked, total


def analyze(ai, videos, issues, usage):
    """
    - 같은 쟁점은 ANALYZE_INTERVAL_HOURS(기본 12시간)에 한 번만 분석
    - 분석 단위는 '날짜(한국 시간)': 오늘·어제 중 새 영상이 생긴 날을 분석
    - 지난 날짜의 분석은 지우지 않고 쌓음 → 타임라인
    """
    interval = timedelta(hours=cfg("ANALYZE_INTERVAL_HOURS", 12))
    now = datetime.now(timezone.utc)
    t = today_kst()
    y = (datetime.now(KST) - timedelta(days=1)).strftime("%Y-%m-%d")
    day_used = budget_day()
    used = usage.get(day_used, 0)

    todo = []
    for i in issues.values():
        last = i.get("last_analyzed_at")
        if last and now - parse_iso(last) < interval:
            continue
        jobs = []
        for d in (y, t):
            reps, total = day_representatives(i, videos, d)
            if len(reps) < 2:
                continue  # 그날 한 곳만 보도 → 비교 대상 없음
            prev = i.get("days", {}).get(d, {}).get("analyzed_video_ids", [])
            if sorted(v["id"] for v in reps) == sorted(prev):
                continue  # 바뀐 게 없음
            jobs.append((d, reps, total))
        if jobs:
            todo.append((max(len(j[1]) for j in jobs), i, jobs))
    # 보도한 방송사가 많은 쟁점 → 최근 갱신된 쟁점 순
    todo.sort(key=lambda x: (-x[0], -parse_iso(x[1]["updated_at"]).timestamp()))

    done = 0
    print(f"  분석 대상 쟁점 {len(todo)}개 (이번 실행 최대 {config.MAX_ISSUES_PER_RUN}개)")
    for _, issue, jobs in todo:
        if done >= config.MAX_ISSUES_PER_RUN or getattr(ai, "exhausted", False) or out_of_time("남은 분석"):
            break
        analyzed_any = False
        for day, reps, total in jobs:
            if used + total > config.DAILY_VIDEO_SEC_BUDGET:
                print(f"  오늘 영상 분석 한도 도달 ({used // 60}분 사용) — 나머지는 다음 실행에서")
                usage[day_used] = used
                return
            labels = string.ascii_uppercase
            labeled = [(labels[k], anonymize_title(v["title"]), v["id"]) for k, v in enumerate(reps)]
            label_to_ch = {labels[k]: v["channel"] for k, v in enumerate(reps)}
            try:
                res = ai.analyze(issue["title"], labeled, day=f"{int(day[5:7])}월 {int(day[8:10])}일")
            except Exception as e:
                print(f"  ! 분석 실패 [{issue['title']} / {day}]: {e}")
                continue
            used += total
            usage[day_used] = used

            def to_ch(lst):
                return [label_to_ch[x.strip().upper()] for x in (lst or []) if x.strip().upper() in label_to_ch]

            issue.setdefault("days", {})[day] = {
                "analysis": {
                    "headline": res.get("headline", ""),
                    "summary": res.get("summary", ""),
                    "background": res.get("background", ""),
                    "keywords": merge_keywords(res.get("keywords"), [], cap=6),
                    "common_facts": res.get("common_facts", []),
                    "partial_facts": [{"fact": p.get("fact", ""), "channels": to_ch(p.get("videos"))}
                                      for p in res.get("partial_facts", [])],
                    "framing_differences": [
                        {"point": f.get("point", ""),
                         "positions": [{"channels": to_ch(p.get("videos")), "description": p.get("description", "")}
                                       for p in f.get("positions", [])]}
                        for f in res.get("framing_differences", [])],
                    "per_channel": {label_to_ch[p["video"].strip().upper()]: p.get("one_line", "")
                                    for p in res.get("per_video", [])
                                    if p.get("video", "").strip().upper() in label_to_ch},
                    "caution": res.get("caution", ""),
                    "analyzed_channels": [v["channel"] for v in reps],
                    "analyzed_at": now_iso(),
                    "model": getattr(ai, "model", "mock"),
                },
                "analyzed_video_ids": [v["id"] for v in reps],
            }
            issue["keywords"] = merge_keywords(res.get("keywords"), issue.get("keywords"))
            analyzed_any = True
            print(f"  분석 완료: {issue['title']} / {day} ({len(reps)}개 방송사, {total // 60}분)")
            time.sleep(config.SLEEP_BETWEEN_AI_CALLS)
        if analyzed_any:
            issue["last_analyzed_at"] = now_iso()
            issue["needs_progress"] = True
            done += 1
    for k in sorted(usage)[:-7]:
        del usage[k]


# ───────────────────────── 분야·키워드 정리 (분야가 없는 쟁점만) ─────────────────────────
def categorize(ai, issues, videos):
    """예전 쟁점이나 AI가 분야를 빠뜨린 쟁점을 제목·영상 제목만으로 분류 (텍스트만 사용)"""
    todo = [i for i in issues.values() if not i.get("category") or i.get("kw_v") != 3]
    n = 0
    for b in range(0, len(todo), 50):
        if getattr(ai, "exhausted", False) or out_of_time("분야 정리"):
            return
        batch = todo[b:b + 50]
        payload = [{"id": i["id"], "title": i["title"], "keywords": i.get("keywords", []),
                    "video_titles": [videos[v]["title"] for v in i["video_ids"][-5:] if v in videos]} for i in batch]
        try:
            res = ai.categorize(payload)
        except Exception as e:
            print(f"  ! 분야 분류 실패(다음 실행에서 재시도): {e}")
            return
        for it in res.get("items", []):
            i = issues.get(it.get("id"))
            if not i:
                continue
            cat = clean_category(it.get("category"))
            if cat:
                i["category"] = cat
            if it.get("keywords"):
                i["keywords"] = merge_keywords(it["keywords"], [])
            i["kw_v"] = 3
            n += 1
        time.sleep(config.SLEEP_BETWEEN_AI_CALLS)
    if n:
        print(f"  분야·키워드 정리 {n}건")


# ───────────────────────── ⑤ 경과 요약 ─────────────────────────
def progress(ai, issues):
    """분석된 날이 2일 이상인 쟁점: 날짜별 '공통 사실'만으로 경과를 요약 (텍스트만 사용 → 한도 부담 적음)"""
    n = 0
    for i in issues.values():
        if not i.get("needs_progress"):
            continue
        if getattr(ai, "exhausted", False) or out_of_time("경과 요약"):
            break  # needs_progress 표시는 남겨 두어 다음 실행에서 처리
        i.pop("needs_progress", None)
        days = {d: x["analysis"] for d, x in i.get("days", {}).items() if x.get("analysis")}
        if len(days) < 2:
            continue
        items = [{"date": f"{int(d[5:7])}월 {int(d[8:10])}일", "headline": a.get("headline", ""),
                  "common_facts": a.get("common_facts", [])} for d, a in sorted(days.items())]
        try:
            res = ai.progress(i["title"], items)
        except Exception as e:
            print(f"  ! 경과 요약 실패 [{i['title']}]: {e}")
            continue
        i["progress"] = {"overview": res.get("overview", ""), "updated_at": now_iso(), "days": sorted(days)}
        n += 1
        time.sleep(config.SLEEP_BETWEEN_AI_CALLS)
    if n:
        print(f"  경과 요약 {n}건 갱신")


def prune(videos, issues):
    cut = datetime.now(timezone.utc) - timedelta(days=cfg("ARCHIVE_DAYS", 180) + 3)
    for iid in [k for k, i in issues.items() if parse_iso(i["updated_at"]) < cut]:
        del issues[iid]
    live = {vid for i in issues.values() for vid in i["video_ids"]}
    vcut = datetime.now(timezone.utc) - timedelta(days=10)
    for vid in [k for k, v in videos.items() if parse_iso(v["published_at"]) < vcut and k not in live]:
        del videos[vid]


def ping_comments():
    """댓글 DB(Supabase 무료 프로젝트)가 오래 안 쓰여 잠들지 않도록 가볍게 한 번 조회"""
    import json
    import requests
    p = config.ROOT / "docs" / "comments-config.json"
    try:
        c = json.loads(p.read_text(encoding="utf-8"))
        if not c.get("SUPABASE_URL") or not c.get("SUPABASE_KEY"):
            return
        base = re.sub(r"(/rest/v1)?/*$", "", c["SUPABASE_URL"].strip())
        # 의견함은 비공개라 읽을 수 없으므로, 내용이 없는 ping 함수를 불러 DB를 깨움 (supabase/private-feedback.sql)
        r = requests.post(f"{base}/rest/v1/rpc/ping", json={},
                          headers={"apikey": c["SUPABASE_KEY"], "Content-Type": "application/json"}, timeout=15)
        print(f"  댓글 DB 확인: {r.status_code}")
    except Exception as e:
        print(f"  댓글 DB 확인 실패(무시): {e}")


# ───────────────────────── main ─────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mock", action="store_true", help="네트워크 없이 예시 데이터로 실행")
    ap.add_argument("--no-analyze", action="store_true", help="④⑤ AI 분석 건너뛰기")
    args = ap.parse_args()

    if args.mock:
        from .mock import MockYouTube, MockAI
        yt, ai = MockYouTube(), MockAI()
        config.SLEEP_BETWEEN_AI_CALLS = 0
        config.LOOKBACK_HOURS = 24 * 4  # 예시 데이터는 여러 날치를 한 번에 수집
    else:
        ykey, gkey = os.environ.get("YOUTUBE_API_KEY"), os.environ.get("GEMINI_API_KEY")
        if not ykey or not gkey:
            sys.exit("YOUTUBE_API_KEY 와 GEMINI_API_KEY 환경변수가 필요합니다.")
        from .youtube import YouTube
        from .ai import Gemini
        yt, ai = YouTube(ykey), Gemini(gkey)

    f = state_files(args.mock)
    channels = store.load(f["channels"], {})
    videos = store.load(f["videos"], {})
    issues = store.load(f["issues"], {})
    usage = store.load(f["usage"], {})
    migrate(issues, videos)

    print("① 수집")
    added = collect(yt, videos, channels)
    print(f"  새 영상 합계 {len(added)}개")
    print("② 중복 제거·필터")
    mark_duplicates(videos, added)
    # AI 단계에서 무슨 오류가 나도 실행 전체가 멈추지 않고, 지금까지 결과는 반드시 저장되도록
    stages = [("③ 쟁점 묶기", lambda: group(ai, videos, issues))]
    if not args.no_analyze:
        stages += [("③-2 분야·키워드 정리", lambda: categorize(ai, issues, videos)),
                   ("④ 날짜별 비교 분석", lambda: analyze(ai, videos, issues, usage)),
                   ("⑤ 경과 요약", lambda: progress(ai, issues))]
    for name, fn in stages:
        print(name)
        try:
            fn()
        except Exception as e:
            print(f"  ! {name} 중 오류 — 건너뛰고 저장으로 넘어감: {str(e)[:200]}")
    print("⑥ 저장")
    prune(videos, issues)
    store.save(f["channels"], channels)
    store.save(f["videos"], videos, pretty=False)
    store.save(f["issues"], issues, pretty=False)
    store.save(f["usage"], usage)

    from .site import export
    export(videos, issues, yt.calls, mock=args.mock)
    if not args.mock:
        ping_comments()


if __name__ == "__main__":
    main()

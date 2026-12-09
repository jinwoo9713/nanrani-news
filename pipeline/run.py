"""
전체 파이프라인 1회 실행.

    python -m pipeline.run            # 실제 실행 (YOUTUBE_API_KEY, GEMINI_API_KEY 필요)
    python -m pipeline.run --mock     # 네트워크 없이 예시 데이터로 실행 (화면 확인용)

순서: ① 수집 → ② 중복 제거·필터 → ③ 쟁점 묶기(AI) → ④ 비교 분석(AI) → ⑤ 사이트 데이터 출력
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

def state_files(mock=False):
    d = config.STATE_DIR.parent / "state_mock" if mock else config.STATE_DIR
    return {k: d / f"{k}.json" for k in ("channels", "videos", "issues", "usage")}


# ───────────────────────── 유틸 ─────────────────────────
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
    active_cut = datetime.now(timezone.utc) - timedelta(days=config.ISSUE_ACTIVE_DAYS)
    active = [i for i in issues.values() if parse_iso(i["updated_at"]) >= active_cut]
    n_new = 0
    for b in range(0, len(pending), config.GROUP_BATCH_SIZE):
        batch = pending[b:b + config.GROUP_BATCH_SIZE]
        res = ai.group(batch, active)
        temp_map = {}
        for ni in res.get("new_issues", []):
            iid = "i" + datetime.now(timezone.utc).strftime("%y%m%d%H%M") + f"{len(issues):04d}"
            issues[iid] = {"id": iid, "title": ni.get("title", "(제목 없음)")[:60],
                           "keywords": ni.get("keywords", [])[:8], "created_at": now_iso(),
                           "updated_at": now_iso(), "video_ids": [], "analysis": None,
                           "analyzed_video_ids": []}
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
    # 영상이 하나도 안 붙은 새 쟁점 정리
    for iid in [k for k, i in issues.items() if not i["video_ids"]]:
        del issues[iid]
        n_new -= 1
    print(f"  쟁점 묶기 완료: 새 쟁점 {max(n_new, 0)}개, 처리 영상 {len(pending)}개")


# ───────────────────────── ④ 비교 분석 ─────────────────────────
def representatives(issue, videos):
    """방송사별 최신 영상 1개씩, 총길이 상한 안에서"""
    by_ch = {}
    for vid in issue["video_ids"]:
        v = videos.get(vid)
        if v and v["status"] == "assigned":
            if v["channel"] not in by_ch or v["published_at"] > by_ch[v["channel"]]["published_at"]:
                by_ch[v["channel"]] = v
    picked, total = [], 0
    for v in sorted(by_ch.values(), key=lambda x: x["duration_sec"]):
        if total + v["duration_sec"] > config.MAX_REQUEST_VIDEO_SEC or len(picked) >= 10:
            continue
        picked.append(v)
        total += v["duration_sec"]
    return picked, total


def analyze(ai, videos, issues, usage):
    day = budget_day()
    used = usage.get(day, 0)
    todo = []
    for i in issues.values():
        reps, total = representatives(i, videos)
        if len(reps) < 2:
            continue  # 한 곳만 보도한 쟁점은 비교할 대상이 없음
        if sorted(v["id"] for v in reps) == sorted(i.get("analyzed_video_ids", [])):
            continue  # 바뀐 게 없음
        todo.append((len(reps), i, reps, total))
    # 보도한 방송사가 많은 쟁점 → 최근 갱신된 쟁점 순
    todo.sort(key=lambda x: (-x[0], -parse_iso(x[1]["updated_at"]).timestamp()))

    done = 0
    for _, issue, reps, total in todo:
        if done >= config.MAX_ISSUES_PER_RUN:
            break
        if used + total > config.DAILY_VIDEO_SEC_BUDGET:
            print(f"  오늘 영상 분석 한도 도달 ({used // 60}분 사용) — 나머지는 다음 실행에서")
            break
        labels = string.ascii_uppercase
        labeled = [(labels[k], anonymize_title(v["title"]), v["id"]) for k, v in enumerate(reps)]
        label_to_ch = {labels[k]: v["channel"] for k, v in enumerate(reps)}
        try:
            res = ai.analyze(issue["title"], labeled)
        except Exception as e:
            print(f"  ! 분석 실패 [{issue['title']}]: {e}")
            continue
        used += total
        usage[day] = used

        def to_ch(lst):
            return [label_to_ch[x.strip().upper()] for x in (lst or []) if x.strip().upper() in label_to_ch]

        issue["analysis"] = {
            "summary": res.get("summary", ""),
            "common_facts": res.get("common_facts", []),
            "partial_facts": [{"fact": p.get("fact", ""), "channels": to_ch(p.get("videos"))}
                              for p in res.get("partial_facts", [])],
            "framing_differences": [
                {"point": f.get("point", ""),
                 "positions": [{"channels": to_ch(p.get("videos")), "description": p.get("description", "")}
                               for p in f.get("positions", [])]}
                for f in res.get("framing_differences", [])],
            "per_channel": {label_to_ch[p["video"].strip().upper()]: p.get("one_line", "")
                            for p in res.get("per_video", []) if p.get("video", "").strip().upper() in label_to_ch},
            "caution": res.get("caution", ""),
            "analyzed_channels": [v["channel"] for v in reps],
            "analyzed_at": now_iso(),
            "model": getattr(ai, "model", "mock"),
        }
        issue["analyzed_video_ids"] = [v["id"] for v in reps]
        done += 1
        print(f"  분석 완료: {issue['title']} ({len(reps)}개 방송사, {total // 60}분)")
        time.sleep(config.SLEEP_BETWEEN_AI_CALLS)
    # 오래된 사용량 기록 정리
    for k in sorted(usage)[:-7]:
        del usage[k]


# ───────────────────────── ⑤ 사이트 데이터 ─────────────────────────
def export(videos, issues, yt_calls, mock=False):
    keep_cut = datetime.now(timezone.utc) - timedelta(days=config.ISSUE_KEEP_DAYS)
    out = []
    for i in issues.values():
        if parse_iso(i["updated_at"]) < keep_cut:
            continue
        coverage = {}
        for vid in i["video_ids"]:
            v = videos.get(vid)
            if not v:
                continue
            coverage.setdefault(v["channel"], []).append(
                {"id": v["id"], "title": v["title"], "published_at": v["published_at"],
                 "duration_sec": v["duration_sec"]})
        for lst in coverage.values():
            lst.sort(key=lambda x: x["published_at"], reverse=True)
        if not coverage:
            continue
        out.append({"id": i["id"], "title": i["title"], "keywords": i.get("keywords", []),
                    "created_at": i["created_at"], "updated_at": i["updated_at"],
                    "coverage": coverage, "analysis": i.get("analysis")})
    out.sort(key=lambda x: x["updated_at"], reverse=True)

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
            "issue_active_days": config.ISSUE_ACTIVE_DAYS,
            "issue_keep_days": config.ISSUE_KEEP_DAYS,
        },
        "prompts": {
            "group": (config.PROMPT_DIR / "group.txt").read_text(encoding="utf-8"),
            "analyze": (config.PROMPT_DIR / "analyze.txt").read_text(encoding="utf-8"),
        },
        "stats": {
            "issues": len(out),
            "videos_tracked": len(videos),
            "youtube_api_calls_this_run": yt_calls,
        },
    }
    store.save(config.SITE_DATA_DIR / "issues.json", out, pretty=False)
    store.save(config.SITE_DATA_DIR / "meta.json", meta)
    print(f"  사이트 데이터 저장: 쟁점 {len(out)}개")


def prune(videos, issues):
    cut = datetime.now(timezone.utc) - timedelta(days=config.ISSUE_KEEP_DAYS + 3)
    for iid in [k for k, i in issues.items() if parse_iso(i["updated_at"]) < cut]:
        del issues[iid]
    live = {vid for i in issues.values() for vid in i["video_ids"]}
    for vid in [k for k, v in videos.items() if parse_iso(v["published_at"]) < cut and k not in live]:
        del videos[vid]


# ───────────────────────── main ─────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mock", action="store_true", help="네트워크 없이 예시 데이터로 실행")
    ap.add_argument("--no-analyze", action="store_true", help="④ 비교 분석 건너뛰기")
    args = ap.parse_args()

    if args.mock:
        from .mock import MockYouTube, MockAI
        yt, ai = MockYouTube(), MockAI()
        config.SLEEP_BETWEEN_AI_CALLS = 0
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

    print("① 수집")
    added = collect(yt, videos, channels)
    print(f"  새 영상 합계 {len(added)}개")
    print("② 중복 제거·필터")
    mark_duplicates(videos, added)
    print("③ 쟁점 묶기")
    group(ai, videos, issues)
    if not args.no_analyze:
        print("④ 비교 분석")
        analyze(ai, videos, issues, usage)
    print("⑤ 저장")
    prune(videos, issues)
    store.save(f["channels"], channels)
    store.save(f["videos"], videos, pretty=False)
    store.save(f["issues"], issues, pretty=False)
    store.save(f["usage"], usage)
    export(videos, issues, yt.calls, mock=args.mock)


if __name__ == "__main__":
    main()

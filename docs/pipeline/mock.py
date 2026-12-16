"""
네트워크 없이 화면을 확인하기 위한 가짜 YouTube·AI.
여기서 만드는 제목·요약은 모두 '예시 데이터'이며 실제 보도 내용이 아닙니다.
"""
import random
from datetime import datetime, timedelta, timezone

from . import config

# 쟁점 태그 → {며칠 전: 그날 '보도한' 가상 방송사} (여러 날 이어지는 쟁점·누락 표시 확인용)
MOCK_ISSUES = {
    "가": {2: ["kbs", "mbc", "ytn"],
           1: ["kbs", "mbc", "sbs", "jtbc", "yonhap", "tvchosun"],
           0: ["kbs", "mbc", "sbs", "jtbc", "yonhap", "mbn", "tvchosun", "channela", "ytn"]},
    "나": {0: ["kbs", "mbc", "jtbc", "ytn", "tvchosun"]},
    "다": {1: ["sbs", "mbn", "channela", "yonhap"]},
    "라": {0: ["mbc"]},
}
# 탭·더 보기 확인용 추가 가상 쟁점 (오늘, 2~4곳 보도)
_keys = ["kbs", "mbc", "sbs", "jtbc", "yonhap", "mbn", "tvchosun", "channela", "ytn"]
for _n in range(1, 23):
    MOCK_ISSUES[f"E{_n:02d}"] = {0: [_keys[(_n + k * 2) % 9] for k in range(2 + _n % 3)]}
MOCK_CATS = ["정치", "경제", "사회", "국제·안보"]


class MockYouTube:
    def __init__(self):
        self.calls = 0
        rnd = random.Random(42)
        now = datetime.now(timezone.utc)
        self.uploads = {c["key"]: [] for c in config.CHANNELS}
        self.details = {}
        n = 0
        from zoneinfo import ZoneInfo
        kst_midnight = datetime.now(ZoneInfo("Asia/Seoul")).replace(hour=0, minute=30, second=0, microsecond=0)
        steps = {2: "첫 보도", 1: "후속 전개", 0: "최신 상황"}
        for c in config.CHANNELS:
            items = []
            for tag, by_day in MOCK_ISSUES.items():
                for ago, chans in by_day.items():
                    if c["key"] in chans:
                        items.append((f"[예시 데이터] 가상 쟁점 {tag} — {steps[ago]} 리포트 / {c['name']}", rnd.randint(90, 260), ago))
            items.append((f"[예시 데이터] 오늘 날씨 / {c['name']}", 70, 0))          # 쟁점 아님 → 제외
            items.append((f"[예시 데이터] 예고 영상 / {c['name']}", 15, 0))          # 너무 짧음 → 제외
            if c["key"] == "kbs":                                                      # 같은 제목 재업로드 → 중복
                items.append((f"[예시 데이터] 가상 쟁점 가 — 최신 상황 리포트 / {c['name']}", 200, 0))
            for title, dur, ago in items:
                n += 1
                vid = f"mock{n:05d}"
                base = kst_midnight - timedelta(days=ago)
                mins = rnd.randint(60, 600) + n
                t = min(base + timedelta(minutes=mins), now.astimezone(ZoneInfo("Asia/Seoul")) - timedelta(minutes=5))
                pub = t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                self.uploads[c["key"]].append((vid, pub))
                self.details[vid] = {"title": title, "description": "예시 데이터입니다. 실제 영상이 아닙니다.",
                                     "published_at": pub, "duration_sec": dur, "live": False,
                                     "embeddable": True, "public": True}

    def resolve_channel(self, handle):
        self.calls += 1
        key = next(c["key"] for c in config.CHANNELS if c["handle"] == handle)
        return {"channel_id": f"UC_mock_{key}", "title": key, "subscribers": "0", "uploads": key}

    def recent_upload_ids(self, uploads):
        self.calls += 1
        return self.uploads[uploads]

    def video_details(self, ids):
        self.calls += 1
        return {i: dict(self.details[i]) for i in ids if i in self.details}


class MockAI:
    model = "mock"

    def group(self, videos, issues):
        existing = {i["keywords"][0]: i["id"] for i in issues if i.get("keywords")}
        assigns, new, temp = [], [], {}
        for v in videos:
            tag = next((t for t in MOCK_ISSUES if f"가상 쟁점 {t} —" in v["title"]), None)
            if tag is None:
                assigns.append({"video_id": v["id"], "issue_id": None})
                continue
            if tag in existing:
                iid = existing[tag]
            else:
                if tag not in temp:
                    temp[tag] = f"new{len(temp) + 1}"
                    cat = MOCK_CATS[sum(map(ord, tag)) % 4]
                    new.append({"temp_id": temp[tag], "title": f"가상 쟁점 {tag} (예시)", "category": cat,
                                "keywords": [f"인물{tag}", f"기관{tag}", "예시 법안", "국회 본회의"]})
                iid = temp[tag]
            assigns.append({"video_id": v["id"], "issue_id": iid})
        return {"assignments": assigns, "new_issues": new}

    def analyze(self, issue_title, labeled, day=""):
        L = [x[0] for x in labeled]
        half = max(1, len(L) // 2)
        return {
            "headline": f"(예시) {day}의 진행 상황 한 줄",
            "background": "(예시) 영상에서 설명된 배경입니다. 이 일이 왜 쟁점이 되었는지, 이전에 어떤 일이 있었는지가 들어갑니다.",
            "keywords": ["예시 인물", "예시 기관", "예시 절차"],
            "summary": f"'{issue_title}'의 {day} 보도에 대한 예시 요약입니다. 실제 AI가 영상을 보고 작성하면 이 자리에 쟁점 설명이 들어갑니다.",
            "common_facts": ["(예시) 모든 영상이 공통으로 전한 사실 1", "(예시) 모든 영상이 공통으로 전한 사실 2"],
            "partial_facts": [
                {"fact": "(예시) 일부 영상만 언급한 사실 — 예: 특정 수치나 반대 측 발언", "videos": L[:half]},
                {"fact": "(예시) 다른 일부 영상만 언급한 사실", "videos": L[half:]},
            ],
            "framing_differences": [
                {"point": "(예시) 이 결정의 원인을 무엇으로 보는가",
                 "positions": [{"videos": L[:half], "description": "(예시) 첫 번째 해석의 논리"},
                               {"videos": L[half:], "description": "(예시) 두 번째 해석의 논리"}]},
            ],
            "per_video": [{"video": l, "one_line": f"(예시) 영상 {l}의 핵심 한 줄"} for l in L],
            "caution": "(예시) 영상 길이가 서로 달라 다룬 내용의 양에 차이가 있습니다.",
        }

    def progress(self, issue_title, items):
        days = ", ".join(x["date"] for x in items)
        return {"overview": f"(예시) {days}에 걸친 경과 요약입니다. 실제로는 날짜별 공통 사실만으로 시간 순서대로 정리합니다."}

    def categorize(self, items):
        return {"items": [{"id": x["id"], "category": MOCK_CATS[sum(map(ord, x["id"])) % 4],
                           "keywords": ["예시 인물", "예시 기관", "예시 제도"]} for x in items]}

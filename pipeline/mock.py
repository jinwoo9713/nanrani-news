"""
네트워크 없이 화면을 확인하기 위한 가짜 YouTube·AI.
여기서 만드는 제목·요약은 모두 '예시 데이터'이며 실제 보도 내용이 아닙니다.
"""
import random
from datetime import datetime, timedelta, timezone

from . import config

# 쟁점 태그 → 이 쟁점을 '보도한' 가상 방송사 목록 (누락 표시 확인용으로 일부러 들쭉날쭉하게)
MOCK_ISSUES = {
    "가": ["kbs", "mbc", "sbs", "jtbc", "yonhap", "mbn", "tvchosun", "channela", "ytn"],
    "나": ["kbs", "mbc", "jtbc", "ytn", "tvchosun"],
    "다": ["sbs", "mbn", "channela", "yonhap"],
    "라": ["mbc"],
}


class MockYouTube:
    def __init__(self):
        self.calls = 0
        rnd = random.Random(42)
        now = datetime.now(timezone.utc)
        self.uploads = {c["key"]: [] for c in config.CHANNELS}
        self.details = {}
        n = 0
        for c in config.CHANNELS:
            items = []
            for tag, chans in MOCK_ISSUES.items():
                if c["key"] in chans:
                    items.append((f"[예시 데이터] 가상 쟁점 {tag}에 대한 리포트 / {c['name']} 2026.12.09.", rnd.randint(90, 260)))
            items.append((f"[예시 데이터] 오늘 날씨 / {c['name']}", 70))          # 쟁점 아님 → 제외
            items.append((f"[예시 데이터] 예고 영상 / {c['name']}", 15))          # 너무 짧음 → 제외
            if c["key"] == "kbs":                                                   # 같은 제목 재업로드 → 중복
                items.append((f"[예시 데이터] 가상 쟁점 가에 대한 리포트 / {c['name']} 2026.12.09.", 200))
            for title, dur in items:
                n += 1
                vid = f"mock{n:05d}"
                pub = (now - timedelta(minutes=rnd.randint(10, 600) + n)).strftime("%Y-%m-%dT%H:%M:%SZ")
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
            tag = next((t for t in MOCK_ISSUES if f"가상 쟁점 {t}" in v["title"]), None)
            if tag is None:
                assigns.append({"video_id": v["id"], "issue_id": None})
                continue
            if tag in existing:
                iid = existing[tag]
            else:
                if tag not in temp:
                    temp[tag] = f"new{len(temp) + 1}"
                    new.append({"temp_id": temp[tag], "title": f"가상 쟁점 {tag} (예시)", "keywords": [tag, "예시"]})
                iid = temp[tag]
            assigns.append({"video_id": v["id"], "issue_id": iid})
        return {"assignments": assigns, "new_issues": new}

    def analyze(self, issue_title, labeled):
        L = [x[0] for x in labeled]
        half = max(1, len(L) // 2)
        return {
            "summary": f"'{issue_title}'에 대한 예시 요약입니다. 실제 AI가 영상을 보고 작성하면 이 자리에 쟁점 설명이 들어갑니다.",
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

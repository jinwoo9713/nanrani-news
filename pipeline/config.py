"""
설정 파일 — 여기만 고치면 동작이 바뀝니다.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# ─────────────────────────────────────────────
# 수집 대상 방송사
#   key   : 내부 식별자 (영문 소문자, 바꾸지 마세요)
#   name  : 사이트에 표시될 이름
#   handle: 유튜브 채널 주소의 @핸들
#
# ⚠ 핸들은 처음 한 번 반드시 확인하세요:
#     python -m pipeline.check_channels
#   출력된 채널 이름·구독자 수가 공식 채널이 맞는지 보고,
#   틀리면 handle 을 고치면 됩니다.
#   방송사를 빼고 싶으면 해당 줄을 지우거나 앞에 # 를 붙이세요.
# ─────────────────────────────────────────────
CHANNELS = [
    {"key": "kbs",    "name": "KBS",      "handle": "@KBSnews"},
    {"key": "mbc",    "name": "MBC",      "handle": "@MBCNEWS11"},
    {"key": "sbs",    "name": "SBS",      "handle": "@sbsnews8"},
    {"key": "jtbc",   "name": "JTBC",     "handle": "@jtbc_news"},
    {"key": "yonhap", "name": "연합뉴스TV", "handle": "@yonhapnewstv"},
    {"key": "mbn",    "name": "MBN",      "handle": "@MBN_NEWS"},
    {"key": "tvchosun", "name": "TV조선",  "handle": "@tvchosunnews"},
    {"key": "channela", "name": "채널A",   "handle": "@channelA-news"},
    {"key": "ytn",    "name": "YTN",      "handle": "@ytnnews24"},
]

# AI 블라인드 분석 때 제목에서 지울 방송사·프로그램 이름
# (예: "… / KBS 2026.12.09." 같은 꼬리표)
BRAND_WORDS = [
    "KBS", "MBC", "SBS", "JTBC", "연합뉴스TV", "연합뉴스", "MBN", "TV조선", "TV CHOSUN",
    "채널A", "채널에이", "YTN", "뉴스9", "뉴스데스크", "8뉴스", "뉴스룸", "뉴스A",
    "뉴스7", "뉴스광장", "뉴스투데이", "모닝와이드", "아침&매일경제",
]

# ─────────────────────────────────────────────
# 수집 규칙
# ─────────────────────────────────────────────
LOOKBACK_HOURS = 36          # 이보다 오래된 영상은 새로 수집하지 않음
MIN_VIDEO_SEC = 40           # 너무 짧은 영상(쇼츠·예고) 제외
MAX_VIDEO_SEC = 20 * 60      # 20분 넘는 영상(전체 방송·라이브 다시보기) 제외
ISSUE_ACTIVE_DAYS = 5        # 최근 N일 안에 갱신된 쟁점에만 새 영상을 붙임
ISSUE_KEEP_DAYS = 30         # 사이트에 보여줄 쟁점 보관 기간

# ─────────────────────────────────────────────
# AI(Gemini) 사용 한도 — 무료 등급 보호용
#   무료 등급은 하루 YouTube 영상 8시간까지 처리 가능.
#   여유를 두고 7시간으로 제한합니다.
# ─────────────────────────────────────────────
GEMINI_MODEL = os.environ.get("GEMINI_MODEL") or "gemini-3-flash-preview"  # 모델 이름은 README 참고
DAILY_VIDEO_SEC_BUDGET = 7 * 3600
MAX_REQUEST_VIDEO_SEC = 25 * 60   # 한 번의 비교 분석에 넣을 영상 총길이 상한
MAX_ISSUES_PER_RUN = 12           # 한 번 실행할 때 분석할 쟁점 수 상한
GROUP_BATCH_SIZE = 120            # 쟁점 묶기 1회 호출에 넣을 영상 수
SLEEP_BETWEEN_AI_CALLS = 8        # 초. 무료 등급의 분당 요청 제한 대비

# ─────────────────────────────────────────────
# 경로
# ─────────────────────────────────────────────
STATE_DIR = Path(os.environ.get("STATE_DIR", ROOT / "state"))
SITE_DATA_DIR = ROOT / "docs" / "data"
PROMPT_DIR = Path(__file__).resolve().parent / "prompts"

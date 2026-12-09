"""
config.py 에 적힌 핸들이 진짜 공식 채널인지 확인합니다.

    python -m pipeline.check_channels
"""
import os
import sys

from . import config
from .youtube import YouTube


def main():
    key = os.environ.get("YOUTUBE_API_KEY")
    if not key:
        sys.exit("YOUTUBE_API_KEY 환경변수가 필요합니다.")
    yt = YouTube(key)
    print(f"{'설정 이름':<10} {'핸들':<20} → 실제 채널 이름 (구독자)")
    print("-" * 70)
    for c in config.CHANNELS:
        info = yt.resolve_channel(c["handle"])
        if info:
            subs = int(info["subscribers"] or 0)
            print(f"{c['name']:<10} {c['handle']:<20} → {info['title']} ({subs:,}명)")
        else:
            print(f"{c['name']:<10} {c['handle']:<20} → ❌ 찾을 수 없음. 핸들을 고쳐주세요")
    print("\n구독자가 수십만~수백만 명인 공식 뉴스 채널이 맞는지 눈으로 확인하세요.")


if __name__ == "__main__":
    main()

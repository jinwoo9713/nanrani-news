"""YouTube Data API v3 — 필요한 최소 기능만 (모든 호출이 1단위짜리)."""
import re
import requests

API = "https://www.googleapis.com/youtube/v3"


def parse_duration(iso: str) -> int:
    """'PT3M12S' → 192 (초)"""
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


class YouTube:
    def __init__(self, api_key: str):
        self.key = api_key
        self.calls = 0

    def _get(self, endpoint, **params):
        params["key"] = self.key
        r = requests.get(f"{API}/{endpoint}", params=params, timeout=30)
        self.calls += 1
        if r.status_code != 200:
            raise RuntimeError(f"YouTube API {endpoint} 오류 {r.status_code}: {r.text[:300]}")
        return r.json()

    def resolve_channel(self, handle: str):
        data = self._get("channels", part="snippet,contentDetails,statistics", forHandle=handle)
        items = data.get("items") or []
        if not items:
            return None
        it = items[0]
        return {
            "channel_id": it["id"],
            "title": it["snippet"]["title"],
            "subscribers": it.get("statistics", {}).get("subscriberCount"),
            "uploads": it["contentDetails"]["relatedPlaylists"]["uploads"],
        }

    def recent_upload_ids(self, uploads_playlist: str):
        """업로드 목록 최신 50개의 (video_id, 게시시각)"""
        data = self._get("playlistItems", part="contentDetails", playlistId=uploads_playlist, maxResults=20)
        out = []
        for it in data.get("items", []):
            cd = it.get("contentDetails", {})
            if cd.get("videoId") and cd.get("videoPublishedAt"):
                out.append((cd["videoId"], cd["videoPublishedAt"]))
        return out

    def video_details(self, ids):
        out = {}
        for i in range(0, len(ids), 50):
            chunk = ids[i:i + 50]
            data = self._get("videos", part="snippet,contentDetails,status", id=",".join(chunk), maxResults=50)
            for it in data.get("items", []):
                sn, cd, st = it["snippet"], it["contentDetails"], it.get("status", {})
                out[it["id"]] = {
                    "title": sn.get("title", ""),
                    "description": (sn.get("description") or "")[:400],
                    "published_at": sn.get("publishedAt"),
                    "duration_sec": parse_duration(cd.get("duration", "")),
                    "live": sn.get("liveBroadcastContent", "none") != "none",
                    "embeddable": st.get("embeddable", True),
                    "public": st.get("privacyStatus") == "public",
                }
        return out

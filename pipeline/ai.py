"""Gemini 호출부. 쟁점 묶기(텍스트)와 영상 비교 분석(YouTube URL) 두 가지."""
import json
import time

from . import config


def _read(name: str) -> str:
    return (config.PROMPT_DIR / f"{name}.txt").read_text(encoding="utf-8").strip()


def _prompt(name: str) -> str:
    """지시문 읽기. {category_rules}, {keyword_rules} 는 공통 규칙 파일 내용으로 바꿔 넣음"""
    text = _read(name)
    for inc in ("category_rules", "keyword_rules"):
        text = text.replace("{" + inc + "}", _read(inc))
    return text


def _parse_json(text: str):
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text[text.find("{"):]
    start, end = text.find("{"), text.rfind("}")
    return json.loads(text[start:end + 1])


class Gemini:
    def __init__(self, api_key: str, model: str = config.GEMINI_MODEL):
        from google import genai  # 실제 실행 때만 필요
        from google.genai import types
        self.types = types
        # 응답이 4분 넘게 없으면 끊고 다음으로 (기본값은 '무한 대기'라 실행 전체가 멈출 수 있음)
        self.client = genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=240_000))
        self.exhausted = False  # 한도 초과가 계속되면 이번 실행에서는 AI 호출을 멈춤
        self.model = model

    def _call(self, contents, media_low=False):
        t = self.types
        cfg = t.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.2,
            media_resolution=t.MediaResolution.MEDIA_RESOLUTION_LOW if media_low else None,
        )
        if self.exhausted:
            raise RuntimeError("이번 실행에서는 Gemini 한도 초과로 호출을 멈춤")
        delay = 30
        for attempt in range(3):
            try:
                t0 = time.time()
                resp = self.client.models.generate_content(model=self.model, contents=contents, config=cfg)
                print(f"    · Gemini 응답 {time.time() - t0:.0f}초")
                return _parse_json(resp.text)
            except json.JSONDecodeError:
                if attempt == 2:
                    raise
            except Exception as e:  # 429(한도 초과)·5xx 는 잠깐 기다렸다 재시도
                code = getattr(e, "code", None)
                if code not in (429, 500, 502, 503, 504) or attempt == 2:
                    if code == 429:
                        self.exhausted = True
                        print("  ! Gemini 한도 초과가 계속됨 — 남은 분석은 다음 실행으로 미룸")
                    raise
                print(f"  · Gemini {code}, {delay}초 후 재시도")
                time.sleep(delay)
                delay *= 2
        raise RuntimeError("Gemini 응답을 받지 못했습니다")

    def group(self, videos, issues):
        payload = {
            "existing_issues": [{"id": i["id"], "title": i["title"], "keywords": i.get("keywords", []),
                                 "latest": i.get("_latest", "")} for i in issues],
            "new_videos": [{"video_id": v["id"], "title": v["title"], "description": v["description"][:200]} for v in videos],
        }
        text = _prompt("group") + "\n\n[입력]\n" + json.dumps(payload, ensure_ascii=False)
        return self._call(text)

    def analyze(self, issue_title, labeled_videos, day=""):
        """labeled_videos: [(label, title, video_id)] — 방송사 이름은 넘기지 않음"""
        t = self.types
        text = _prompt("analyze").replace("{issue_title}", issue_title).replace("{day}", day)
        parts = [t.Part(text=text)]
        for label, title, vid in labeled_videos:
            parts.append(t.Part(text=f"\n[영상 {label}] 제목: {title}"))
            # 비용·한도 절약: 음성은 전부, 화면은 2초에 한 장, 영상은 앞 3분까지만
            # (화면 자막·그래픽은 보통 2초 이상 떠 있어 대부분 잡힘. config.py 의 VIDEO_FPS 로 조절 가능: 1=매초, 0.5=2초마다)
            parts.append(t.Part(
                file_data=t.FileData(file_uri=f"https://www.youtube.com/watch?v={vid}"),
                video_metadata=t.VideoMetadata(fps=getattr(config, "VIDEO_FPS", 0.5),
                                               end_offset=f"{getattr(config, 'VIDEO_MAX_SEC', 180)}s"),
            ))
        return self._call(t.Content(role="user", parts=parts), media_low=True)

    def progress(self, issue_title, day_items):
        """day_items: [{"date", "headline", "common_facts"}] — 텍스트만, 영상 없음"""
        text = (_prompt("progress").replace("{issue_title}", issue_title)
                + "\n\n[날짜별 공통 사실]\n" + json.dumps(day_items, ensure_ascii=False))
        return self._call(text)

    def categorize(self, issues):
        """issues: [{"id","title","keywords","video_titles"}] — 기존 쟁점 분야·키워드 일괄 정리 (텍스트만)"""
        text = _prompt("categorize") + "\n\n[입력]\n" + json.dumps(issues, ensure_ascii=False)
        return self._call(text)

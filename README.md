# 나란히 뉴스

같은 쟁점을 여러 방송사가 어떻게 보도했는지 나란히 보여주는 보기 전용 사이트입니다.
뉴스를 직접 만들지 않고, 방송사 공식 유튜브 채널의 영상을 자동으로 모아 쟁점별로 묶고, AI가 방송사 이름을 모르는 상태에서 보도를 비교합니다.

- **비용**: 0원 (GitHub 무료 호스팅 + YouTube API 무료 할당량 + Gemini 무료 등급 + Supabase 무료 등급)
- **내 컴퓨터에 설치할 것**: 없음. 모든 작업은 웹 브라우저에서 합니다.

---

## 🔄 이번 업데이트 적용하기 (v2, 이미 사이트를 운영 중인 경우)

**새로 생긴 것**: 소개 페이지 + 의견(댓글)란 · 검색 · 쟁점별 공유 미리보기 · 며칠씩 이어지는 쟁점의 날짜별 타임라인과 경과 요약 · 같은 쟁점은 12시간에 한 번 분석

1. 저장소 첫 화면 → **Add file → Upload files**
2. 받은 `업데이트` 압축 파일을 풀고, **안에 있는 것을 전부** 끌어다 놓기 → Commit
   - 같은 이름의 파일은 새 파일로 바뀝니다. 진우 씨가 고친 적 있는 `pipeline/config.py`(채널 주소)와 `docs/config.js`(사이트 이름)는 **이 압축에 들어 있지 않으니** 그대로 유지됩니다.
   - `.github`, `.nojekyll`처럼 점으로 시작하는 항목이 숨겨져 안 보이면, 탐색기에서 숨김 파일 보기를 켜고 함께 올리세요.
3. **Actions → 뉴스 수집·분석 → Run workflow** 로 한 번 실행
   - 첫 실행 때 기존 쟁점과 분석이 새 형식으로 자동으로 옮겨집니다. 끝나기 전까지는 첫 화면이 비어 보일 수 있어요.
4. 아래 **‘의견(댓글) 켜기’** 를 따라 Supabase를 연결하면 소개 페이지에 의견란이 생깁니다.

> 선택: `pipeline/config.py`를 열어 아래 줄을 ‘수집 규칙’ 부분에 추가하면 설정을 바꿀 수 있습니다. 추가하지 않으면 괄호 안 기본값으로 동작합니다.
> ```python
> RECENT_DAYS = 14              # 첫 화면에 보여줄 기간 (기본 14)
> ARCHIVE_DAYS = 180            # 검색으로 찾을 수 있는 보관 기간 (기본 180)
> ANALYZE_INTERVAL_HOURS = 12   # 같은 쟁점을 다시 분석하는 간격 (기본 12)
> ```
> 그리고 기존 `ISSUE_ACTIVE_DAYS = 5` 를 `7` 로 바꾸면 일주일 넘게 이어지는 쟁점도 하나로 묶이기 쉬워집니다.

---

## 어떻게 돌아가나

```
[GitHub Actions가 6시간마다 자동 실행]
 ① 9개 채널의 새 영상 수집 ─ YouTube Data API
 ② 짧은 영상·긴 영상·라이브·재업로드 제외
 ③ 쟁점 묶기 ─ Gemini (제목·설명만 보고. 같은 사안의 후속 전개는 같은 쟁점으로)
 ④ 날짜별 블라인드 비교 ─ Gemini (영상 A·B·C…로 이름을 가리고 영상을 직접 봄)
      · 같은 쟁점은 12시간에 한 번만 분석
      · 분석 단위는 날짜(한국 시간). 지난 날짜의 분석은 지우지 않고 쌓음
 ⑤ 경과 요약 ─ Gemini (이틀 이상 이어진 쟁점. 날짜별 '공통 사실'만 사용, 영상 없이 텍스트만)
 ⑥ 사이트 파일 생성 → GitHub Pages가 자동 갱신
```

| 폴더/파일 | 역할 |
|---|---|
| `pipeline/config.py` | 방송사 목록, 수집 규칙, AI 사용 한도 |
| `pipeline/prompts/` | AI 지시문 3개(묶기·비교·경과). 바꾸면 ‘운영 원칙’ 페이지에 자동 반영 |
| `pipeline/templates/page.html` | 모든 페이지의 틀 (공유 미리보기 태그 포함) |
| `docs/config.js` | 사이트 이름·소개 문구 |
| `docs/comments-config.json` | 의견란(Supabase) 연결 정보 |
| `docs/og.png` | 카카오톡 등에서 링크를 공유할 때 보이는 대표 이미지 |
| `docs/i/`, `docs/data/` | 자동 생성 (손대지 않아도 됨) |
| `state/` | 수집 기록 (자동 생성) |
| `supabase/setup.sql` | 의견 테이블을 만드는 SQL (한 번만 실행) |

---

## 의견(댓글) 켜기 — Supabase 연결 (15분 정도)

1. [supabase.com](https://supabase.com) 가입 → **New project**
   - 이름 아무거나, 데이터베이스 비밀번호는 아무 데나 적어 두기, 지역(Region)은 한국과 가까운 곳(서울 등) 선택
2. 프로젝트가 만들어지면 왼쪽 메뉴 **SQL Editor** → 이 저장소의 `supabase/setup.sql` 내용을 전부 복사해 붙여넣기 → **Run**
   - "Success" 가 나오면 끝. 한 번만 하면 됩니다.
3. 연결 정보 두 개 복사
   - **Project URL**: `https://xxxx.supabase.co` 형태 (대시보드의 **Connect** 버튼이나 **Project Settings → Data API** 에 있음)
   - **Publishable key**: `sb_publishable_...` 형태 (**Project Settings → API Keys**)
     - 예전 프로젝트라 `anon` 키만 보이면 그걸 써도 됩니다.
   - ⚠ **`secret`(또는 `service_role`) 키는 절대 넣지 마세요.** 사이트에 공개되는 키는 publishable 키뿐이어야 합니다. publishable 키는 공개되어도 위 SQL의 보안 규칙 때문에 ‘읽기’와 ‘새 글 쓰기’만 할 수 있습니다.
4. GitHub 저장소에서 `docs/comments-config.json` 을 열고 연필 아이콘 → 두 값 넣고 Commit
   ```json
   {
     "SUPABASE_URL": "https://xxxx.supabase.co",
     "SUPABASE_KEY": "sb_publishable_..."
   }
   ```
5. 몇 분 뒤 사이트의 **소개** 페이지 맨 아래에 의견란이 생깁니다.

**댓글 지우기**: Supabase → **Table Editor → comments** → 지울 줄 왼쪽 체크 → **Delete**

**의견란 동작 방식**: 로그인 없음 · 최신순 · 추천/비추천 없음 · 닉네임(선택)·종류(좋은 점/아쉬운 점/고칠 점/기타)·내용(500자) · 같은 브라우저에서 1분에 1개 · 사이트 전체 1분에 10개 넘으면 잠시 거부 · 자동 등록 봇 차단 장치

> Supabase 무료 프로젝트는 한동안 쓰이지 않으면 일시정지될 수 있습니다. 6시간마다 도는 자동 실행이 의견란을 한 번씩 조회해서 이를 막도록 해 두었습니다. 그래도 정지 안내 메일이 오면 Supabase 대시보드에서 다시 켜면 됩니다.

---

## 공유 미리보기 (카카오톡 등)

쟁점마다 `…/i/쟁점번호.html` 페이지가 자동으로 만들어집니다. 이 주소를 공유하면 쟁점 제목과 요약이 미리보기로 보입니다. 쟁점 페이지의 **🔗 링크 복사** 버튼을 쓰면 됩니다.

- 사이트 주소는 자동으로 `https://(아이디).github.io/(저장소이름)/` 로 계산합니다. 도메인을 따로 연결했다면 **Settings → Secrets and variables → Actions → Variables** 에 `SITE_URL` 변수(예: `https://mydomain.kr/`)를 추가하세요.
- 카카오톡은 미리보기를 한동안 저장해 둡니다. 내용이 바뀌어도 미리보기가 그대로라면 [카카오 공유 디버거](https://developers.kakao.com/tool/debugger/sharing)에서 주소를 넣고 캐시를 초기화할 수 있습니다.
- 사이트 이름을 바꿨다면 `docs/og.png`(대표 이미지)에도 예전 이름이 적혀 있으니 새 이미지로 바꿔 주세요(1200×630 크기 권장).

---

## 처음 설치하는 경우 (30분 정도)

### 1. GitHub 저장소 만들기
1. [github.com](https://github.com) 가입 → 오른쪽 위 `+` → **New repository**
2. 이름 입력(예: `nanrani-news`), **Public** 선택 → Create
3. **uploading an existing file** → 이 폴더 안의 파일·폴더를 **전부** 끌어다 놓기 → Commit

### 2. API 키 두 개 발급
- **YouTube Data API 키**: [console.cloud.google.com](https://console.cloud.google.com) → 프로젝트 만들기 → ‘API 및 서비스 → 라이브러리’에서 **YouTube Data API v3** 사용 → ‘사용자 인증 정보 → API 키’ 만들기
- **Gemini API 키**: [aistudio.google.com](https://aistudio.google.com) → **Get API key**

### 3. 키를 저장소에 넣기
**Settings → Secrets and variables → Actions → New repository secret**: `YOUTUBE_API_KEY`, `GEMINI_API_KEY`
> ⚠ 키를 파일 안에 직접 적지 마세요. 공개 저장소라 누구나 볼 수 있습니다.

### 4. 방송사 채널 확인
**Actions → 채널 핸들 확인 → Run workflow** → 결과에서 공식 채널이 맞는지 확인. 틀리면 `pipeline/config.py`의 `handle`을 고치기.

### 5. 사이트 켜기
**Settings → Pages** → Source: **Deploy from a branch**, Branch: `main`, 폴더: `/docs` → Save

### 6. 첫 수집 실행
**Actions → 뉴스 수집·분석 → Run workflow**. 그 뒤로는 6시간마다 저절로 돌아갑니다.

---

## 자주 바꿀 만한 것
| 하고 싶은 것 | 고칠 곳 |
|---|---|
| 방송사 빼기/추가 | `pipeline/config.py`의 `CHANNELS` (줄 앞에 `#` 붙이면 제외) |
| 수집 주기 | `.github/workflows/update.yml`의 `cron` + `docs/config.js`의 `UPDATE_INTERVAL_TEXT` |
| 재분석 간격 | `pipeline/config.py`의 `ANALYZE_INTERVAL_HOURS` |
| AI 판단 기준 | `pipeline/prompts/*.txt` |
| 소개 페이지 문구 | `docs/app.js`의 `renderAboutPage` 부분 |
| 사이트 이름 | `docs/config.js`의 `SITE_NAME` (+ `docs/og.png`) |
| AI 모델 | Settings → Secrets and variables → Actions → **Variables** 에 `GEMINI_MODEL` |

## 문제가 생기면
- **Actions 실행 실패(빨간색)** → 실행 기록을 열어 마지막 메시지 확인
  - `model ... not found` → [모델 목록](https://ai.google.dev/gemini-api/docs/models)에서 현재 Flash 모델 이름을 찾아 `GEMINI_MODEL` 변수로 넣기
  - `429` → 무료 한도 초과. 다음 실행 때 이어서 처리됨
  - `403 ... push` → Settings → Actions → General → Workflow permissions → **Read and write**
- **의견란에 ‘불러오지 못했습니다’** → `docs/comments-config.json` 값 확인, `supabase/setup.sql`을 실행했는지 확인, Supabase 프로젝트가 일시정지되지 않았는지 확인
- **자동 실행이 멈춤** → GitHub는 오래 활동이 없는 저장소의 예약 실행을 멈출 수 있음. 메일이 오면 Actions 탭에서 다시 켜기

## 내 컴퓨터에서 미리 보기 (선택)
```bash
pip install -r requirements.txt
python -m pipeline.run --mock          # 네트워크 없이 여러 날치 예시 데이터 생성
python -m http.server 8000 -d docs     # 브라우저에서 http://localhost:8000
```

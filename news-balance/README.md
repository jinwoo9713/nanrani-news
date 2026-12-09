# 나란히 뉴스

같은 쟁점을 여러 방송사가 어떻게 보도했는지 나란히 보여주는 보기 전용 사이트입니다.
뉴스를 직접 만들지 않고, 방송사 공식 유튜브 채널의 영상을 자동으로 모아 쟁점별로 묶고, AI가 방송사 이름을 모르는 상태에서 보도를 비교합니다.

- **비용**: 0원 (GitHub 무료 호스팅 + YouTube API 무료 할당량 + Gemini 무료 등급). 도메인을 따로 붙일 때만 연 1~2만 원 정도가 듭니다.
- **내 컴퓨터에 설치할 것**: 없음. 모든 작업은 웹 브라우저에서 합니다.

---

## 어떻게 돌아가나

```
[GitHub Actions가 6시간마다 자동 실행]
 ① 9개 채널의 새 영상 수집 ─ YouTube Data API
 ② 짧은 영상·긴 영상·라이브·재업로드 제외
 ③ 쟁점 묶기 ─ Gemini (제목·설명만 보고)
 ④ 블라인드 비교 분석 ─ Gemini (영상 A·B·C…로 이름을 가리고 영상을 직접 봄)
 ⑤ docs/data/*.json 저장 → GitHub Pages 사이트가 자동 갱신
```

| 폴더/파일 | 역할 |
|---|---|
| `pipeline/config.py` | **방송사 목록, 수집 규칙, AI 사용 한도** — 대부분의 조정은 여기서 |
| `pipeline/prompts/` | AI 지시문. 바꾸면 사이트의 ‘운영 원칙’ 페이지에 자동 반영 |
| `docs/` | 사이트(HTML/CSS/JS). `docs/config.js`에서 사이트 이름·피드백 설정 |
| `state/` | 수집 기록 (자동 생성, 손대지 않아도 됨) |
| `.github/workflows/` | 자동 실행 설정 |

---

## 설치 (처음 한 번, 30분 정도)

### 1. GitHub 저장소 만들기
1. [github.com](https://github.com) 가입 → 오른쪽 위 `+` → **New repository**
2. 이름 입력(예: `nanrani-news`), **Public** 선택 → Create
   - Public이어야 GitHub Pages와 Actions를 무료로 넉넉히 쓸 수 있습니다. API 키는 아래 3단계처럼 ‘Secrets’에 넣기 때문에 공개되지 않습니다.
3. 만들어진 저장소 화면의 **uploading an existing file** 링크 → 이 폴더 안의 파일·폴더를 **전부** 끌어다 놓기 → Commit
   - `.github` 폴더처럼 점으로 시작하는 폴더가 숨겨져 안 보이면, 탐색기에서 숨김 파일 보기를 켜고 올리세요. 이 폴더가 빠지면 자동 실행이 안 됩니다.

### 2. API 키 두 개 발급
**YouTube Data API 키**
1. [console.cloud.google.com](https://console.cloud.google.com) → 프로젝트 만들기
2. ‘API 및 서비스’ → ‘라이브러리’ → **YouTube Data API v3** 검색 → 사용
3. ‘사용자 인증 정보’ → ‘사용자 인증 정보 만들기’ → **API 키** → 생성된 키 복사
4. (권장) 키 수정 → ‘API 제한사항’에서 YouTube Data API v3만 허용

**Gemini API 키**
1. [aistudio.google.com](https://aistudio.google.com) → **Get API key** → 키 만들기 → 복사

### 3. 키를 저장소에 넣기
저장소 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**
- 이름 `YOUTUBE_API_KEY`, 값: YouTube 키
- 이름 `GEMINI_API_KEY`, 값: Gemini 키

> ⚠ 키를 파일 안에 직접 적지 마세요. 공개 저장소라 누구나 볼 수 있습니다.

### 4. 방송사 채널 확인 (중요)
`pipeline/config.py`의 유튜브 핸들은 **확인되지 않은 추정값**입니다.
1. 저장소 → **Actions** 탭 → 왼쪽 **채널 핸들 확인** → **Run workflow**
2. 1분 뒤 실행 기록을 열어 결과 확인 — 각 줄에 실제 채널 이름과 구독자 수가 나옵니다
3. ❌가 뜨거나 공식 채널이 아니면, 유튜브에서 그 방송사 채널에 들어가 주소창의 `@...` 부분을 복사해 `config.py`에서 고칩니다 (GitHub 웹에서 파일 열고 연필 아이콘으로 수정 가능)

### 5. 사이트 켜기
저장소 → **Settings** → **Pages** → Source: **Deploy from a branch** → Branch: `main`, 폴더: `/docs` → Save
1~2분 뒤 `https://<아이디>.github.io/<저장소이름>/` 에서 사이트가 열립니다. 처음에는 ‘예시 데이터’ 배너가 보이는 게 정상입니다.

### 6. 첫 수집 실행
**Actions** → **뉴스 수집·분석** → **Run workflow**
몇 분 뒤 끝나면 사이트에 실제 쟁점이 나타납니다. 그 뒤로는 6시간마다 저절로 돌아갑니다.

---

## 피드백 설정 (Google 설문지)
1. [Google 설문지](https://forms.google.com)로 새 설문 만들기. 질문 예시:
   - **쟁점** (단답형)
   - **의견 종류** (객관식: 요약이 불공정함 / 쟁점이 잘못 묶임 / 사실 오류 / 기타)
   - **내용** (장문형)
2. 오른쪽 위 ⋮ → **미리 채워진 링크 가져오기** → ‘쟁점’ 칸에 아무 글자나 쓰고 → 링크 가져오기 → 복사
3. 복사한 주소에서
   - `?` 앞부분(`…/viewform`) → `docs/config.js`의 `FEEDBACK_FORM_URL`
   - `entry.숫자` 부분 → `FEEDBACK_ISSUE_ENTRY`
4. 저장하면 각 쟁점 페이지의 ‘의견 보내기’ 버튼이 켜지고, 누르면 쟁점 이름이 자동으로 채워집니다.

---

## 자주 바꿀 만한 것
| 하고 싶은 것 | 고칠 곳 |
|---|---|
| 방송사 빼기/추가 | `pipeline/config.py`의 `CHANNELS` (줄 앞에 `#` 붙이면 제외) |
| 수집 주기 변경 | `.github/workflows/update.yml`의 `cron` + `docs/config.js`의 `UPDATE_INTERVAL_TEXT` |
| AI 판단 기준 변경 | `pipeline/prompts/*.txt` |
| 사이트 이름 | `docs/config.js`의 `SITE_NAME` |
| AI 모델 변경 | Settings → Secrets and variables → Actions → **Variables** 탭에 `GEMINI_MODEL` 추가 |

## 문제가 생기면
- **Actions 실행이 빨간색(실패)** → 실행 기록을 열어 마지막 메시지 확인
  - `model ... not found` → Gemini 모델 이름이 바뀐 것. [모델 목록](https://ai.google.dev/gemini-api/docs/models)에서 현재 Flash 모델 이름을 찾아 `GEMINI_MODEL` 변수로 넣기
  - `429` → 무료 한도 초과. 다음 실행 때 이어서 처리되니 그냥 두면 됨. 자주 나면 `config.py`의 `MAX_ISSUES_PER_RUN`을 줄이기
  - `403 ... push` → Settings → Actions → General → Workflow permissions → **Read and write** 선택
- **자동 실행이 멈춤** → GitHub는 오래 활동이 없는 저장소의 예약 실행을 멈출 수 있습니다. 메일이 오면 Actions 탭에서 다시 켜기
- **Gemini의 YouTube URL 기능**은 아직 미리보기(preview) 단계라 조건이 바뀔 수 있습니다

## 내 컴퓨터에서 미리 보기 (선택)
파이썬이 있다면:
```bash
pip install -r requirements.txt
python -m pipeline.run --mock          # 네트워크 없이 예시 데이터 생성
python -m http.server 8000 -d docs     # 브라우저에서 http://localhost:8000
```

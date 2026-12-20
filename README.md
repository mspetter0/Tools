# 픽툴즈 (PickTools)

검색 유입과 Google AdSense 수익화를 목표로 만든 **무료 도구 허브**입니다.
빌드 도구 없이 정적 HTML/CSS/JS만으로 동작하며, GitHub Pages(`mspetter0/Tools`)에 그대로 올려 사용합니다.

- 라이브: <https://onepicktools.com/> (커스텀 도메인 · `mspetter0.github.io/Tools/`는 301로 리디렉션)
- 저장소: <https://github.com/mspetter0/Tools>

## 도구

| 경로 | 도구 | 핵심 기능 |
| --- | --- | --- |
| `/` | 홈 | 도구 카드 11개, 즉시 검색 + 카테고리 필터(추첨·시간·계산·텍스트·유틸), ⭐ 즐겨찾기·최근 사용 선반, KO/EN 전환 |
| `/pinball/` | 핀볼 추첨 (마블 룰렛) | 구슬 2~12개, 실제 2D 물리(중력·마찰·탄성·회전 장애물), 구슬 위 참가자 이름 라벨, 3가지 맵(10~18초 스릴 코스), 1등/꼴등 당첨, 실시간 순위, 가중치 구슬(`이름*3`), 피니시 직전 슬로우 모션, 1x/2x, 링크 공유 |
| `/ladder/` | 사다리타기 | 참가자 2~12명, 이름·결과 편집, 프리셋, 경로 애니메이션, 링크 공유 |
| `/random/` | 랜덤 뽑기 | 돌림판(감속 회전), 중복 없는 제비뽑기, 팀 나누기 |
| `/timer/` | 타이머 | 1~60분 프리셋·직접 설정, 뽀모도로(25/5), 스톱워치, 탭 제목 표시, 알림음 3종 |
| `/calc/` | 생활 계산기 | 2026년 연봉 실수령액, 주휴수당, 부가세 정산·역산, 평수↔㎡ |
| `/charcount/` | 글자수 세기 | 공백 포함·제외, UTF-8/EUC-KR 바이트, 단어·줄, 읽기·발표 시간, 목표 진행 바 |
| `/roulette/` | 원판 룰렛 돌리기 | 항목별 비율(가중치)·확률 표시, 결과 히스토리(30회), 효과음 토글, 당첨 항목 제외, 프리셋, 링크 공유 |
| `/team/` | 팀 나누기 · 조 짜기 | 팀 수/팀당 인원, 실력 점수 밸런스(`이름 7`), 조장 분산(`*이름`), 팀 이름 스타일, 카톡용 결과 복사·결과 링크 |
| `/dday/` | D-Day · 날짜 계산기 | 디데이·날짜 더하기, 100일·주년 표, 군별 전역일·복무율, 만 나이(2/29생 처리), 두 날짜 사이 일수·영업일(2026~2029 공휴일·대체공휴일 반영) |
| `/qr/` | QR 코드 생성기 | URL·텍스트·와이파이 QR, 오류 복원 L/M/Q/H, 색·여백, PNG/SVG 다운로드 — 외부 API 없이 브라우저에서 생성(와이파이 비밀번호 저장·공유 안 함) |
| `/percent/` | 퍼센트 · 할인율 계산기 | A의 B%, 몇 %, 증감률, 할인·중복 할인·할인율 역산, 100g/100ml당 가성비 비교, 부가세 포함/별도 단가 |
| `/about.html` | 소개 | 사이트 소개·운영 원칙 (AdSense 심사용) |
| `/privacy.html` | 개인정보처리방침 | 쿠키·Google AdSense 제3자 광고 안내 (AdSense 심사용) |

## 폴더 구조

```
.
├─ index.html              홈
├─ about.html              사이트 소개
├─ privacy.html            개인정보처리방침
├─ pinball/index.html      핀볼 추첨(마블 룰렛)
├─ ladder/index.html       사다리타기
├─ random/index.html       랜덤 뽑기·룰렛
├─ timer/index.html        타이머·뽀모도로·스톱워치
├─ calc/index.html         생활 계산기
├─ charcount/index.html    글자수 세기
├─ roulette/index.html     원판 룰렛 돌리기
├─ team/index.html         팀 나누기·조 짜기
├─ dday/index.html         D-Day·날짜 계산기
├─ qr/index.html           QR 코드 생성기
├─ percent/index.html      퍼센트·할인율 계산기
├─ assets/
│  ├─ css/style.css        공통 디자인 시스템·도구별 스타일
│  ├─ js/i18n.js           한/영 문구 사전 (약 1,380개 키)
│  ├─ js/common.js         언어 전환·저장·복사·토스트·탭
│  ├─ js/hub.js            최근 사용·즐겨찾기·홈 필터·결과 복사/링크 공유 바 (모든 페이지 맨 끝에서 로드)
│  ├─ js/roulette.js       가중치 원판·히스토리·Web Audio 효과음
│  ├─ js/team.js           팀 분배(밸런스·조장)·카톡 복사
│  ├─ js/dday.js           날짜 계산·공휴일 표(2026~2029)
│  ├─ js/qr.js             QR 렌더링·PNG/SVG 내보내기
│  ├─ js/percent.js        퍼센트·할인·단가·부가세
│  ├─ js/vendor/qrcode.js  QR 인코더 (Kazuhiko Arase, MIT)
│  ├─ js/pinball.js        핀볼 물리 엔진·실시간 순위
│  ├─ js/ladder.js         사다리 생성(시드)·경로 애니메이션
│  ├─ js/random.js         룰렛 캔버스·제비뽑기·팀 나누기
│  ├─ js/timer.js          카운트다운·뽀모도로·스톱워치·Web Audio
│  ├─ js/calc.js           2026년 요율 계산식
│  ├─ js/charcount.js      글자·바이트·시간 계산
│  └─ favicon.svg
├─ sitemap.xml · robots.txt · ads.txt
├─ screenshots/            모바일/데스크톱 검증 스크린샷
└─ tools/
   ├─ e2e.py               Playwright E2E (모바일 390×844 / 데스크톱 1280×800)
   ├─ check_i18n.py        문구 키 누락·영문 번역 누락 검사 (실패 시 종료 코드 1)
   ├─ sync_layout.py       푸터 도구 링크·'함께 쓰면 좋은 도구' 카드·hub.js를 전 페이지에 동기화
   ├─ prerender_ko.py      i18n.js의 한국어 문구를 HTML에 미리 채움 (JS 없이도 본문이 보이게)
   ├─ vendor/jsQR.js       E2E에서 생성한 QR을 실제로 디코딩해 보는 용도 (Apache-2.0, 사이트에서 로드 안 함)
   └─ e2e-report.json      마지막 검증 결과
```

## 기술 원칙

- **빌드 없음**: HTML/CSS/JS 파일을 그대로 올리면 동작합니다.
- **상대 경로**: 모든 내부 링크·CSS·JS는 `./`, `../`만 사용합니다. 하위 폴더(`/Tools/`)에 배포해도, 저장소 루트에 배포해도 그대로 열립니다.
- **데이터는 브라우저에만**: 입력값은 `localStorage`에만 저장되고 서버로 전송하지 않습니다.

저장 키:

| 키 | 내용 |
| --- | --- |
| `pt.lang` | 선택한 언어(`ko`/`en`) |
| `pt.pinball.v1` | 핀볼 참가자·승리 조건·맵·속도·시드 |
| `pt.ladder.v1` | 참가자 이름·결과·사다리 시드 |
| `pt.random.wheel.v1` | 돌림판 항목 |
| `pt.random.draw.v1` | 제비뽑기 범위·개수·기록 |
| `pt.random.team.v1` | 팀 나누기 이름·팀 수 |
| `pt.timer.sound` | 알림음 선택 |
| `pt.calc.v1` | 계산기 입력값 |
| `pt.cc.v1` | 글자수 세기 내용·목표 |
| `pt.timer.last` | 마지막으로 고른 타이머 시간 |
| `pt.roulette.v1` | 원판 룰렛 항목·비율·효과음·당첨 제외·히스토리 |
| `pt.team.v1` | 팀 나누기 명단·옵션·마지막 결과 |
| `pt.dday.v1` | D-Day 각 탭 입력값·마지막 탭 |
| `pt.qr.v1` | QR 종류·내용·디자인 옵션 (와이파이 비밀번호 제외) |
| `pt.percent.v1` | 퍼센트 계산기 입력값·마지막 탭 |
| `pt.recent.v1` | 최근 사용한 도구 (최대 8개) |
| `pt.fav.v1` | 즐겨찾기한 도구 |

## 로컬 실행

```bash
cd Tools
python3 -m http.server 8000
# http://localhost:8000/
```

## 새 도구 추가 · 공통 레이아웃

1. `/<slug>/index.html`을 만들고 `<body data-tool="<slug>">`, 사용법·활용 팁·FAQ(6~8문항, FAQPage JSON-LD)를 채웁니다.
2. 홈 `index.html`의 `#toolGrid`에 `.tool-item[data-tool][data-cat]` 카드를 추가합니다.
3. `tools/sync_layout.py`의 `RELATED`에 추천 3개를 적고, i18n.js에 `rel.<slug>.<추천>` 문구를 넣은 뒤 실행합니다.
   ```bash
   python3 tools/sync_layout.py   # 푸터 링크·관련 도구 카드·hub.js를 모든 페이지에 맞춤
   ```
4. `sitemap.xml`에 URL을 추가합니다.
5. 한국어 문구를 HTML에 채워 넣습니다. i18n.js 문구를 고칠 때마다 다시 실행하세요.
   ```bash
   python3 tools/prerender_ko.py          # 빈 data-i18n 요소에 한국어 본문 채움
   python3 tools/prerender_ko.py --check  # 갱신이 필요한 페이지가 있으면 종료 코드 1
   ```

## 검증

```bash
pip install playwright && playwright install chromium
python3 tools/e2e.py               # 전체 (PW_CHROMIUM=/path/to/chromium 으로 브라우저 지정 가능)
E2E_PHASE=new python3 tools/e2e.py # 신규 도구·재방문 UX만
python3 tools/check_i18n.py        # 문구 키·영문 번역 누락 확인
```

E2E는 애드센스 스크립트 요청을 검증 중에만 빈 응답으로 대체합니다(샌드박스에서 외부 광고 서버가 막혀 콘솔 오류가 생기는 것을 방지).
실제 광고 서버로 확인하려면 `E2E_REAL_ADS=1`을 붙이세요. HTML의 애드센스 태그 존재 여부는 정적 검사로 따로 확인합니다.

E2E는 홈·도구 11개·소개·방침을 모바일/데스크톱 두 화면에서 열어
검색 필터, 핀볼 레이스(골인·순위·맵 전환·꼴등 전환), 사다리 실행, 룰렛 회전, 타이머 카운트다운, 계산기 입력, 글자수 집계,
언어 전환, 내부 링크 200 응답, 콘솔 에러 0건과 함께
신규 도구(룰렛 포인터=당첨 일치·가중치 확률, 팀 밸런스·조장 분산, 날짜·공휴일 영업일, QR 실제 디코딩(jsQR)·PNG/SVG 다운로드, 퍼센트·할인·부가세 값),
홈 카테고리·즐겨찾기·최근 사용, 모든 도구의 공유 바·관련 도구 카드, FAQ JSON-LD↔본문 일치, 애드센스 태그·ads.txt·sitemap 정적 검사를 확인하고
`screenshots/`에 스크린샷을 저장합니다.

## 배포 (GitHub Pages)

사이트 파일은 `mspetter0/Tools` 저장소 **main 브랜치 루트**에 올라가 있습니다.
(커밋 `9e92fac`)

### Pages 켜기 (최초 1회)

1. <https://github.com/mspetter0/Tools/settings/pages> 열기
2. **Source**: `Deploy from a branch`
3. **Branch**: `main` / `/ (root)` → **Save**
4. 1분 뒤 <https://onepicktools.com/> 접속

> API로 켜려면(`gh api -X POST repos/mspetter0/Tools/pages`) GitHub 연결 앱에
> **Pages(Administration)** 권한이 있어야 합니다. 권한이 없으면 위 화면에서 한 번만 눌러 주세요.
> Actions 권한이 있다면 `tools/pages-workflow.yml`을 `.github/workflows/deploy.yml`로 두고
> push 하는 방식으로도 배포할 수 있습니다.

### 배포 후 확인

```bash
for p in "" pinball/ ladder/ random/ timer/ calc/ charcount/ roulette/ team/ dday/ qr/ percent/; do
  printf "%s " "$p"; curl -s -o /dev/null -w "%{http_code}\n" "https://onepicktools.com/$p"
done
```

모두 `200`이면 정상입니다. 이후 코드를 고칠 때는 저장소에 push 하면 1분 안에 반영됩니다.

## 애드센스 승인 후 할 일

1. **`ads.txt`**: 실제 게시자 ID(`pub-8776075848913276`)로 이미 설정되어 있습니다.
   ```
   google.com, pub-8776075848913276, DIRECT, f08c47fec0942fa0
   ```
2. **광고 코드 삽입**: 승인 전 정리로 빈 플레이스홀더(`ad-slot`/`ad-rail` 마크업과 안내 문구)는 HTML·i18n에서 제거된 상태입니다.
   승인 후에는 각 페이지 본문 아래(예: `<section class="prose">` 앞)에 애드센스 광고 단위(`<ins class="adsbygoogle">`)를 넣고
   `data-ad-client="ca-pub-8776075848913276"`, `data-ad-slot` 값을 채운 뒤 `(adsbygoogle = window.adsbygoogle || []).push({});`를 실행합니다.
   (스타일은 `assets/css/style.css`의 `.ad-slot`·`.ad-rail` 규칙을 그대로 쓸 수 있습니다.)
3. **사이트 추가**: 애드센스 → 사이트 → `onepicktools.com` 등록 후 소유 확인.
   (`mspetter0.github.io/Tools/` 같은 서브경로가 아니라 커스텀 도메인으로 등록해야 `ads.txt`가 도메인 루트에서 검증됩니다.)
4. 승인 전 현재 페이지에는 광고 자리 표시가 없습니다. `<head>`의 애드센스 스크립트와 `ads.txt`·`robots.txt`는 유지합니다.

## 문의

dla208563@gmail.com

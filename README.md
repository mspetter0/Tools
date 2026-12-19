# 픽툴즈 (PickTools)

검색 유입과 Google AdSense 수익화를 목표로 만든 **무료 도구 허브**입니다.
빌드 도구 없이 정적 HTML/CSS/JS만으로 동작하며, GitHub Pages(`mspetter0/Tools`)에 그대로 올려 사용합니다.

- 라이브: <https://onepicktools.com/> (커스텀 도메인 · `mspetter0.github.io/Tools/`는 301로 리디렉션)
- 저장소: <https://github.com/mspetter0/Tools>

## 도구

| 경로 | 도구 | 핵심 기능 |
| --- | --- | --- |
| `/` | 홈 | 도구 카드 6개, 즉시 검색, KO/EN 전환 |
| `/pinball/` | 핀볼 추첨 (마블 룰렛) | 구슬 2~12개, 실제 2D 물리(중력·마찰·탄성·회전 장애물), 구슬 위 참가자 이름 라벨, 3가지 맵(10~18초 스릴 코스), 1등/꼴등 당첨, 실시간 순위, 가중치 구슬(`이름*3`), 피니시 직전 슬로우 모션, 1x/2x, 링크 공유 |
| `/ladder/` | 사다리타기 | 참가자 2~12명, 이름·결과 편집, 프리셋, 경로 애니메이션, 링크 공유 |
| `/random/` | 랜덤 뽑기 | 돌림판(감속 회전), 중복 없는 제비뽑기, 팀 나누기 |
| `/timer/` | 타이머 | 1~60분 프리셋·직접 설정, 뽀모도로(25/5), 스톱워치, 탭 제목 표시, 알림음 3종 |
| `/calc/` | 생활 계산기 | 2026년 연봉 실수령액, 주휴수당, 부가세 정산·역산, 평수↔㎡ |
| `/charcount/` | 글자수 세기 | 공백 포함·제외, UTF-8/EUC-KR 바이트, 단어·줄, 읽기·발표 시간, 목표 진행 바 |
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
├─ assets/
│  ├─ css/style.css        공통 디자인 시스템·도구별 스타일
│  ├─ js/i18n.js           한/영 문구 사전 (약 525개 키)
│  ├─ js/common.js         언어 전환·저장·복사·토스트·탭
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
   ├─ check_i18n.py        문구 키 누락 검사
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

## 로컬 실행

```bash
cd Tools
python3 -m http.server 8000
# http://localhost:8000/
```

## 검증

```bash
# Playwright 설치 필요 (pip install playwright && playwright install chromium)
LD_LIBRARY_PATH=/workspace/.chromedeps/root/usr/lib/x86_64-linux-gnu \
  python3 tools/e2e.py

python3 tools/check_i18n.py     # 문구 키 누락 확인
```

E2E는 홈·도구 6개·소개·방침을 모바일/데스크톱 두 화면에서 열어
검색 필터, 핀볼 레이스(골인·순위·맵 전환·꼴등 전환), 사다리 실행, 룰렛 회전, 타이머 카운트다운, 계산기 입력, 글자수 집계,
언어 전환, 내부 링크 200 응답, 콘솔 에러 0건을 확인하고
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
for p in "" pinball/ ladder/ random/ timer/ calc/ charcount/; do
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

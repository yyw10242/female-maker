# 개발 문서

사용 방법은 [README.md](README.md)에 있습니다. 이 문서는 코드를 고칠 때 필요한 내용입니다.

## 구조

빌드 단계가 없는 정적 사이트입니다(HTML + ES 모듈). 화면 전환은 해시 라우팅(`#/compose`, `#/editor/<id>`)으로 합니다.

| 파일 | 역할 |
|---|---|
| `index.html` | 헤더, 로고, 웹폰트(Black Han Sans, Noto Sans KR Bold) |
| `css/app.css` | 전체 스타일 |
| `js/main.js` | 해시 라우팅, 로고 언어(브라우저 언어가 `ko`면 한국어) |
| `js/layout.js` | 정렬 계산. DOM을 쓰지 않는 순수 함수 |
| `js/render.js` | 캔버스에 띠, 글자 버튼, 결과 이미지 그리기. PNG 메타데이터 |
| `js/store.js` | IndexedDB 읽기·쓰기 |
| `js/presets.js` | 프리셋과 디코딩한 이미지 관리, 내보내기·가져오기, 예시 불러오기 |
| `js/editor.js` | 프리셋 편집 화면 |
| `js/composer.js` | 이미지 조립 화면 |
| `js/ui.js` | DOM 도우미, 토스트, 두 번 눌러 실행하는 버튼 |
| `samples/` | 예시 짤 3장과 `presets.json`(예시 프리셋과 예시 문장) |
| `docs/images/` | README 스크린샷 |
| `test/` | `node --test`로 도는 단위 테스트 |

## 로컬 실행과 테스트

ES 모듈을 쓰므로 `file://`로 열면 동작하지 않습니다. 저장소 폴더에서 로컬 서버를 엽니다.

```
python -m http.server 8000
```

단위 테스트는 Node.js 18 이상에서 실행합니다.

```
node --test
```

## 배포

GitHub Pages로 호스팅합니다. 설정은 Settings → Pages → Deploy from a branch → `main` / `/ (root)`입니다. `main`에 푸시하면 1~2분 뒤 반영됩니다. Pages는 파일을 약 10분 동안 캐시합니다.

## 데이터

| 저장 위치 | 키 | 내용 |
|---|---|---|
| IndexedDB `female-maker` | `presets` | 프리셋 객체(keyPath `id`) |
| IndexedDB `female-maker` | `images` | 프리셋 id별 원본 이미지 Blob |
| localStorage | `fm.sequence` | 조립 중인 띠 목록 `[{ presetId, index }]` |
| localStorage | `fm.hidden` | 조립 화면에서 숨긴 프리셋 id |
| localStorage | `fm.align` | 정렬 옵션 |
| localStorage | `fm.edges` | 앞·뒤 여백 옵션 `{ lead, trail }` |
| localStorage | `fm.lastPreset` | 편집 화면에서 마지막으로 연 프리셋 |

프리셋의 위치 값은 이미지 크기에 대한 비율(0~1)입니다. 열 번호는 0부터 셉니다.

```json
{
  "id": "…",
  "name": "이건 제대로 된 암컷이다..!",
  "w": 1000,
  "h": 750,
  "textTop": 0.86533,
  "textBottom": 0.984,
  "xStart": 0.04846,
  "xEnd": 0.95146,
  "splits": [0.12, 0.2],
  "skip": [2]
}
```

내보내기 파일 형식은 두 가지입니다. 이미지는 data URL로 들어갑니다.

- 하나: `{ "format": "female-maker-preset", "version": 1, "preset": {…}, "image": "data:…" }`
- 전체: `{ "format": "female-maker-presets", "version": 1, "presets": [{ "preset": {…}, "image": "data:…" }] }`

가져오기는 두 형식을 모두 받습니다. 같은 `id`가 있으면 덮어씁니다. `samples/presets.json`도 전체 형식이고, `image`에 파일 경로가 들어갑니다. `example` 항목에는 "예시로 시작하기"가 여는 띠 목록과 여백 옵션이 있습니다.

## 정렬

`js/layout.js`의 `buildSegments`가 띠 목록을 원본 좌표로 바꾸고, `computeLayout`이 배율과 위치를 계산합니다. 화면 미리보기와 PNG 내보내기가 같은 결과를 씁니다.

1. 기준 글자 높이: 결과에서 가장 넓게 쓰인 프리셋의 글자 높이입니다.
2. 배율: 띠마다 글자 높이를 기준 높이와 같게 맞춥니다.
3. 맞춤 선: 글자 아래 선을 모든 띠에서 같은 높이에 놓습니다.
4. 위쪽: 가장 짧은 띠에 맞춰 자릅니다. 높이 직접 지정이 켜져 있으면, 가장 짧은 띠와 가장 긴 띠 사이의 비율(`topRatio`)로 정합니다.
5. 아래쪽: 가장 짧은 띠에 맞추되, 글자 높이의 15%까지만 남깁니다.
6. 같은 프리셋의 글자가 원래 순서로 이어지면, 사이의 "쓰지 않음" 열도 그립니다.
7. 앞·뒤 여백은 맨 앞·맨 뒤 띠가 원래 문장의 첫·마지막 사용 열일 때만 붙습니다.

기본값은 `DEFAULT_OPTIONS`에 있습니다. 주소를 `#/compose?debug`로 열면 조립 화면에 테스트 패널이 생깁니다.

| 옵션 | 값 |
|---|---|
| `strategy` 위쪽 | `crop` 위아래 자르기(기본), `keep-top` 위쪽 유지와 빈 영역 채우기 |
| `anchor` 맞춤 선 | `bottom` 글자 아래 선(기본), `center` 글자 중심 |
| `tolerance` 글자 크기 허용 | `0` 모두 같게(기본). 0보다 크면 허용 범위 안의 띠는 원본 크기를 씁니다 |
| `bottomMargin` 아래 여백 | 글자 높이 대비 비율, 기본 `0.15`. `null`이면 최대한 남깁니다 |
| `reference` 기준 높이 | `dominant` 가장 많이 쓴 프리셋(기본), `first` 첫 띠 |
| `fill` 빈 영역 채우기 | `blur`, `stretch`, `mirror`, `none` |

## PNG 메타데이터

PNG 저장 파일에는 `IHDR` 바로 뒤에 텍스트 청크 2개를 넣습니다. 문구는 `js/render.js`의 `PNG_TEXT`에서 바꿉니다.

- `tEXt` `Software`: 영문 이름과 사이트 주소
- `iTXt` `Comment`(한국어): "암컷 메이커로 만든 이미지입니다."와 사이트 주소

클립보드 복사에는 넣지 않습니다. 브라우저가 클립보드 이미지를 다시 인코딩하면서 텍스트 청크를 지우기 때문입니다.

## 예시와 스크린샷

- `samples/`의 이미지는 이 프로젝트를 위해 새로 그린 그림입니다. 방송 캡처 같은 외부 짤은 저장소에 넣지 않습니다.
- 예시 프리셋은 띄어쓰기 처리 방법 두 가지를 모두 보여 줍니다. `sample-salmon`과 `sample-dawn`은 띄어쓰기를 따로 나눠 "쓰지 않음"으로 두고, `sample-eggs`는 띄어쓰기를 앞 글자 열에 포함합니다.
- `docs/images/`의 스크린샷은 예시 프리셋으로 찍은 화면입니다. 화면을 바꾸면 다시 찍습니다.

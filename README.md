# 뭐 먹지? (WhatToCook)

냉장고 사진을 올리면 재료를 인식하고, 그 재료로 만들 수 있는 레시피(예상 칼로리·난이도 포함)를
추천해주는 웹앱입니다. 서버 없이 브라우저에서 OpenRouter API를 직접 호출하는 순수 정적 사이트라
GitHub Pages로 바로 배포할 수 있습니다.

## 사용 방법

1. 사이트 접속
2. 왼쪽 패널에 본인의 [OpenRouter API 키](https://openrouter.ai/settings/keys) 입력 (이 브라우저
   세션의 `sessionStorage`에만 저장되고, 탭을 닫으면 사라집니다 — 어디에도 전송·저장되지 않습니다)
3. 냉장고 사진을 올리거나 재료를 직접 입력
4. 레시피 추천받기 → 결과를 확인하고 "오늘의 레시피 HTML로 저장"으로 파일로 보관

## GitHub Pages로 배포하기

저장소 루트의 `index.html`이 곧 배포되는 사이트입니다.

1. GitHub 저장소 **Settings → Pages**로 이동
2. **Build and deployment → Source**: `Deploy from a branch`
3. **Branch**: `main` (또는 기본 브랜치), **Folder**: `/ (root)`
4. 저장하면 `https://<사용자명>.github.io/<저장소명>/` 주소로 몇 분 안에 배포됩니다.

별도 빌드 과정이나 서버, 환경변수 설정이 필요 없습니다 — 루트의 정적 파일이 전부입니다.

> GitHub Pages는 `index.html`이 없으면 `README.md`를 대신 홈페이지로 보여줍니다. `index.html`이
> 루트에 있으면 항상 그게 우선이므로 README.md와 함께 있어도 문제없습니다.

## 폴더 구조

- `index.html`, `style.css`, `app.js` — 실제 배포되는 정적 사이트. OpenRouter 호출은 전부
  `app.js`에서 브라우저가 직접 수행합니다.
- `docs/` — 개발 과정 문서 모음: PRD 문서, 초기 기획 메모, 개발 히스토리를 담은
  `Development_Report.md`/`.html`. 배포되는 사이트가 아니라 프로젝트 문서 보관용 폴더입니다.
- `legacy-node-server/` — 이전에 사용하던 Node.js/Express 버전(프로필 생성, 서버 측 레시피
  저장·조회 기능 포함). 서버가 있는 환경에서 직접 호스팅하고 싶을 때 참고용으로 남겨둔 것으로,
  현재 배포 방식(GitHub Pages)에서는 사용하지 않습니다.

## 라이선스/주의사항

각 사용자가 자신의 OpenRouter API 키를 사용하므로, 호출 비용은 키를 입력한 본인에게 부과됩니다.

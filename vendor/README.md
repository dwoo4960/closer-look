# 대시보드에 넣은 오픈소스

`npm install --ignore-scripts`로 받아 필요한 파일만 옮겼다(2026-12-14). 각 라이선스 전문은 [licenses/](licenses/)에 있다.

| 이름 | 판 | 쓰는 곳 | 라이선스 |
|---|---|---|---|
| Pretendard (`pretendard` 동적 부분집합) | 1.3.9 | 본문 | SIL OFL 1.1 |
| Noto Serif KR (`@fontsource/noto-serif-kr`) | 5.3.2 | 한글 제목·명조 | SIL OFL 1.1 |
| Instrument Serif (`@fontsource/instrument-serif`) | 5.3.1 | 영문 꼭지 제목·날짜 | SIL OFL 1.1 |
| Bodoni Moda (`@fontsource/bodoni-moda`) | 5.3.1 | 로고 Closer Look · Mr. Woo's Closet | SIL OFL 1.1 |
| IBM Plex Mono (`@fontsource/ibm-plex-mono`) | 5.3.2 | 번호·날짜 캡션 | SIL OFL 1.1 |
| PhotoSwipe | 5.4.4 | 사진 크게 보기 | MIT |

글꼴은 `fonts.css`가 한꺼번에 등록한다. 한글 글꼴은 글자 범위마다 파일이 나뉘어 있어 화면에 나온 글자의 파일만 받는다.

# 데스크톱 앱 (Tauri)

웹과 같은 게임을 창 하나짜리 앱으로 감싼다. 뼈대는 `src-tauri/`, 게임 쪽 연결은 `src/app/desktop.ts`.

| 하는 일 | 어디서 |
|---|---|
| 진행·설정을 저장 파일에 적기 | `src-tauri/src/save.rs`, `src/app/desktop.ts` |
| 전체 화면 (설정 → 화면, F11, Alt+Enter). 다음에 켤 때도 기억 | `src/app/desktop.ts` |
| 끝내기 (타이틀·일시정지 메뉴) | `quit` 명령 |
| 새로고침·찾기·인쇄 같은 브라우저 단축키와 오른쪽 클릭 메뉴 막기 | `src/app/desktop.ts` |

개발용 디버그 패널(F1)은 출시 빌드에서 열리지 않는다.

## 설치 파일 받기 (GitHub Actions)

`.github/workflows/desktop.yml`이 Windows와 macOS에서 각각 만든다.

- Actions 탭 → desktop → Run workflow (이 파일이 기본 브랜치에 있어야 버튼이 보인다)
- `v0.1.0`처럼 v로 시작하는 태그를 올릴 때
- `src-tauri/`가 바뀐 커밋을 올릴 때

실행 화면 아래 Artifacts에서 받는다 (30일 보관).

| 묶음 | 들어 있는 것 |
|---|---|
| `do-not-disturb-windows` | 설치 파일(`*-setup.exe`), `steam/do-not-disturb.exe` |
| `do-not-disturb-macos` | `*.dmg`(인텔·애플 실리콘 겸용), `steam/Do Not Disturb.app.zip` |

코드 서명을 하지 않아 처음 열 때 경고가 뜬다. Windows는 [추가 정보] → [실행], macOS는 시스템 설정 → 개인정보 보호 및 보안 → [그래도 열기]. 경고를 없애려면 Windows 코드 서명 인증서와 Apple Developer 계정(공증)이 필요하다.

## 내 컴퓨터에서 만들기

[Rust](https://rustup.rs)가 있어야 한다. Windows는 Visual Studio C++ 빌드 도구, macOS는 Xcode 명령줄 도구도 필요하다.

```bash
npm run desktop         # 개발 (저장하면 바로 반영)
npm run desktop:build   # 설치 파일 → src-tauri/target/release/bundle/
```

앱 버전은 `package.json`의 `version`을 따른다. 아이콘은 `npx tauri icon public/icon.svg`로 다시 만든다.

## 저장 파일

| 운영체제 | 폴더 |
|---|---|
| Windows | `%APPDATA%\com.kimserv.donotdisturb` |
| macOS | `~/Library/Application Support/com.kimserv.donotdisturb` |
| Linux | `~/.local/share/com.kimserv.donotdisturb` |

- `save.json` 하나에 진행·설정·난이도가 들어 있다. 바로 전 저장은 `save.json.bak`으로 남고, `save.json`이 깨졌으면 그것을 읽는다.
- 폴더 이름은 `tauri.conf.json`의 `identifier`다. 출시한 뒤에 바꾸면 기존 저장을 찾지 못한다.
- 웹 버전의 진행은 브라우저에 따로 있다. 옮겨 오지 않는다.

## Steam에 올릴 때 (아직 하지 않은 것)

- 설치 파일이 아니라 `steam/` 안의 실행 파일을 디포에 넣는다.
- Windows 실행에는 WebView2가 필요하다. 윈도우 11에는 들어 있고, 윈도우 10은 Steamworks 설정의 재배포 항목이나 설치 스크립트로 함께 깔아야 할 수 있다 (`-setup.exe`는 알아서 깐다).
- 도전 과제·클라우드 저장·오버레이는 Steamworks 연동이 있어야 한다. 클라우드 저장은 코드 없이 Auto-Cloud에 위 저장 폴더를 적는 방법도 있다.

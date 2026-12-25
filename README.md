# 방해 금지 모드 (Do Not Disturb)

2D 탑다운 심리 스텔스 서바이벌. "세상은 너무 시끄럽고, 나의 에너지는 한정되어 있다."
내향적인 사람이 하루의 의무를 마치고 사회적 배터리가 바닥나기 전에 집 침대로 돌아가는 게임입니다.
그래픽은 단순한 도형이고, 대신 지치고 긴장한 마음이 화면·소리·조작감 전체를 바꿉니다.

TypeScript + Canvas 2D + Web Audio. 개발 지시서는 [CLAUDE.md](CLAUDE.md), 월드 제작 규칙은 [docs/world-authoring.md](docs/world-authoring.md), 소리와 음원 교체는 [docs/audio.md](docs/audio.md), 데스크톱 앱은 [docs/desktop.md](docs/desktop.md).

## 실행

```bash
npm install
npm run dev               # http://localhost:5173
npm run desktop           # 데스크톱 앱으로 (Rust 필요, docs/desktop.md)
```

## 조작

메뉴는 방향키·Enter·Esc(또는 마우스, 게임패드)로 다닌다. 키는 설정 → 조작에서 바꿀 수 있고, 게임패드 배치도 그곳에서 볼 수 있다.

| 키 | 동작 |
|---|---|
| Esc / P | 뒤로 · 일시정지 (이어하기, 설정, 타이틀로) |
| WASD / 방향키 | 이동 (마우스로 바라보는 방향) |
| Shift | 달리기 (발소리가 커진다) |
| F | 상호작용 · 화장실 칸 잠그기 · 회식 자리에서 일어나기 |
| E | 노이즈 캔슬링 이어폰 |
| Q (누르고 있기) | 폰 보는 척 — 아이컨택 차단 |
| C (누르고 있기) | 볼 감싸기 — 홍조 완화 (폰 못 씀) |
| X (누르고 있기) | 눈 감기 — 두통 완화 (앞이 안 보임) |
| V | 모자·마스크 |
| Tab | 폰 (↑↓ 선택, Enter 답장, Backspace 읽고 넘기기) |
| Y / N / U | 전화 받기 / 거절 / 문자로 대신 |
| 1 ~ 8 | 가방 칸 순서대로 아이템 사용 (메모의 숫자). 에너지 음식(삼각김밥·샌드위치·빵·바나나·도시락·커피·간식)과 증상 완화(찬 음료·생수·두통약·차·쿨링 시트). 편의점·카페·포장·자판기에서 사고, 집 찬장(생활 필수를 씀)·회사 탕비실(무료, 하루 하나씩)에서 챙긴다 |
| M | 지도 |
| H | 화면 아래 단축키 안내 숨기기 / 보이기 |
| O | 설정 (게임 · 화면 · 소리 · 조작 · 접근성) |
| F11 / Alt+Enter | 전체 화면 (Alt+Enter는 데스크톱 앱에서) |
| 대화 중 1~4 · Space · T | 끄덕 / 맞장구 / 짧게 대답 / 이탈 · 미소 유지 · SOS |

휴대폰·태블릿: 화면 왼쪽을 누르고 끌면 조이스틱(끝까지 밀면 달리기), 오른쪽에 상황별 버튼, 메모의 아이템 아이콘을 누르면 사용. 가로 화면 권장. 같은 와이파이에서 `npm run preview -- --host` 후 표시되는 Network 주소로 접속 (`?touch`로 PC에서도 터치 UI 확인)

개발용: F1 디버그 패널(배터리·스트레스·생활 지표 수치, 자극 발생, 하루 이동) · `?day=2` 특정 날로 시작

## 검사

```bash
npm run balance           # 한 주 밸런스 시뮬레이션 (전부 회피 / 전부 수용 / 적당히)
npm run test              # Vitest (sim 단위 테스트 + 하루 진행 시나리오 + 정책 시뮬레이션)
npm run typecheck
npm run lint
npm run validate:world    # 월드·하루·대사 데이터 검증 (-- --strict, -- --json)
npm run render:music      # 곡마다 길이·음량 표 (-- title home: 그 곡을 build/music/*.wav로)
npm run docs:audio        # docs/audio.md의 소리·곡 표 다시 만들기
```

## 폴더

```
src/app/           앱 흐름(타이틀·게임·일시정지), 저장, 브라우저·데스크톱 차이
src/core/          게임 루프, 입력, 설정 로딩(zod), CSV
src/sim/           자극 버스, 배터리·스트레스, 생활 지표, 신체화, 대화 배틀, 발화, 폰, 하루 사이클 (순수 TS)
src/world/         타일맵(충돌·시선·A*), 월드 빌더, 거리 소품 자리 정하기
src/npc/           지각, NPC 상태 머신, 군중
src/gameplay/      하루 진행(GameSession), 목표, 독백, 미니게임
src/presentation/  2D·3D 렌더러, 심리 연출, 오디오(악보·악기·효과음), 메뉴와 UI
src/debug/         lil-gui 디버그 패널
src/fonts/         Pretendard 글꼴 (SIL OFL 1.1, public/licenses)
src-tauri/         데스크톱 앱 뼈대 (Rust: 저장 파일, 전체 화면)
data/              밸런스·월드·하루 일정·대사·독백·문구 (JSON/CSV)
tools/             데이터 검사, 밸런스 시뮬레이션, 곡 뽑기
docs/              월드·소리·데스크톱 문서, 세계관, 3D 판 보관 문서
```

3D 1인칭 판은 커밋 `491da1c`에 남아 있습니다 ([docs/archive-3d](docs/archive-3d/README.md)).

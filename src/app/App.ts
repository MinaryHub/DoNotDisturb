import { version } from '../../package.json';
import { GameLoop } from '../core/GameLoop';
import { GamepadInput, padButtonFor, padContext, type PadSituation } from '../core/Gamepad';
import { Input } from '../core/Input';
import { t, type GameConfig } from '../core/config';
import type { PadContext } from '../core/configSchemas';
import { boundCode, keyName } from '../core/keys';
import { storage } from '../core/storage';
import { DebugPanel } from '../debug/DebugPanel';
import { GameSession, NO_CONTROLS, type Controls } from '../gameplay/GameSession';
import { AudioDirector } from '../presentation/AudioDirector';
import { PresentationState } from '../presentation/PresentationState';
import { Renderer } from '../presentation/Renderer';
import { saveSettings, type Settings } from '../presentation/Settings';
import { TitleScene } from '../presentation/TitleScene';
import { ConfirmDialog } from '../presentation/ui/ConfirmDialog';
import { Curtain } from '../presentation/ui/Curtain';
import { GameUI, type KeyLabeler } from '../presentation/ui/GameUI';
import { MenuNav } from '../presentation/ui/MenuNav';
import { OptionsMenu } from '../presentation/ui/OptionsMenu';
import { PauseMenu, type PauseAction } from '../presentation/ui/PauseMenu';
import { TitleMenu, type TitleAction } from '../presentation/ui/TitleMenu';
import { TouchControls, isTouchDevice } from '../presentation/ui/TouchControls';
import type { Platform } from './platform';
import { PlayerControls, mergePressed, usesEscape } from './PlayerControls';
import { DIFFICULTY_KEY, readSave, writeSave } from './save';

/** 고정 시간 스텝 시뮬레이션 주파수 (CLAUDE.md 8) */
const SIM_HZ = 60;
/** 3D 장면이 준비되기를 기다리는 최대 시간 (넘으면 2D로라도 막을 연다) */
const READY_TIMEOUT_MS = 8000;

/** 게임 한 판: 세션과 그 화면 상태 */
interface Play {
  session: GameSession;
  ps: PresentationState;
  /** 마지막으로 저장한 날 */
  savedDay: number;
}

/**
 * 앱 전체 흐름: 타이틀(살아 있는 도시) ↔ 게임 ↔ 일시정지·설정.
 * 렌더러·소리·메뉴는 앱이 켜져 있는 동안 하나씩만 두고, 화면 전환은 막(Curtain) 뒤에서 한다.
 */
export class App {
  private readonly input: Input;
  private readonly pad: GamepadInput;
  private readonly nav = new MenuNav();
  private readonly touch: TouchControls | null;
  private readonly ui: GameUI;
  private readonly audio: AudioDirector;
  private readonly renderer: Renderer;
  private readonly controls: PlayerControls;
  private readonly title: TitleScene;
  private readonly titlePs: PresentationState;
  private readonly titleMenu: TitleMenu;
  private readonly pauseMenu: PauseMenu;
  private readonly options: OptionsMenu;
  private readonly dialog = new ConfirmDialog();
  private readonly curtain = new Curtain();
  private readonly debug: DebugPanel;

  /** 진행 중인 게임 (null이면 타이틀) */
  private play: Play | null = null;
  private difficulty = storage.get(DIFFICULTY_KEY) ?? 'normal';
  /** 고정 스텝에 넘길 조작. '눌림'은 첫 스텝에만 전달한다 */
  private pending: Controls | null = null;
  private pendingFresh = false;
  /** 이번 프레임의 패드 배치 (안내 문구의 버튼 이름도 이걸 따른다) */
  private padCtx: PadContext | null = null;
  private hadWindow = false;
  private hadMap = false;

  constructor(
    private readonly cfg: GameConfig,
    private readonly settings: Settings,
    private readonly platform: Platform,
    canvas: HTMLCanvasElement,
    private readonly params: URLSearchParams,
  ) {
    this.input = new Input(cfg.input, settings.keys);
    this.pad = new GamepadInput(cfg.gamepad, this.input);
    this.touch = isTouchDevice() ? new TouchControls(cfg, this.input, platform.fullscreen) : null;
    const canQuit = platform.quit !== null;

    this.title = new TitleScene(cfg);
    this.titlePs = new PresentationState(cfg.balance);
    this.renderer = new Renderer(canvas, cfg, this.title.session.world.map);
    this.renderer.resize();
    this.audio = new AudioDirector(cfg.presentation.audio, cfg.skills.earphones, cfg.audioEvents, cfg.music);

    this.ui = new GameUI(cfg, settings, saveSettings, this.labeler());
    this.ui.setMinimap(this.renderer.buildMinimap(4));
    this.controls = new PlayerControls(this.input, this.ui, this.renderer);
    this.titleMenu = new TitleMenu(cfg, version, canQuit);
    this.pauseMenu = new PauseMenu(cfg, canQuit);
    this.options = new OptionsMenu(cfg, settings, this.input, this.pad, platform.fullscreen, () => this.applySettings());
    this.debug = new DebugPanel(
      {
        getSession: () => this.play?.session ?? this.title.session,
        jumpToDay: (i) => this.play?.session.startDay(i),
        teleportToMarker: () => this.teleportToMarker(),
      },
      cfg.days.length,
    );
    this.connect();
    this.applySettings(false);
  }

  start(): void {
    this.curtain.close();
    this.showTitle();
    new GameLoop(SIM_HZ, { fixedUpdate: (dt) => this.fixedUpdate(dt), render: (dt) => this.render(dt) }).start();
    const since = performance.now();
    const open = () => {
      if (this.renderer.ready || performance.now() - since > READY_TIMEOUT_MS) this.curtain.open();
      else setTimeout(open, 80);
    };
    setTimeout(open, 120);
  }

  /** 자동화 테스트·디버그용 (window.dnd) */
  get hooks(): object {
    const session = () => this.play?.session ?? null;
    const view3d = () => this.renderer.stats3d();
    const audio = () => this.audio.stats;
    return {
      get session() {
        return session();
      },
      get view3d() {
        return view3d();
      },
      get audio() {
        return audio();
      },
      title: this.title,
      cfg: this.cfg,
      start: (o: { fresh?: boolean; vacation?: boolean } = {}) => this.begin(!!o.fresh, !!o.vacation),
      toTitle: () => this.leaveToTitle(),
    };
  }

  // ───────────────────────── 연결 ─────────────────────────

  private connect(): void {
    this.pad.onMenu = (cmd) => void this.nav.command(cmd);
    this.pad.onDisconnect = () => this.autoPause();
    this.nav.onSound = (id) => this.audio.play(`ui.${id}`);
    this.nav.suspended = () => this.input.capture !== null;
    this.titleMenu.onAction = (a) => void this.onTitle(a);
    this.pauseMenu.onAction = (a) => void this.onPause(a);
    this.options.onLanguage = (lang) => void this.changeLanguage(lang);
    this.ui.onScreenCode = (code) => this.input.virtualTap(code);
    this.ui.onScreenBack = () => this.pause();
    this.ui.onToTitle = () => void this.leaveToTitle();

    // 모바일 브라우저는 사용자 조작 안에서만 소리를 켤 수 있다
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => this.audio.resume(), { capture: true });
    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('blur', () => this.autoPause());
    document.addEventListener('visibilitychange', () => document.hidden && this.autoPause());
    // 마우스: 아이템 막대의 칸을 누르면 그 단축키를 누른 것처럼 (터치는 TouchControls가 맡는다)
    if (!this.touch) {
      document.addEventListener('pointerdown', (e) => {
        const slot = (e.target as HTMLElement | null)?.closest<HTMLElement>('.hotbar [data-code], .panel [data-code], .map [data-code]');
        if (slot) this.input.virtualTap(slot.dataset['code']!);
      });
    }
  }

  /** 문구 속 키 이름: 키보드면 (바꾼) 키, 게임패드면 지금 상황에서 그 일을 하는 버튼 */
  private labeler(): KeyLabeler {
    const pad = this.pad;
    const label = (code: string): string | null => {
      if (!pad.active) return code.startsWith('#') ? null : keyName(boundCode(code, this.input.bindings));
      if (this.padCtx === null) return code === 'Enter' || code === 'Space' ? pad.label('a') : code === 'Escape' ? pad.label('b') : null;
      const button = padButtonFor(this.cfg.gamepad, this.padCtx, !!this.play?.session.phone.ringing, code);
      return button && pad.label(button);
    };
    return {
      get pad() {
        return pad.active;
      },
      label,
    };
  }

  private applySettings(save = true): void {
    if (save) saveSettings(this.settings);
    this.renderer.setQuality(this.settings.quality);
    document.documentElement.style.setProperty('--ui-scale', String(this.settings.uiScale));
  }

  private tx(key: string, vars?: Record<string, string | number>): string {
    return t(this.cfg.text, key, vars);
  }

  private ask(id: string, vars?: Record<string, string | number>): Promise<boolean> {
    return this.dialog.ask({ title: this.tx(`ask.${id}`), body: this.tx(`ask.${id}.body`, vars), yes: this.tx(`ask.${id}.yes`), no: this.tx('ask.no') });
  }

  // ───────────────────────── 타이틀 ─────────────────────────

  private showTitle(): void {
    const save = readSave(this.cfg.days.length);
    this.titleMenu.show(save ? this.dayName(save.dayIndex) : null, this.difficulty);
  }

  private dayName(i: number): string {
    const d = this.cfg.days[i]!;
    const weekday = this.tx(d.weekdayKey, { n: i + 1 });
    const title = this.tx(d.titleKey);
    return title.startsWith(weekday) ? title : `${weekday} · ${title}`;
  }

  private async onTitle(a: TitleAction): Promise<void> {
    if (this.curtain.moving) return;
    if (a.kind === 'options') return this.options.show();
    if (a.kind === 'quit') return this.platform.quit?.();
    if (a.kind === 'new') {
      this.difficulty = a.difficulty;
      storage.set(DIFFICULTY_KEY, a.difficulty);
      writeSave(null);
    }
    await this.begin(a.kind === 'new', a.kind === 'vacation');
  }

  /** 게임으로. vacation: 해야 할 일 없이 돌아다니기 (캠페인 저장은 건드리지 않는다) */
  private begin(fresh: boolean, vacation = false): Promise<void> {
    this.audio.resume();
    return this.curtain.through(() => {
      // 씨앗: 같은 요일도 할 때마다 마주치는 사람·사건이 조금씩 다르다 (?seed=N으로 고정 가능)
      const seed = this.params.has('seed') ? Number(this.params.get('seed')) >>> 0 : Math.floor(Math.random() * 2 ** 32);
      const save = fresh || vacation ? undefined : (readSave(this.cfg.days.length) ?? undefined);
      const session = new GameSession(this.cfg, save, { seed, vacation, practiced: vacation, difficulty: this.difficulty });
      if (this.params.has('day')) session.startDay(Math.min(this.cfg.days.length - 1, Number(this.params.get('day')) || 0));
      const ps = new PresentationState(this.cfg.balance);
      this.audio.onBeat = () => ps.pulse();
      this.play = { session, ps, savedDay: -1 };
      this.pending = null;
      this.titleMenu.hide();
      this.renderer.cinematic = null;
      this.renderer.cut();
    });
  }

  private leaveToTitle(): Promise<void> {
    return this.curtain.through(() => {
      this.play = null;
      this.pending = null;
      this.audio.onBeat = null;
      this.pauseMenu.hide();
      this.ui.hideAll();
      this.renderer.cut();
      this.showTitle();
    });
  }

  // ───────────────────────── 일시정지 ─────────────────────────

  private pause(): void {
    if (!this.play || this.pauseMenu.open || this.curtain.moving) return;
    this.pending = null;
    this.pauseMenu.show(this.play.session);
  }

  /** 창을 벗어나거나 패드가 빠지면. 시간이 흐르지 않는 화면(하루 시작·밤 정산)에서는 그대로 둔다 */
  private autoPause(): void {
    if (this.settings.autoPause && this.play && !this.nav.open) this.pause();
  }

  private async onPause(a: PauseAction): Promise<void> {
    const s = this.play?.session;
    if (!s || this.curtain.moving) return;
    switch (a) {
      case 'resume':
        this.pauseMenu.hide();
        break;
      case 'map':
        this.pauseMenu.hide();
        if (!this.ui.isMapOpen) this.ui.toggleMap();
        break;
      case 'controls':
        this.options.show('controls');
        break;
      case 'options':
        this.options.show();
        break;
      case 'restartDay':
        if (await this.ask('restartDay')) {
          await this.curtain.through(() => {
            s.retryDay();
            this.pauseMenu.hide();
            this.renderer.cut();
          });
        }
        break;
      case 'title':
        if (await this.ask(s.vacation ? 'titleVacation' : 'title')) await this.leaveToTitle();
        break;
      case 'quit':
        if (await this.ask(s.vacation ? 'quitVacation' : 'quit')) this.platform.quit?.();
        break;
    }
  }

  /** 언어는 데이터 전체가 바뀌므로 다시 불러온다. 하루 중이면 먼저 묻는다 (오늘 아침부터 다시 시작) */
  private async changeLanguage(lang: 'ko' | 'en'): Promise<void> {
    if (this.play && !(await this.ask('language'))) {
      this.settings.lang = lang === 'ko' ? 'en' : 'ko';
      this.applySettings();
      this.options.refresh();
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    if (url.href === location.href) location.reload();
    else location.replace(url.href);
  }

  // ───────────────────────── 매 프레임 ─────────────────────────

  /** 게임의 시간이 멈춰 있는지 */
  private get paused(): boolean {
    return this.pauseMenu.open || this.options.open || this.dialog.open || this.curtain.moving;
  }

  private fixedUpdate(dt: number): void {
    if (!this.play || this.paused) return;
    const c = this.pending;
    this.play.session.step(dt, c ?? NO_CONTROLS);
    // '눌림'은 첫 스텝에만 전달하고, 이후 스텝에는 '누르고 있음'만 남긴다
    if (c && this.pendingFresh) {
      this.pending = { ...NO_CONTROLS, move: c.move, sprint: c.sprint, aim: c.aim, interactHeld: c.interactHeld, phonePretend: c.phonePretend, cover: c.cover, eyesClosed: c.eyesClosed, smile: c.smile };
      this.pendingFresh = false;
    }
  }

  private render(dt: number): void {
    const s = this.play?.session ?? null;
    this.padCtx = padContext(this.situation(s));
    if (!this.input.capture) this.pad.poll(dt, this.padCtx, !!s?.phone.ringing);
    document.body.classList.toggle('nav-pad', this.pad.active);
    const paused = this.paused;
    this.touch?.update({ screen: s ? 'game' : 'title', session: s, menuOpen: paused, mapOpen: this.ui.isMapOpen, focus: s ? this.ui.focusPoints : [] });

    // 창과 지도를 열고 닫는 소리
    const windows = this.pauseMenu.open || this.options.open;
    if (windows && !this.hadWindow) this.audio.play('ui.open');
    this.hadWindow = windows;
    if (this.ui.isMapOpen !== this.hadMap) this.audio.play('ui.map');
    this.hadMap = this.ui.isMapOpen;
    if (!this.curtain.moving) this.menuKeys(s);
    if (this.play) this.renderPlay(dt, this.play);
    else this.renderTitle(dt);
    this.input.endFrame(dt);
  }

  private situation(s: GameSession | null): PadSituation {
    return { menuOpen: this.nav.open || this.curtain.moving || !s, mapOpen: this.ui.isMapOpen, phoneOpen: !!s?.phoneOpen, qte: !!s?.qte, mode: s?.mode.kind ?? '' };
  }

  /** 어디서나 통하는 키: Esc(뒤로·일시정지), O(설정), Enter(초점이 없을 때 처음 항목) */
  private menuKeys(s: GameSession | null): void {
    const input = this.input;
    const escape = input.wasPressed('pause');
    if (escape || input.wasPressed('menu')) {
      if (this.nav.open) this.nav.command('back');
      else if (s) {
        if (escape && this.ui.isMapOpen) this.ui.closeMap();
        else if (!escape || !(usesEscape(s.mode) || (s.phoneOpen && s.mode.kind === 'free'))) this.pause();
      }
    } else if (input.wasPressed('options') && !this.dialog.open) {
      if (this.options.open) this.options.close();
      else this.options.show();
    } else if (input.wasPressed('confirm') && (this.paused || !s)) this.nav.command('confirm');
  }

  private renderTitle(dt: number): void {
    this.title.update(dt);
    this.titlePs.update(dt, this.title.session, []);
    this.titleMenu.setDim(this.title.dim);
    this.renderer.cinematic = { hero: this.title.heroShown, zoom: this.title.zoom };
    this.audio.update(this.title.session, this.titlePs, this.settings, { title: true });
    this.renderer.render(dt, this.title.session, this.titlePs, this.settings);
  }

  private renderPlay(dt: number, play: Play): void {
    const { session: s, ps } = play;
    const { input, ui } = this;
    this.debug.beginFrame();
    // 출시한 데스크톱 앱에는 개발용 패널을 두지 않는다
    if (input.wasPressed('toggleDebug') && (!this.platform.desktop || import.meta.env.DEV)) this.debug.toggle();
    const paused = this.paused;
    if (!paused) {
      if (input.wasPressed('toggleHints')) ui.toggleHints();
      if (input.wasPressed('map') && !s.isModal()) ui.toggleMap();
      if (ui.isMapOpen && input.codePressed('KeyZ')) ui.zoomMap();
      const fresh = this.controls.read(s);
      // 아직 다 읽지 않은 정산은 확인 키로 다음 쪽을 넘긴다 (안 보이는 기술 카드를 고르거나 하루를 넘기지 않게)
      if (ui.hasMorePages) {
        if (fresh.confirm) ui.interceptConfirm();
        Object.assign(fresh, { confirm: false, retry: false, useItem: null });
      } else if (s.mode.kind === 'final' && fresh.confirm) {
        // 한 주를 마친 마지막 쪽: 확인은 타이틀로, [R]은 월요일부터 다시
        fresh.confirm = false;
        void this.leaveToTitle();
      }
      // 고정 스텝이 한 번도 돌지 않은 프레임의 눌림은 잃지 않도록 합친다
      this.pending = this.pending && this.pendingFresh ? mergePressed(this.pending, fresh) : fresh;
      this.pendingFresh = true;
    }

    // 진행 저장: 하루가 바뀌면
    if (!s.vacation && s.dayIndex !== play.savedDay && s.mode.kind === 'dayIntro') {
      play.savedDay = s.dayIndex;
      writeSave(s.saveState());
    }
    const fx = s.drainFx();
    for (const e of fx) {
      if (e.type === 'toast') ui.toast(e.key, e.vars);
      if (this.settings.vibration) {
        const r = this.cfg.gamepad.rumble;
        if (e.type === 'rumble') this.pad.rumble(this.cfg.balance.sweat.rumbleMs, r.sweat.strong, r.sweat.weak);
        if (e.type === 'ambush') this.pad.rumble(r.ambush.ms, r.ambush.strong, r.ambush.weak);
      }
    }
    // 멈춰 있는 동안에는 숨·걸음·파동도 그대로 멈춘다
    const frame = paused ? 0 : dt;
    ps.update(frame, s, fx);
    this.audio.update(s, ps, this.settings, { paused });
    this.renderer.render(frame, s, ps, this.settings);
    ui.update(frame, s, ps, this.renderer.camera);
    this.debug.update(s);
    this.debug.endFrame();
  }

  private teleportToMarker(): void {
    const s = this.play?.session;
    const target = s && this.ui.markerTarget(s);
    if (!s || !target) return;
    const near = s.world.map.nearestWalkable(Math.floor(target.x), Math.floor(target.y + 1), 3);
    if (near) Object.assign(s.player.pos, { x: near.x + 0.5, y: near.y + 0.5 });
  }
}

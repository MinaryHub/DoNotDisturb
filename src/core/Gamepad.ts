import type { GamepadConfig, PadButton, PadContext } from './configSchemas';
import type { Input } from './Input';

// 게임패드 조작. 터치 조작처럼 상황마다 버튼을 키로 옮겨 Input에 흘려보낸다 (data/gamepad.json).
// 전체 화면 메뉴(타이틀·일시정지·설정·하루 시작·밤 정산)에서는 onMenu로 초점을 옮긴다.

/** 표준 배치(Standard Gamepad)의 버튼 번호 */
const INDEX: Record<PadButton, number> = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };
const BUTTONS = Object.keys(INDEX) as PadButton[];

export type PadStyle = 'xbox' | 'playstation';
export type MenuCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

const LABELS: Record<PadStyle, Record<PadButton, string>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', back: 'View', start: 'Menu', l3: 'L3', r3: 'R3', up: '✚↑', down: '✚↓', left: '✚←', right: '✚→' },
  playstation: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', back: 'Create', start: 'Options', l3: 'L3', r3: 'R3', up: '✚↑', down: '✚↓', left: '✚←', right: '✚→' },
};

/** 게임이 처한 상황 → 패드 배치 (메뉴면 null: 초점 이동) */
export interface PadSituation {
  menuOpen: boolean;
  mapOpen: boolean;
  phoneOpen: boolean;
  qte: boolean;
  /** GameSession.mode.kind */
  mode: string;
}

export function padContext(s: PadSituation): PadContext | null {
  if (s.menuOpen) return null;
  if (s.mapOpen) return 'map';
  if (s.qte) return 'qte';
  switch (s.mode) {
    case 'dialogue':
    case 'speech':
    case 'work':
    case 'piano':
    case 'seated':
      return s.mode;
    case 'shop':
    case 'metroMenu':
      return 'list';
    case 'priceTag':
      return 'peek';
    case 'free':
      return s.phoneOpen ? 'phone' : 'free';
    default:
      return s.phoneOpen ? 'phone' : 'wait';
  }
}

/** 이 상황에서 키 코드를 내는 버튼 (전화가 울리면 십자키가 먼저 전화를 맡는다) */
export function padButtonFor(cfg: GamepadConfig, ctx: PadContext | null, ringing: boolean, code: string): PadButton | null {
  if (!ctx) return null;
  const layers = [cfg.contexts.always, ...(ringing ? [cfg.contexts.call] : []), cfg.contexts[ctx]];
  for (const layer of layers) for (const b of BUTTONS) if (layer?.[b] === code) return b;
  return null;
}

export class GamepadInput {
  /** 마지막으로 만진 장치가 패드인지 (안내 문구의 버튼 이름) */
  active = false;
  style: PadStyle = 'xbox';
  onMenu: ((cmd: MenuCommand) => void) | null = null;
  /** 쓰던 패드가 빠졌을 때 (게임을 잠시 멈춘다) */
  onDisconnect: (() => void) | null = null;
  private readonly held = new Map<PadButton, string>();
  private readonly prev = new Set<PadButton>();
  private menuDir: MenuCommand | null = null;
  private menuTimer = 0;
  private lastIndex: number | null = null;
  private ownsStick = false;

  constructor(
    private readonly cfg: GamepadConfig,
    private readonly input: Input,
  ) {
    const other = () => (this.active = false);
    window.addEventListener('keydown', other);
    window.addEventListener('pointerdown', other);
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index !== this.lastIndex) return;
      this.release();
      this.lastIndex = null;
      if (this.active) this.onDisconnect?.();
      this.active = false;
    });
  }

  label(b: PadButton): string {
    return LABELS[this.style][b];
  }

  /** 렌더 프레임마다, 입력을 읽기 전에 */
  poll(dt: number, ctx: PadContext | null, ringing: boolean): void {
    const pad = this.pick();
    if (!pad) return;
    const dz = this.cfg.deadzone;
    const axis = (i: number) => {
      const v = pad.axes[i] ?? 0;
      return Math.abs(v) < dz ? 0 : (v - Math.sign(v) * dz) / (1 - dz);
    };
    const move = { x: axis(0), y: axis(1) };
    const look = { x: axis(2), y: axis(3) };
    const now = new Set<PadButton>(BUTTONS.filter((b) => (pad.buttons[INDEX[b]]?.value ?? 0) > 0.4));
    const touched = now.size > 0 || move.x !== 0 || move.y !== 0 || look.x !== 0 || look.y !== 0;
    if (touched && !this.active) {
      this.active = true;
      this.style = /sony|dualsense|dualshock|054c|playstation/i.test(pad.id) ? 'playstation' : 'xbox';
    }
    if (this.active) this.lastIndex = pad.index;

    if (ctx === null) {
      this.release();
      this.updateMenu(dt, now, move);
    } else {
      this.menuDir = null;
      const len = Math.hypot(move.x, move.y);
      if (len > 0) {
        this.input.stick = len > this.cfg.runAt ? { x: move.x / Math.max(len, 1), y: move.y / Math.max(len, 1) } : { x: move.x, y: move.y };
        this.ownsStick = true;
      } else this.releaseStick();
      this.input.look = look.x !== 0 || look.y !== 0 ? Math.atan2(look.y, look.x) : null;
      const layers = [this.cfg.contexts.always, ...(ringing ? [this.cfg.contexts.call] : []), this.cfg.contexts[ctx]];
      for (const b of BUTTONS) {
        const was = this.held.get(b);
        const code = layers.map((l) => l?.[b]).find((c) => c !== undefined);
        // 누르고 있는 동안 상황이 바뀌면(대화가 끝나는 등) 새 상황의 버튼으로 새로 누른 것으로 치지 않는다
        if (now.has(b) && !this.prev.has(b) && code) {
          this.held.set(b, code);
          this.input.virtualDown(code);
        } else if (was !== undefined && (!now.has(b) || was !== code)) this.drop(b);
      }
    }
    this.prev.clear();
    for (const b of now) this.prev.add(b);
  }

  rumble(durationMs: number, strong: number, weak: number): void {
    if (!this.active || this.lastIndex === null) return;
    const pad = navigator.getGamepads?.()[this.lastIndex];
    pad?.vibrationActuator?.playEffect('dual-rumble', { duration: durationMs, strongMagnitude: strong, weakMagnitude: weak }).catch(() => undefined);
  }

  /** 지금 만지는 패드를 고른다 (여러 개가 꽂혀 있으면 마지막에 쓴 것) */
  private pick(): Gamepad | null {
    const pads = (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
    const busy = pads.find((p) => p.buttons.some((b) => b.value > 0.4) || p.axes.some((a) => Math.abs(a) > 0.5));
    return busy ?? pads.find((p) => p.index === this.lastIndex) ?? pads[0] ?? null;
  }

  private updateMenu(dt: number, now: Set<PadButton>, move: { x: number; y: number }): void {
    const fresh = (b: PadButton) => now.has(b) && !this.prev.has(b);
    if (fresh('a')) this.onMenu?.('confirm');
    if (fresh('b') || fresh('start')) this.onMenu?.('back');
    const dir: MenuCommand | null =
      now.has('up') || move.y < -0.5 ? 'up' : now.has('down') || move.y > 0.5 ? 'down' : now.has('left') || move.x < -0.5 ? 'left' : now.has('right') || move.x > 0.5 ? 'right' : null;
    if (dir !== this.menuDir) {
      this.menuDir = dir;
      this.menuTimer = this.cfg.menuRepeat.firstSec;
      if (dir) this.onMenu?.(dir);
    } else if (dir && (this.menuTimer -= dt) <= 0) {
      this.menuTimer = this.cfg.menuRepeat.nextSec;
      this.onMenu?.(dir);
    }
  }

  private drop(b: PadButton): void {
    const code = this.held.get(b);
    this.held.delete(b);
    // 같은 키를 내는 다른 버튼을 아직 누르고 있으면 그대로 둔다
    if (code && ![...this.held.values()].includes(code)) this.input.virtualUp(code);
  }

  private release(): void {
    for (const b of [...this.held.keys()]) this.drop(b);
    this.releaseStick();
    this.input.look = null;
  }

  private releaseStick(): void {
    if (this.ownsStick) this.input.stick = null;
    this.ownsStick = false;
  }
}

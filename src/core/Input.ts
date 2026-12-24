import type { InputAction, InputConfig } from './configSchemas';
import { withOverrides, type KeyOverrides } from './keys';

/**
 * 키보드·마우스 입력 상태. 액션 이름으로 조회하며 키 매핑은 data/input.json에서 온다.
 * 키보드는 플레이어가 바꾼 키(bindings)로, 터치 버튼·게임패드가 흉내 내는 키(virtual)는 언제나 기본 키(defaults)로 읽는다.
 */
export class Input {
  private readonly down = new Set<string>();
  private readonly pressedThisFrame = new Set<string>();
  private readonly virtual = new Set<string>();
  private readonly virtualPressed = new Set<string>();
  /** 지금 키 매핑 (바꾼 키 반영) */
  bindings: InputConfig;
  /** 게임패드 오른쪽 스틱으로 바라보는 방향 (라디안, 없으면 null) */
  look: number | null = null;
  /** 키 바꾸기: 다음에 누르는 키를 게임 대신 여기로 */
  capture: ((code: string) => void) | null = null;
  /** 화면 좌표 마우스 위치 (CSS px) */
  mouse: { x: number; y: number } | null = null;
  /** 터치 가상 조이스틱 (-1~1, 없으면 null) */
  stick: { x: number; y: number } | null = null;
  private mouseIdle = 0;

  constructor(private readonly defaults: InputConfig, overrides: KeyOverrides = {}) {
    this.bindings = withOverrides(defaults, overrides);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
  }

  setOverrides(overrides: KeyOverrides): void {
    this.bindings = withOverrides(this.defaults, overrides);
    this.down.clear();
  }

  isDown(action: InputAction): boolean {
    return this.bindings[action].some((code) => this.down.has(code)) || this.defaults[action].some((code) => this.virtual.has(code));
  }

  /** 이번 프레임에 새로 눌렸는지 (endFrame 호출 전까지 유지) */
  wasPressed(action: InputAction): boolean {
    return this.bindings[action].some((code) => this.pressedThisFrame.has(code)) || this.defaults[action].some((code) => this.virtualPressed.has(code));
  }

  codePressed(code: string): boolean {
    return this.pressedThisFrame.has(code) || this.virtualPressed.has(code);
  }

  /** 마우스를 최근에 움직였는지 (가만히 두면 이동 방향을 바라본다) */
  get mouseActive(): boolean {
    return this.mouse !== null && this.mouseIdle < 2.5;
  }

  /** 터치 버튼·게임패드: 기본 키를 누른 것처럼 (TouchControls, GamepadInput) */
  virtualDown(code: string): void {
    if (!this.virtual.has(code)) this.virtualPressed.add(code);
    this.virtual.add(code);
  }

  virtualUp(code: string): void {
    this.virtual.delete(code);
  }

  /** 화면 버튼을 한 번 누른 것처럼 */
  virtualTap(code: string): void {
    this.virtualDown(code);
    setTimeout(() => this.virtualUp(code), 80);
  }

  endFrame(dt: number): void {
    this.pressedThisFrame.clear();
    this.virtualPressed.clear();
    this.mouseIdle += dt;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.capture) {
      e.preventDefault();
      if (!e.repeat) this.capture(e.code);
      return;
    }
    // Esc는 설정의 슬라이더를 만지고 있어도 통한다 (뒤로 가기)
    if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) && e.code !== 'Escape') return;
    const overlayOpen = Boolean(document.querySelector('[data-menu][data-open="1"]'));
    if (overlayOpen && e.code === 'Tab') return;
    if (
      e.target instanceof HTMLButtonElement &&
      e.target.closest('[data-menu]') &&
      (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')
    ) {
      return;
    }
    if (!e.repeat) this.pressedThisFrame.add(e.code);
    this.down.add(e.code);
    // Tab·Space·F1 등 브라우저 기본 동작과 겹치는 키는 막는다 (F11 전체 화면은 그대로 둔다)
    if (e.code === 'Tab' || e.code === 'Space' || e.code === 'Backspace' || e.code.startsWith('Arrow') || /^F([1-9]|10|12)$/.test(e.code)) e.preventDefault();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.down.clear();
    this.virtual.clear();
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    this.mouse = { x: e.clientX, y: e.clientY };
    this.mouseIdle = 0;
  };
}

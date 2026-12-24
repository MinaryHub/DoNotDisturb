import type { GameConfig } from '../../core/config';
import { t } from '../../core/config';
import type { InputAction, PadButton } from '../../core/configSchemas';
import type { GamepadInput } from '../../core/Gamepad';
import type { Input } from '../../core/Input';
import { REBINDABLE, canBind, keyName, rebind } from '../../core/keys';
import type { Settings } from '../Settings';
import { el } from './dom';
import { focusFirst, setOpen } from './MenuNav';

// 설정: 탭(게임·화면·소리·조작·접근성). 타이틀·일시정지·게임 중 [O] 어디서든 같은 창이 열린다.

type TabId = 'game' | 'display' | 'audio' | 'controls' | 'access';
const TABS: readonly TabId[] = ['game', 'display', 'audio', 'controls', 'access'];

type SliderKey = 'distortion' | 'master' | 'music' | 'effects' | 'heartbeat' | 'tinnitus';
type ToggleKey = 'shake' | 'chromatic' | 'flash' | 'visualCues' | 'stressGauge' | 'symptomGauge' | 'controlsHint' | 'softGlow' | 'autoPause' | 'vibration';

/** 데스크톱 앱·브라우저가 다르게 처리하는 전체 화면 */
export interface FullscreenControl {
  available: boolean;
  isOn(): boolean;
  toggle(): void | Promise<void>;
}

export class OptionsMenu {
  /** 언어가 바뀌어 다시 불러와야 할 때 */
  onLanguage: ((lang: 'ko' | 'en') => void) | null = null;
  private readonly root = el('div', 'options', document.body);
  private readonly tabsEl: HTMLElement;
  private readonly body: HTMLElement;
  private readonly note: HTMLElement;
  private tab: TabId = 'game';
  private waitingKey: InputAction | null = null;
  private back: Element | null = null;

  constructor(
    private readonly cfg: GameConfig,
    private readonly settings: Settings,
    private readonly input: Input,
    private readonly pad: GamepadInput,
    private readonly fullscreen: FullscreenControl,
    private readonly onChange: (s: Settings) => void,
  ) {
    this.root.dataset['menu'] = '';
    this.root.dataset['level'] = '5';
    this.root.addEventListener('menuback', () => this.close());
    const box = el('div', 'options__box', this.root);
    const head = el('div', 'options__head', box);
    el('h2', 'options__title', head, this.tx('options.title'));
    const x = el('button', 'options__x', head, '✕');
    x.type = 'button';
    x.setAttribute('aria-label', this.tx('menu.close'));
    x.addEventListener('click', () => this.close());
    const main = el('div', 'options__main', box);
    this.tabsEl = el('div', 'options__tabs', main);
    this.body = el('div', 'options__body', main);
    this.body.dataset['scroll'] = '';
    this.note = el('p', 'options__note', box);
    for (const id of TABS) {
      const b = el('button', 'options__tab', this.tabsEl, this.tx(`options.tab.${id}`));
      b.type = 'button';
      b.dataset['tab'] = id;
      b.addEventListener('click', () => this.select(id));
    }
    this.body.addEventListener('focusin', (e) => this.describe((e.target as HTMLElement).dataset['desc']));
    document.addEventListener('fullscreenchange', () => this.open && this.render());
  }

  get open(): boolean {
    return this.root.dataset['open'] === '1';
  }

  show(tab?: TabId): void {
    if (tab) this.tab = tab;
    this.back = document.activeElement;
    this.render();
    setOpen(this.root, true);
    focusFirst(this.root);
  }

  /** 밖에서 설정값이 바뀌었을 때 */
  refresh(): void {
    if (this.open) this.render();
  }

  close(): void {
    this.stopWaiting();
    setOpen(this.root, false);
    if (this.back instanceof HTMLElement && this.back.isConnected) this.back.focus({ preventScroll: true });
    this.back = null;
  }

  private tx(key: string): string {
    return t(this.cfg.text, key);
  }

  private select(tab: TabId): void {
    this.stopWaiting();
    this.tab = tab;
    this.body.scrollTop = 0;
    this.render();
  }

  private describe(key: string | undefined): void {
    this.note.textContent = key ? this.tx(key) : '';
  }

  private changed(): void {
    this.onChange(this.settings);
  }

  private render(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset['id'];
    for (const b of this.tabsEl.children as HTMLCollectionOf<HTMLElement>) {
      const on = b.dataset['tab'] === this.tab;
      b.classList.toggle('is-on', on);
      if (on) b.dataset['autofocus'] = '';
      else delete b.dataset['autofocus'];
    }
    this.body.replaceChildren();
    this.describe(undefined);
    switch (this.tab) {
      case 'game':
        this.choice('lang', [['ko', '한국어'], ['en', 'English']], this.settings.lang, (v) => {
          this.settings.lang = v;
          this.changed();
          this.onLanguage?.(v);
        });
        this.toggle('autoPause');
        this.toggle('controlsHint');
        this.toggle('stressGauge');
        this.toggle('symptomGauge');
        break;
      case 'display':
        if (this.fullscreen.available) this.switchRow('fullscreen', this.fullscreen.isOn(), () => void Promise.resolve(this.fullscreen.toggle()).then(() => this.render()));
        this.choice('view', [['3d', this.tx('options.view.3d')], ['25d', this.tx('options.view.25d')], ['2d', this.tx('options.view.2d')]], this.settings.view3d ? '3d' : this.settings.view25d ? '25d' : '2d', (v) => {
          this.settings.view3d = v === '3d';
          this.settings.view25d = v !== '2d';
          this.changed();
        });
        this.choice('quality', [['low', this.tx('options.quality.low')], ['medium', this.tx('options.quality.medium')], ['high', this.tx('options.quality.high')]], this.settings.quality, (v) => {
          this.settings.quality = v;
          this.changed();
        });
        this.toggle('softGlow');
        break;
      case 'audio':
        this.slider('master');
        this.slider('music');
        this.slider('effects');
        this.slider('heartbeat');
        this.slider('tinnitus');
        break;
      case 'controls':
        this.controls();
        break;
      case 'access':
        el('p', 'options__warn', this.body, this.tx('screen.photosensitive'));
        this.slider('distortion');
        this.toggle('shake');
        this.toggle('chromatic');
        this.toggle('flash');
        this.toggle('visualCues');
        this.choice('uiScale', [['0.9', this.tx('options.uiScale.small')], ['1', this.tx('options.uiScale.normal')], ['1.15', this.tx('options.uiScale.large')], ['1.3', this.tx('options.uiScale.huge')]], String(this.settings.uiScale), (v) => {
          this.settings.uiScale = Number(v);
          this.changed();
        });
        break;
    }
    if (focused) this.root.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
  }

  // ───────────────────────── 줄 ─────────────────────────

  private row<K extends 'button' | 'label'>(tag: K, id: string, label: string): HTMLElementTagNameMap[K] {
    const r = el(tag, 'opt', this.body);
    el('span', 'opt__label', r, label);
    if (r instanceof HTMLButtonElement) {
      r.type = 'button';
      this.tagRow(r, id);
    }
    return r;
  }

  private tagRow(e: HTMLElement, id: string): void {
    e.dataset['id'] = id;
    const desc = `options.${id}.desc`;
    if (this.cfg.text[desc] !== undefined) e.dataset['desc'] = desc;
  }

  private slider(key: SliderKey): void {
    const r = this.row('label', key, this.tx(`options.${key}`));
    const input = el('input', 'opt__range', r);
    const value = el('span', 'opt__value', r);
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.05';
    input.value = String(this.settings[key]);
    input.dataset['adjust'] = '';
    this.tagRow(input, key);
    const paint = () => {
      const pct = Math.round(Number(input.value) * 100);
      input.style.setProperty('--v', `${pct}%`);
      value.textContent = pct === 0 ? this.tx('options.off') : String(pct);
    };
    paint();
    input.addEventListener('input', () => {
      this.settings[key] = Number(input.value);
      paint();
      this.changed();
    });
    input.addEventListener('adjust', (e) => {
      if ((e as CustomEvent<number>).detail > 0) input.stepUp();
      else input.stepDown();
      input.dispatchEvent(new Event('input'));
    });
  }

  private toggle(key: ToggleKey): void {
    this.switchRow(key, this.settings[key], () => {
      this.settings[key] = !this.settings[key];
      this.changed();
      this.render();
    });
  }

  private switchRow(id: string, on: boolean, flip: () => void): void {
    const r = this.row('button', id, this.tx(`options.${id}`));
    r.setAttribute('role', 'switch');
    r.setAttribute('aria-checked', String(on));
    r.dataset['adjust'] = '';
    el('span', 'opt__value', r, this.tx(on ? 'options.on' : 'options.off'));
    el('span', `opt__switch${on ? ' is-on' : ''}`, r);
    r.addEventListener('click', flip);
    r.addEventListener('adjust', flip);
  }

  private choice<V extends string>(id: string, options: readonly (readonly [V, string])[], value: V, set: (v: V) => void): void {
    const r = this.row('button', id, this.tx(`options.${id}`));
    r.dataset['adjust'] = '';
    const i = Math.max(0, options.findIndex(([v]) => v === value));
    const box = el('span', 'opt__choice', r);
    el('i', '', box, '‹');
    el('b', '', box, options[i]![1]);
    el('i', '', box, '›');
    const dots = el('span', 'opt__dots', box);
    for (let k = 0; k < options.length; k++) el('i', k === i ? 'is-on' : '', dots);
    const move = (d: number) => {
      set(options[(i + d + options.length) % options.length]![0]);
      this.render();
    };
    r.addEventListener('click', () => move(1));
    r.addEventListener('adjust', (e) => move((e as CustomEvent<number>).detail));
  }

  private controls(): void {
    const b = this.input.bindings;
    el('h3', 'options__group', this.body, this.tx('options.keyboard'));
    for (const a of REBINDABLE) {
      const r = this.row('button', `key.${a}`, this.tx(`ctl.${a}`));
      const waiting = this.waitingKey === a;
      const keys = el('span', `opt__keys${waiting ? ' is-waiting' : ''}`, r);
      if (waiting) keys.textContent = this.tx('options.pressKey');
      else for (const code of b[a].slice(0, 2)) if (!(code === 'ShiftRight')) el('kbd', '', keys, keyName(code));
      r.addEventListener('click', () => this.waitForKey(a));
    }
    const reset = this.row('button', 'keysReset', this.tx('options.keysReset'));
    reset.classList.add('opt--action');
    reset.disabled = Object.keys(this.settings.keys).length === 0;
    reset.addEventListener('click', () => {
      this.settings.keys = {};
      this.applyKeys();
    });
    el('p', 'options__fixed', this.body, this.tx('options.fixedKeys'));

    el('h3', 'options__group', this.body, this.tx('options.gamepad'));
    this.toggle('vibration');
    const layout = this.cfg.gamepad.contexts.free;
    const list = el('div', 'options__pad', this.body);
    const line = (button: string, label: string) => {
      const li = el('div', 'options__padrow', list);
      el('kbd', 'pad', li, button);
      el('span', '', li, label);
    };
    line('L', this.tx('ctl.pad.move'));
    line('R', this.tx('ctl.pad.look'));
    for (const [button, code] of Object.entries(layout) as [PadButton, string][]) {
      if (button === 'l3') continue;
      line(this.pad.label(button), this.tx(this.padActionKey(code)));
    }
    line(this.pad.label('start'), this.tx('ctl.pause'));
  }

  /** 패드 버튼이 흉내 내는 키 → 동작 이름 */
  private padActionKey(code: string): string {
    if (code.startsWith('#')) return `ctl.${code.slice(1)}`;
    const action = REBINDABLE.find((a) => this.cfg.input[a].includes(code));
    return action ? `ctl.${action}` : `ctl.${code}`;
  }

  // ───────────────────────── 키 바꾸기 ─────────────────────────

  private waitForKey(a: InputAction): void {
    this.waitingKey = a;
    this.render();
    this.input.capture = (code) => {
      if (code !== 'Escape' && !canBind(code)) {
        this.note.textContent = this.tx('options.keyReserved');
        return;
      }
      if (code !== 'Escape') this.settings.keys = rebind(this.cfg.input, this.settings.keys, a, code);
      this.stopWaiting();
      this.applyKeys();
    };
  }

  private applyKeys(): void {
    this.input.setOverrides(this.settings.keys);
    this.changed();
    this.render();
  }

  private stopWaiting(): void {
    this.waitingKey = null;
    this.input.capture = null;
  }
}

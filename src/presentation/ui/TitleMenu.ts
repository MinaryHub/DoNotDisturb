import type { GameConfig } from '../../core/config';
import { t } from '../../core/config';
import { el, escapeHtml } from './dom';
import { focusFirst, setOpen } from './MenuNav';

export type TitleAction = { kind: 'continue' } | { kind: 'new'; difficulty: string } | { kind: 'vacation' } | { kind: 'options' } | { kind: 'quit' };

type View = 'main' | 'new' | 'credits';

/** 타이틀: 살아 있는 도시(TitleScene) 위의 메뉴. 새로 시작은 '나는 이만큼 지친다'를 먼저 고른다 */
export class TitleMenu {
  onAction: ((a: TitleAction) => void) | null = null;
  private readonly root = el('div', 'title', document.body);
  private readonly dimEl = el('div', 'title__dim', this.root);
  private readonly panel = el('div', 'title__panel', this.root);
  private view: View = 'main';
  private continueDay: string | null = null;
  private difficulty = 'normal';

  constructor(
    private readonly cfg: GameConfig,
    private readonly version: string,
    private readonly canQuit: boolean,
  ) {
    this.root.dataset['menu'] = '';
    this.root.dataset['level'] = '1';
    this.root.addEventListener('menuback', () => this.view !== 'main' && this.go('main'));
    this.panel.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button');
      if (!b) return;
      const go = b.dataset['go'] as View | undefined;
      if (go) return this.go(go);
      const diff = b.dataset['difficulty'];
      if (diff) return this.onAction?.({ kind: 'new', difficulty: diff });
      const kind = b.dataset['kind'] as 'continue' | 'vacation' | 'options' | 'quit' | undefined;
      if (kind) this.onAction?.({ kind });
    });
  }

  get open(): boolean {
    return this.root.dataset['open'] === '1';
  }

  /** continueDay: 이어할 하루의 이름 (저장이 없으면 null) */
  show(continueDay: string | null, difficulty: string): void {
    this.continueDay = continueDay;
    this.difficulty = difficulty;
    setOpen(this.root, true);
    this.go('main');
  }

  hide(): void {
    setOpen(this.root, false);
  }

  /** 장면이 바뀌는 동안의 어둠 */
  setDim(k: number): void {
    this.dimEl.style.opacity = k.toFixed(3);
  }

  private tx(key: string, vars?: Record<string, string | number>): string {
    return t(this.cfg.text, key, vars);
  }

  private go(view: View): void {
    const from = this.view;
    this.view = view;
    this.root.dataset['view'] = view;
    this.panel.innerHTML = view === 'main' ? this.mainHtml() : view === 'new' ? this.newHtml() : this.creditsHtml();
    focusFirst(this.root);
    if (view === 'main' && from !== 'main') this.panel.querySelector<HTMLElement>(`[data-go="${from}"]`)?.focus({ preventScroll: true });
  }

  private mainHtml(): string {
    const e = (k: string, v?: Record<string, string | number>) => escapeHtml(this.tx(k, v));
    const item = (attrs: string, label: string, sub = '', first = false) => `<button type="button" class="mbtn mbtn--title" ${attrs}${first ? ' data-autofocus' : ''}><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</button>`;
    const cont = this.continueDay;
    return `<div class="title__logo"><span class="title__moon" aria-hidden="true"></span><h1>${e('screen.title')}</h1><p>${e('screen.subtitle')}</p></div>
      <nav class="title__menu">
        ${cont ? item('data-kind="continue"', e('title.continue'), escapeHtml(cont), true) : ''}
        ${item('data-go="new"', e(cont ? 'title.new' : 'title.start'), '', !cont)}
        ${this.cfg.vacationDay ? item('data-kind="vacation"', e('title.vacation'), e('title.vacation.sub')) : ''}
        ${item('data-kind="options"', e('title.options'))}
        ${item('data-go="credits"', e('title.credits'))}
        ${this.canQuit ? item('data-kind="quit"', e('title.quit')) : ''}
      </nav>
      <p class="title__warn">${e('title.photosensitive')}</p>
      <p class="title__version">v${escapeHtml(this.version)}</p>`;
  }

  private newHtml(): string {
    const cards = this.cfg.balance.difficulty
      .map(
        (d) =>
          `<button type="button" class="title__card" data-difficulty="${d.id}"${d.id === this.difficulty ? ' data-autofocus' : ''}><b>${escapeHtml(this.tx(d.nameKey))}</b><span>${escapeHtml(this.tx(d.descKey))}</span></button>`,
      )
      .join('');
    return `<h2 class="title__heading">${escapeHtml(this.tx('title.new.heading'))}</h2>
      <p class="title__lead">${escapeHtml(this.tx('title.new.lead'))}</p>
      <div class="title__cards">${cards}</div>
      ${this.continueDay ? `<p class="title__caution">${escapeHtml(this.tx('title.new.caution'))}</p>` : ''}
      <button type="button" class="mbtn mbtn--line" data-go="main">${escapeHtml(this.tx('menu.back'))}</button>`;
  }

  private creditsHtml(): string {
    const c = this.cfg.credits;
    const sections = c.sections
      .map((s) => `<section><h3>${escapeHtml(this.tx(s.titleKey))}</h3>${s.lines.map((l) => `<p>${escapeHtml(typeof l === 'string' ? l : this.tx(l.key))}</p>`).join('')}</section>`)
      .join('');
    return `<h2 class="title__heading">${escapeHtml(this.tx('title.credits'))}</h2>
      <div class="title__credits" data-scroll>${sections}<p class="title__closing">${escapeHtml(this.tx(c.closingKey))}</p></div>
      <button type="button" class="mbtn mbtn--line" data-go="main" data-autofocus>${escapeHtml(this.tx('menu.back'))}</button>`;
  }
}

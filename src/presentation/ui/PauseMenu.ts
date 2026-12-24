import type { GameConfig } from '../../core/config';
import { t } from '../../core/config';
import type { GameSession } from '../../gameplay/GameSession';
import { el, escapeHtml, show } from './dom';
import { focusFirst, setOpen } from './MenuNav';

export type PauseAction = 'resume' | 'map' | 'controls' | 'options' | 'restartDay' | 'title' | 'quit';

/** 일시정지: 왼쪽에 메뉴, 오른쪽에 오늘의 쪽지 (할 일·이번 주의 조건·저장 안내) */
export class PauseMenu {
  onAction: ((a: PauseAction) => void) | null = null;
  private readonly root = el('div', 'pause', document.body);
  private readonly note: HTMLElement;
  private readonly buttons = new Map<PauseAction, HTMLButtonElement>();

  constructor(
    private readonly cfg: GameConfig,
    canQuit: boolean,
  ) {
    this.root.dataset['menu'] = '';
    this.root.dataset['level'] = '3';
    this.root.addEventListener('menuback', () => this.onAction?.('resume'));
    const box = el('div', 'pause__box', this.root);
    const left = el('div', 'pause__menu', box);
    el('h2', 'pause__title', left, this.tx('pause.heading'));
    const actions: PauseAction[] = ['resume', 'map', 'controls', 'options', 'restartDay', 'title', ...(canQuit ? (['quit'] as const) : [])];
    for (const a of actions) {
      const b = el('button', 'mbtn mbtn--line', left, this.tx(`pause.${a}`));
      b.type = 'button';
      if (a === 'resume') b.dataset['autofocus'] = '';
      b.addEventListener('click', () => this.onAction?.(a));
      this.buttons.set(a, b);
    }
    this.note = el('div', 'pause__note', box);
  }

  get open(): boolean {
    return this.root.dataset['open'] === '1';
  }

  show(s: GameSession): void {
    const free = s.mode.kind === 'free';
    show(this.buttons.get('map')!, free);
    show(this.buttons.get('restartDay')!, !s.vacation);
    const goals = s.objectives.list
      .filter((o) => o.done || o.missed || s.objectives.visible().includes(o))
      .map((o) => `<li class="${o.done ? 'is-done' : o.missed ? 'is-missed' : ''}">${escapeHtml(this.tx(o.def.textKey))}${o.def.mandatory ? ` <strong>${escapeHtml(this.tx('obj.mandatory'))}</strong>` : ''}${o.def.deadline && !o.done && !o.missed ? ` <em>${escapeHtml(this.tx('obj.deadline', { time: o.def.deadline }))}</em>` : ''}</li>`)
      .join('');
    const week = s.weekCondition ? `<p class="pause__week">${escapeHtml(this.tx(s.weekCondition.nameKey))} · ${escapeHtml(this.tx(s.difficulty.nameKey))}</p>` : '';
    this.note.innerHTML = `<p class="pause__when">${escapeHtml(this.tx(s.day.weekdayKey, { n: s.vacationDayCount }))} <b>${escapeHtml(s.clock.label)}</b></p>
      <h3>${escapeHtml(this.tx(s.day.titleKey))}</h3>
      <ul class="pause__goals">${goals}</ul>${week}
      <p class="pause__save">${escapeHtml(this.tx(s.vacation ? 'pause.save.vacation' : 'pause.save'))}</p>`;
    setOpen(this.root, true);
    focusFirst(this.root);
  }

  hide(): void {
    setOpen(this.root, false);
  }

  private tx(key: string, vars?: Record<string, string | number>): string {
    return t(this.cfg.text, key, vars);
  }
}

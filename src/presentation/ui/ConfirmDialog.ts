import { el, setText } from './dom';
import { focusFirst, setOpen } from './MenuNav';

/** 되돌리기 어려운 선택을 한 번 더 묻는 창 (처음부터, 오늘 다시, 타이틀로) */
export class ConfirmDialog {
  private readonly root = el('div', 'dialog', document.body);
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private readonly yes: HTMLButtonElement;
  private readonly no: HTMLButtonElement;
  private done: ((ok: boolean) => void) | null = null;
  private back: Element | null = null;

  constructor() {
    this.root.dataset['menu'] = '';
    this.root.dataset['level'] = '9';
    this.root.setAttribute('role', 'alertdialog');
    const box = el('div', 'dialog__box', this.root);
    this.title = el('h2', 'dialog__title', box);
    this.body = el('p', 'dialog__body', box);
    const row = el('div', 'dialog__row', box);
    this.no = el('button', 'mbtn', row);
    this.yes = el('button', 'mbtn mbtn--primary', row);
    // 실수로 누르지 않게 처음 초점은 '아니요'에
    this.no.dataset['autofocus'] = '';
    for (const b of [this.no, this.yes]) b.type = 'button';
    this.no.addEventListener('click', () => this.finish(false));
    this.yes.addEventListener('click', () => this.finish(true));
    this.root.addEventListener('menuback', () => this.finish(false));
  }

  get open(): boolean {
    return this.done !== null;
  }

  ask(text: { title: string; body: string; yes: string; no: string }): Promise<boolean> {
    this.finish(false);
    setText(this.title, text.title);
    setText(this.body, text.body);
    setText(this.yes, text.yes);
    setText(this.no, text.no);
    this.back = document.activeElement;
    setOpen(this.root, true);
    focusFirst(this.root);
    return new Promise((resolve) => (this.done = resolve));
  }

  finish(ok: boolean): void {
    const d = this.done;
    this.done = null;
    setOpen(this.root, false);
    if (this.back instanceof HTMLElement && this.back.isConnected) this.back.focus({ preventScroll: true });
    this.back = null;
    d?.(ok);
  }
}

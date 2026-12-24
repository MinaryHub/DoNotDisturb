import { el } from './dom';

/** 화면 전환의 막: 닫히고(어두워지고) → 그사이 장면을 바꾸고 → 열린다 */
export class Curtain {
  private readonly root = el('div', 'curtain', document.body);
  private busy = false;

  /** 막이 움직이는 동안 (그사이의 입력은 받지 않는다) */
  get moving(): boolean {
    return this.busy;
  }

  /** 앱을 켤 때: 첫 장면이 준비될 때까지 닫아 둔다 */
  close(): void {
    this.busy = true;
    this.root.style.setProperty('--curtain', '0s');
    this.root.classList.add('is-closed');
  }

  open(sec = 1.2): void {
    this.root.style.setProperty('--curtain', `${sec}s`);
    this.root.classList.remove('is-closed');
    this.busy = false;
  }

  async through(change: () => void | Promise<void>, sec = 0.45): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.root.style.setProperty('--curtain', `${sec}s`);
    this.root.classList.add('is-closed');
    await wait(sec * 1000);
    try {
      await change();
      // 새 장면의 첫 프레임이 그려진 뒤에 연다
      await wait(60);
    } finally {
      this.root.classList.remove('is-closed');
      this.busy = false;
    }
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

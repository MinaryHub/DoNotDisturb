import type { MenuCommand } from '../../core/Gamepad';

// 메뉴 초점 이동. 전체 화면 메뉴(타이틀·일시정지·설정·확인 창·하루 시작·밤 정산)는 모두 [data-menu] 요소이고,
// 열려 있으면 data-open="1", 겹치면 data-level이 큰 쪽이 위다. 키보드 방향키와 게임패드가 같은 길을 쓴다.
//   [data-autofocus]  처음 초점을 받을 버튼
//   [data-adjust]     왼쪽·오른쪽으로 값을 바꾸는 줄 ('adjust' 이벤트, detail = -1 | 1)
//   'menuback'        뒤로 (Esc·B). 메뉴 요소에 이벤트로 알린다

export type MenuSound = 'move' | 'confirm' | 'back' | 'adjust';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled)';

export class MenuNav {
  onSound: ((s: MenuSound) => void) | null = null;
  /** 키 바꾸기처럼 방향키를 메뉴가 먹으면 안 될 때 */
  suspended: () => boolean = () => false;

  constructor() {
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('[data-menu] button')) this.onSound?.('confirm');
    });
    // 마우스가 올라가면 초점도 그쪽으로 (키보드와 마우스가 서로 다른 줄을 밝히지 않게)
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const b = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-menu] button:not(:disabled)');
      if (!b || b === document.activeElement || !top()?.contains(b)) return;
      b.focus({ preventScroll: true });
      this.onSound?.('move');
    });
  }

  get open(): boolean {
    return top() !== null;
  }

  /** 메뉴가 처리했으면 true */
  command(cmd: MenuCommand): boolean {
    const menu = top();
    if (!menu) return false;
    if (cmd === 'back') {
      this.onSound?.('back');
      menu.dispatchEvent(new CustomEvent('menuback'));
      return true;
    }
    const items = focusables(menu);
    const cur = items.find((i) => i === document.activeElement) ?? null;
    if (cmd === 'confirm') {
      const target = cur ?? items.find((i) => i.dataset['autofocus'] !== undefined) ?? null;
      target?.click();
      return true;
    }
    if ((cmd === 'left' || cmd === 'right') && cur?.dataset['adjust'] !== undefined) {
      cur.dispatchEvent(new CustomEvent('adjust', { detail: cmd === 'left' ? -1 : 1 }));
      this.onSound?.('adjust');
      return true;
    }
    const next = cur ? (nearest(items, cur, cmd) ?? wrap(menu, items, cur, cmd)) : (items.find((i) => i.dataset['autofocus'] !== undefined) ?? items[0] ?? null);
    if (next) {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest' });
      this.onSound?.('move');
    } else if (cmd === 'up' || cmd === 'down') {
      // 더 갈 곳이 없으면 긴 화면(주간 리포트)을 넘긴다
      scrollerOf(menu)?.scrollBy({ top: cmd === 'up' ? -140 : 140, behavior: 'smooth' });
    }
    return true;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.suspended() || e.ctrlKey || e.metaKey || e.altKey) return;
    const cmd = KEYS[e.code];
    const menu = top();
    if (!cmd || !menu) return;
    // 슬라이더의 좌우는 브라우저 기본 동작(값 바꾸기)에 맡긴다
    if (e.target instanceof HTMLInputElement && (cmd === 'left' || cmd === 'right')) {
      if (e.code.startsWith('Arrow')) return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.command(cmd);
  };
}

const KEYS: Record<string, MenuCommand | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};

/** 가장 위에 열린 메뉴 */
export function top(): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const m of document.querySelectorAll<HTMLElement>('[data-menu][data-open="1"]')) {
    if (!best || Number(m.dataset['level'] ?? 0) >= Number(best.dataset['level'] ?? 0)) best = m;
  }
  return best;
}

export function focusFirst(menu: HTMLElement): void {
  const items = focusables(menu);
  (items.find((i) => i.dataset['autofocus'] !== undefined) ?? items[0])?.focus({ preventScroll: true });
}

function focusables(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.getClientRects().length > 0);
}

/** 그 방향으로 가장 가까운 항목. 세로로 끝까지 가면 반대쪽 끝으로 돈다 */
function nearest(items: HTMLElement[], cur: HTMLElement, dir: 'up' | 'down' | 'left' | 'right'): HTMLElement | null {
  const c = cur.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  const vertical = dir === 'up' || dir === 'down';
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;
  let best: HTMLElement | null = null;
  let bestCost = Infinity;
  for (const i of items) {
    if (i === cur) continue;
    const r = i.getBoundingClientRect();
    const along = vertical ? (sign > 0 ? r.top - c.bottom : c.top - r.bottom) : sign > 0 ? r.left - c.right : c.left - r.right;
    if (along < -4) continue;
    // 옆으로 겹쳐 있으면 어긋남이 없는 것으로 (넓은 버튼 아래의 좁은 버튼들)
    const lo = vertical ? Math.max(r.left, c.left) : Math.max(r.top, c.top);
    const hi = vertical ? Math.min(r.right, c.right) : Math.min(r.bottom, c.bottom);
    const off = hi > lo ? 0 : vertical ? Math.abs(r.left + r.width / 2 - cx) : Math.abs(r.top + r.height / 2 - cy);
    if (!vertical && off > 0) continue;
    const cost = along + off * 2 + (vertical ? Math.abs(r.left - c.left) * 0.01 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

/** 메뉴를 열고 닫는 표시. 닫을 때 안에 있던 초점은 풀어 준다 (남은 초점이 Enter를 먹지 않게) */
export function setOpen(menu: HTMLElement, open: boolean): void {
  if (menu.dataset['open'] === (open ? '1' : '0')) return;
  menu.dataset['open'] = open ? '1' : '0';
  if (!open && document.activeElement instanceof HTMLElement && menu.contains(document.activeElement)) document.activeElement.blur();
}

function scrollerOf(menu: HTMLElement): HTMLElement | undefined {
  return [menu, ...menu.querySelectorAll<HTMLElement>('[data-scroll]')].find((e) => e.scrollHeight > e.clientHeight + 4);
}

/** 맨 위에서 위로 가면 맨 아래로, 맨 아래에서 아래로 가면 맨 위로. 넘겨 읽는 긴 화면은 그대로 둔다 */
function wrap(menu: HTMLElement, items: HTMLElement[], cur: HTMLElement, cmd: MenuCommand): HTMLElement | null {
  if ((cmd !== 'up' && cmd !== 'down') || scrollerOf(menu)) return null;
  const x = cur.getBoundingClientRect().left;
  const far = items
    .filter((i) => i !== cur)
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .sort((a, b) => (cmd === 'up' ? b.r.top - a.r.top : a.r.top - b.r.top) || Math.abs(a.r.left - x) - Math.abs(b.r.left - x));
  return far[0]?.el ?? null;
}

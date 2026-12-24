import type { GameSession } from '../../gameplay/GameSession';

// 화면 아래 키 안내: 늘 같은 단축키 목록 대신, 지금 쓸모 있는 것만 (많아야 네 개).

export interface KeyHint {
  /** 기본 키 코드 (바꾼 키·패드 버튼은 보여 줄 때 바꿔 끼운다). 여러 개면 나란히 */
  codes: string[];
  textKey: string;
  /** 지금 바로 도움이 되는 것 (밝게) */
  hot?: boolean;
}

/** 처음 며칠은 기본 조작도 보여 준다 */
const BASIC_DAYS = 1;
const MAX = 4;

export function contextHints(s: GameSession): KeyHint[] {
  if (s.mode.kind !== 'free' || s.phoneOpen || s.qte || s.phone.ringing) return [];
  const p = s.player;
  const out: KeyHint[] = [];
  if (p.lockedSafe) return out;
  const snap = s.snapshot;
  // 몸의 신호가 먼저
  if (snap.flush > 0.35 && !p.cover) out.push({ codes: ['KeyC'], textKey: 'hint.cover', hot: true });
  if (snap.migraine > 0.35 && !p.eyesClosed) out.push({ codes: ['KeyX'], textKey: 'hint.eyes', hot: true });
  // 누가 다가온다
  if (!s.sanctuary && !p.biking) {
    const coming = s.activeNpcs().some((n) => n.type !== 'ally' && n.type !== 'pet' && !n.profile.nodOnly && (n.state === 'approach' || n.notice > 0.35) && Math.hypot(n.pos.x - p.pos.x, n.pos.y - p.pos.y) < 12);
    if (coming) {
      if (s.justPassTargetId) out.push({ codes: ['KeyG'], textKey: 'hint.justPass', hot: true });
      if (!p.phonePretend) out.push({ codes: ['KeyQ'], textKey: 'hint.phonePretend', hot: true });
      if (s.fakeCallCd <= 0 && s.fakeCallLeft <= 0) out.push({ codes: ['KeyB'], textKey: 'hint.fakeCall' });
    } else if (!p.earphones && s.crowdLevel > 0.35) out.push({ codes: ['KeyE'], textKey: 'hint.earphones', hot: true });
  }
  if (s.loudUnread() > 0) out.push({ codes: ['Tab'], textKey: 'hint.phone' });
  if (s.dayIndex < BASIC_DAYS || s.vacation) {
    if (!p.moving) out.push({ codes: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], textKey: 'hint.move' });
    else if (!p.running && !p.biking) out.push({ codes: ['ShiftLeft'], textKey: 'hint.run' });
    out.push({ codes: ['KeyM'], textKey: 'hint.map' });
  }
  return out.slice(0, MAX);
}

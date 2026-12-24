import { inputActions, type InputAction, type InputConfig } from './configSchemas';

// 키 이름 표시와 키 바꾸기 (DOM 없음, 테스트 가능).
// 문구 표에는 기본 키가 [F]처럼 적혀 있고, 바꾼 키나 게임패드 버튼이 있으면 보여 줄 때 바꿔 끼운다.

/** 바꾼 키: 동작 → 첫 번째 키 코드 (나머지 보조 키는 기본값 그대로) */
export type KeyOverrides = Partial<Record<InputAction, string>>;

/** 플레이어가 바꿀 수 있는 동작 (설정의 '조작' 탭 순서) */
export const REBINDABLE: readonly InputAction[] = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'sprint',
  'interact',
  'earphones',
  'phonePretend',
  'justPass',
  'fakeCall',
  'coverCheeks',
  'closeEyes',
  'mask',
  'phone',
  'map',
  'accept',
  'decline',
  'textInstead',
  'sos',
];

/** 메뉴·확인·아이템·대화에 고정으로 쓰는 키: 다른 동작에 줄 수 없다 */
const RESERVED = /^(Escape|Enter|NumpadEnter|Space|Backspace|Digit\d|Numpad\d|Arrow\w+|F\d+|Key[OPH]|Meta\w+|Alt\w+|ContextMenu)$/;

export function canBind(code: string): boolean {
  return code !== '' && !RESERVED.test(code);
}

/** 기본 키에 바꾼 키를 덮는다 */
export function withOverrides(defaults: InputConfig, over: KeyOverrides): InputConfig {
  const out = { ...defaults };
  for (const a of REBINDABLE) {
    const code = over[a];
    if (code && canBind(code)) out[a] = [code, ...defaults[a].slice(1).filter((c) => c !== code)];
  }
  return out;
}

/** 키 하나를 바꾼다. 이미 다른 동작이 쓰던 키면 두 동작의 키를 맞바꾼다 (쓸 수 없는 키면 그대로) */
export function rebind(defaults: InputConfig, over: KeyOverrides, action: InputAction, code: string): KeyOverrides {
  if (!canBind(code) || !REBINDABLE.includes(action)) return over;
  const now = withOverrides(defaults, over);
  const mine = now[action][0]!;
  if (mine === code) return over;
  const next: KeyOverrides = { ...over, [action]: code };
  for (const other of REBINDABLE) if (other !== action && now[other].includes(code)) next[other] = mine;
  for (const a of REBINDABLE) if (next[a] === defaults[a][0]) delete next[a];
  return next;
}

const NAMES: Record<string, string> = {
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  CapsLock: 'Caps',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

/** 키 코드 → 키보드에 적힌 이름 */
export function keyName(code: string): string {
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}

/** 문구 속 [ ] 안의 이름 → 기본 키 코드 */
const TOKENS: Record<string, string> = Object.fromEntries([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [c, `Key${c}`]),
  ...[...'0123456789'].map((c) => [c, `Digit${c}`]),
  ['Space', 'Space'],
  ['Enter', 'Enter'],
  ['Esc', 'Escape'],
  ['Tab', 'Tab'],
  ['Backspace', 'Backspace'],
  ['Shift', 'ShiftLeft'],
  ['↑', 'ArrowUp'],
  ['↓', 'ArrowDown'],
]);

/** 문구 표가 가리키는 기본 키가 '동작'의 키인 것들. 나머지([Q/E] 태도, [1] 끄덕 등)는 창마다 고정이라 키보드에서는 바뀌지 않는다 */
const ACTION_TOKENS: Record<string, InputAction> = {
  KeyF: 'interact',
  KeyT: 'sos',
  KeyY: 'accept',
  KeyN: 'decline',
  KeyU: 'textInstead',
  KeyG: 'justPass',
  KeyM: 'map',
  Tab: 'phone',
};

/** 키보드에서 이 기본 키가 지금 어떤 키인지 (바꾼 키 반영) */
export function boundCode(code: string, bindings: InputConfig): string {
  const a = ACTION_TOKENS[code];
  return a ? bindings[a][0]! : code;
}

/**
 * 문구 속 [F]·[Q/E]·[↑↓]·[F/Enter]를 지금 쓰는 장치의 이름으로 바꾼다.
 * label이 null을 돌려주면(패드에 없는 키) 원래 글자를 둔다. 묶음은 하나라도 패드 버튼이 있으면 있는 것만 남긴다
 */
export function relabel(text: string, label: (code: string) => string | null): string {
  if (!text.includes('[')) return text;
  return text.replace(/\[([A-Z0-9↑↓]|Space|Enter|Esc|Tab|Backspace|Shift|↑↓|[A-Z]\/[A-Z]|F\/Enter)\]/g, (whole, inner: string) => {
    const parts = inner === '↑↓' ? ['↑', '↓'] : inner.split('/');
    const names = parts.map((p) => label(TOKENS[p]!));
    const known = names.filter((n): n is string => n !== null);
    if (!known.length) return whole;
    return `[${[...new Set(known)].join(inner === '↑↓' ? '' : '/')}]`;
  });
}

/** 저장된 바꾼 키를 읽는다 (모르는 동작·쓸 수 없는 키는 버린다) */
export function cleanOverrides(raw: unknown): KeyOverrides {
  const out: KeyOverrides = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const a of inputActions) {
    const code = (raw as Record<string, unknown>)[a];
    if (REBINDABLE.includes(a) && typeof code === 'string' && canBind(code)) out[a] = code;
  }
  return out;
}

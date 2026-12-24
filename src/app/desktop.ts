import { storage } from '../core/storage';
import type { Platform } from './platform';

// 데스크톱 앱(Tauri, src-tauri/). 진행·설정을 저장 파일 하나에 적고, 창 전체 화면과 끝내기를 맡는다.
// 웹에서 쓰는 localStorage는 그대로 두고 파일을 그 위에 얹는다: 켤 때 파일 → localStorage, 바뀔 때마다 → 파일.

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

const PREFIX = 'dnd.';
const FULLSCREEN_KEY = 'dnd.fullscreen';
/** 이 창에서 저장 파일을 이미 읽었다 (언어를 바꿔 다시 불러올 때 옛 파일이 새 설정을 덮지 않게) */
const LOADED_KEY = 'dnd.saveLoaded';

export function tauriInvoke(): Invoke | null {
  const g = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__;
  return g?.core?.invoke ?? null;
}

/** 저장 파일의 모양: 읽을 수 없는 것은 빼고 돌려준다 */
export function parseSaveFile(text: string | null): Record<string, string> | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as { data?: unknown };
    if (!raw || typeof raw.data !== 'object' || raw.data === null) return null;
    return Object.fromEntries(Object.entries(raw.data).filter((e): e is [string, string] => e[0].startsWith(PREFIX) && typeof e[1] === 'string'));
  } catch {
    return null;
  }
}

export function saveFileText(data: Record<string, string>): string {
  return JSON.stringify({ version: 1, data }, null, 1);
}

/** 한 번에 하나씩, 밀리면 마지막 것만 적는다 */
export class LatestWriter {
  private next: string | null = null;
  private busy: Promise<void> | null = null;

  constructor(private readonly write: (text: string) => Promise<void>) {}

  push(text: string): void {
    this.next = text;
    this.busy ??= this.run();
  }

  /** 남은 것을 다 적을 때까지 */
  async flush(): Promise<void> {
    await this.busy;
  }

  private async run(): Promise<void> {
    while (this.next !== null) {
      const text = this.next;
      this.next = null;
      try {
        await this.write(text);
      } catch (e) {
        console.error('저장 파일을 쓰지 못했다', e);
      }
    }
    this.busy = null;
  }
}

function localKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
  } catch {
    return [];
  }
}

async function connectSaveFile(invoke: Invoke): Promise<LatestWriter> {
  const reloaded = sessionStorage.getItem(LOADED_KEY) === '1';
  const saved = reloaded ? null : parseSaveFile(await invoke<string | null>('read_save').catch(() => null));
  if (saved) {
    for (const k of localKeys()) if (!(k in saved)) storage.remove(k);
    for (const [k, v] of Object.entries(saved)) storage.set(k, v);
  }
  sessionStorage.setItem(LOADED_KEY, '1');

  const data: Record<string, string> = saved ?? {};
  if (!saved) for (const k of localKeys()) data[k] = storage.get(k) ?? '';
  const writer = new LatestWriter((text) => invoke<void>('write_save', { text }));
  storage.mirrorTo((key, value) => {
    if (value === null) delete data[key];
    else data[key] = value;
    writer.push(saveFileText(data));
  });
  // 다시 불러오기 직전의 변경까지 파일에 남긴다
  if (reloaded) writer.push(saveFileText(data));
  return writer;
}

/** 브라우저 단축키(새로고침·인쇄·찾기·뒤로)가 게임을 끊지 않게 */
function isBrowserShortcut(e: KeyboardEvent): boolean {
  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return true;
  if ((e.ctrlKey || e.metaKey) && /^Key[RPFGJUSD]$/.test(e.code)) return true;
  return e.code === 'F3' || e.code === 'F5' || e.code === 'F7';
}

export async function desktopPlatform(invoke: Invoke): Promise<Platform> {
  const writer = await connectSaveFile(invoke);

  let full = false;
  const sync = async () => {
    const now = await invoke<boolean>('is_fullscreen').catch(() => full);
    if (now === full) return;
    full = now;
    // 열려 있는 설정 창이 다시 그려지도록 브라우저와 같은 신호를 보낸다
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  const setFull = async (on: boolean) => {
    await invoke<void>('set_fullscreen', { on }).catch((e: unknown) => console.error('전체 화면을 바꾸지 못했다', e));
    full = on;
    storage.set(FULLSCREEN_KEY, on ? '1' : '0');
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  await sync();
  if (storage.get(FULLSCREEN_KEY) === '1' && !full) await setFull(true);
  window.addEventListener('resize', () => void sync());

  window.addEventListener(
    'keydown',
    (e) => {
      if (isBrowserShortcut(e)) e.preventDefault();
      if (e.repeat || !(e.code === 'F11' || (e.altKey && e.code === 'Enter'))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void setFull(!full);
    },
    { capture: true },
  );
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    desktop: true,
    fullscreen: { available: true, isOn: () => full, toggle: () => setFull(!full) },
    quit: () => void writer.flush().then(() => invoke<void>('quit')),
  };
}

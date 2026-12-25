import './fonts/fonts.css';
import './style.css';
import './menu.css';
import { App } from './app/App';
import { desktopPlatform, tauriInvoke } from './app/desktop';
import { browserPlatform } from './app/platform';
import type { GameConfig } from './core/config';
import { loadConfig } from './core/loadConfig';
import { storage } from './core/storage';
import { loadFonts } from './presentation/font';
import { loadSettings, saveSettings } from './presentation/Settings';
import { isTouchDevice } from './presentation/ui/TouchControls';
import { runSplash } from './presentation/ui/Splash';

// 진입점: 스플래시(언어) → 설정·데이터 로드 → App

/** 이 탭에서 스플래시를 이미 봤는지 (새로고침·언어를 바꿔 다시 불러올 때는 건너뛴다) */
const SPLASH_KEY = 'dnd.splashSeen';

function sessionFlag(key: string, set?: boolean): boolean {
  try {
    if (set) sessionStorage.setItem(key, '1');
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

const params = new URLSearchParams(location.search);
/** 이만큼 기다려도 글꼴이 오지 않으면 시스템 글꼴로 연다 */
const FONT_WAIT_MS = 5000;

/** 스플래시에서 언어를 고른 뒤 게임을 연다. 지금과 다른 언어를 고르면 그 언어로 다시 불러온다 */
async function start(): Promise<void> {
  const fonts = loadFonts(FONT_WAIT_MS);
  const invoke = tauriInvoke();
  const platform = invoke ? await desktopPlatform(invoke) : browserPlatform();
  if (!params.has('nosplash') && !sessionFlag(SPLASH_KEY)) {
    const settings = loadSettings();
    const langParam = params.get('lang');
    const current = langParam === 'ko' || langParam === 'en' ? langParam : settings.lang;
    const lang = await runSplash(current);
    sessionFlag(SPLASH_KEY, true);
    if (lang !== current) {
      settings.lang = lang;
      saveSettings(settings);
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      location.replace(url.toString());
      return;
    }
  }

  const settings = loadSettings();
  // ?lang=en|ko 가 설정보다 먼저
  const langParam = params.get('lang');
  if (langParam === 'ko' || langParam === 'en') settings.lang = langParam;
  document.documentElement.lang = settings.lang;
  // ?view=2d|25d|3d: 시점 비교용 (저장하지 않음)
  const view = params.get('view');
  if (view === '2d' || view === '25d' || view === '3d') {
    settings.view25d = view === '25d';
    settings.view3d = view === '3d';
  }
  // 터치 기기는 키보드 단축키 안내를 처음부터 끈다 (설정에서 다시 켤 수 있음)
  if (isTouchDevice() && !storage.get('dnd.touchInit')) {
    settings.controlsHint = false;
    saveSettings(settings);
    storage.set('dnd.touchInit', '1');
  }

  let cfg: GameConfig;
  try {
    cfg = loadConfig(settings.lang);
  } catch (e) {
    const pre = document.createElement('pre');
    pre.className = 'fatal';
    pre.textContent = String(e instanceof Error ? e.message : e);
    document.body.appendChild(pre);
    throw e;
  }
  await fonts;
  document.title = cfg.text['screen.title'] ?? document.title;
  const app = new App(cfg, settings, platform, document.getElementById('game') as HTMLCanvasElement, params);
  app.start();
  // 자동화 테스트·디버그용
  (window as unknown as { dnd: unknown }).dnd = app.hooks;
}

void start();

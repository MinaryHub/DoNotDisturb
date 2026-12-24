import { cleanOverrides, type KeyOverrides } from '../core/keys';
import { storage } from '../core/storage';

// 게임 설정과 접근성 (CLAUDE.md 7 접근성). 플레이하는 기기에만 저장한다.

export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  /** 왜곡 강도 배율 0~1 */
  distortion: number;
  shake: boolean;
  chromatic: boolean;
  flash: boolean;
  master: number;
  /** 음악 (안전지대·타이틀·배경 화음) */
  music: number;
  /** 바깥 소리와 효과음 */
  effects: number;
  heartbeat: number;
  tinnitus: number;
  /** 소리 큐의 시각 대체 표시 (파동·자막) */
  visualCues: boolean;
  /** 숫자 없는 스트레스 게이지 */
  stressGauge: boolean;
  /** 증상별(홍조·편두통·말더듬·진땀) 게이지 */
  symptomGauge: boolean;
  /** 화면 아래 단축키 안내 */
  controlsHint: boolean;
  /** 2.5D 시점 (아파트 층만) */
  view25d: boolean;
  /** 3D 시점 (Three.js). 켜져 있으면 2.5D보다 먼저 */
  view3d: boolean;
  /** 해상도·그림자 */
  quality: Quality;
  /** 글자·창 크기 배율 */
  uiScale: number;
  /** 창을 벗어나면 저절로 일시정지 */
  autoPause: boolean;
  /** 게임패드 진동 */
  vibration: boolean;
  /** 바꾼 키 */
  keys: KeyOverrides;
  /** 부드러운 빛: 화면 전체에 은은하게 번지는 빛과 들어 올린 어둠 (presentation.json soft) */
  softGlow: boolean;
  /** 화면 언어 (바꾸면 다시 불러온다) */
  lang: 'ko' | 'en';
}

export const DEFAULT_SETTINGS: Settings = {
  distortion: 1,
  shake: true,
  chromatic: true,
  flash: true,
  master: 0.8,
  music: 0.8,
  effects: 1,
  heartbeat: 1,
  tinnitus: 1,
  visualCues: true,
  stressGauge: true,
  symptomGauge: true,
  controlsHint: true,
  view25d: true,
  view3d: true,
  quality: 'high',
  uiScale: 1,
  autoPause: true,
  vibration: true,
  keys: {},
  softGlow: true,
  lang: typeof navigator !== 'undefined' && !navigator.language.startsWith('ko') ? 'en' : 'ko',
};

const KEY = 'dnd.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = storage.get(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings>;
      return { ...DEFAULT_SETTINGS, ...saved, keys: cleanOverrides(saved.keys) };
    }
  } catch {
    // 손상된 설정이면 기본값
  }
  return { ...DEFAULT_SETTINGS, keys: {} };
}

export function saveSettings(s: Settings): void {
  storage.set(KEY, JSON.stringify(s));
}

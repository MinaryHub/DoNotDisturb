import type { AudioEventsConfig, MusicScene } from '../../core/configSchemas';
import { parseTime } from '../../sim/DayCycle';

/** 지금 어떤 곡이 어울리는지 고르는 데 필요한 것 */
export interface MusicContext {
  /** title 또는 게임 모드 */
  screen: string;
  sanctuary: boolean;
  kind: string | undefined;
  layer: string;
  area: string | undefined;
  minutes: number;
}

/** 위에서부터 처음 맞는 장면의 곡. 맞는 것이 없으면 null (조용히) */
export function pickTrack(scenes: readonly MusicScene[], c: MusicContext): string | null {
  for (const s of scenes) {
    if (s.screen && !s.screen.includes(c.screen)) continue;
    if (s.sanctuary !== undefined && s.sanctuary !== c.sanctuary) continue;
    if (s.kind && s.kind !== c.kind) continue;
    if (s.layer && s.layer !== c.layer) continue;
    if (s.area && (!c.area || !s.area.includes(c.area))) continue;
    if (s.from && c.minutes < parseTime(s.from)) continue;
    if (s.to && c.minutes >= parseTime(s.to)) continue;
    return s.track;
  }
  return null;
}

/** 게임 이벤트에 붙은 소리. undefined = 정해진 소리가 없음, null = 일부러 조용히 */
export function soundFor(on: AudioEventsConfig['on'], event: string): string | null | undefined {
  for (const [pattern, sound] of on) {
    if (pattern.endsWith('*') ? event.startsWith(pattern.slice(0, -1)) : pattern === event) return sound;
  }
  return undefined;
}

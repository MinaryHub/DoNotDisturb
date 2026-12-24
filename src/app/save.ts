import { storage } from '../core/storage';
import type { SaveState } from '../gameplay/GameSession';

// 진행 저장: 하루가 시작될 때마다 그날 아침을 남긴다.
// 캠페인 구성(하루 목록)이 바뀌면 버전을 올려 이전 세이브를 버린다

export const SAVE_KEY = 'dnd.save.v3';
export const DIFFICULTY_KEY = 'dnd.difficulty';

export function readSave(days: number): SaveState | null {
  const raw = storage.get(SAVE_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as SaveState;
    // 손상된 저장이면 없는 것으로 (타이틀에서 처음부터 시작할 수 있게)
    return Number.isInteger(s.dayIndex) && s.dayIndex >= 0 && s.dayIndex < days ? s : null;
  } catch {
    return null;
  }
}

export function writeSave(s: SaveState | null): void {
  if (s) storage.set(SAVE_KEY, JSON.stringify(s));
  else storage.remove(SAVE_KEY);
}

import type { MusicLayer, MusicTrack } from '../../core/configSchemas';

// 악보 (data/music.json) → 마디마다 울릴 음. 순수 계산이라 소리를 내지 않고도 검사할 수 있다.
//   화음: "Dmaj9 | F#m7 | A7sus4 A" — 막대로 마디를 나누고, 한 마디에 여럿이면 똑같이 나눈다
//   가락: "F#5:2 E5:1 -:1" — 음:박. '-'는 쉼표

export interface NoteEvent {
  /** 마디 안의 박 */
  beat: number;
  midi: number;
  /** 길이 (박) */
  dur: number;
  /** 세기 0~1 */
  vel: number;
}

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const QUALITY: Record<string, readonly number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '13': [0, 4, 7, 10, 14, 21],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  m7b5: [0, 3, 6, 10],
  '7sus4': [0, 5, 7, 10],
  '9sus4': [0, 5, 7, 10, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
};

export interface Chord {
  /** 으뜸음 (0 = C) */
  root: number;
  /** 베이스 음 (슬래시 화음이면 다르다) */
  bass: number;
  intervals: readonly number[];
}

function pitchClass(name: string): number {
  const base = PC[name[0]!];
  if (base === undefined) throw new Error(`음 이름을 모른다: ${name}`);
  const acc = name[1];
  return (base + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + 12) % 12;
}

export function parseChord(text: string): Chord {
  const m = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(text);
  const intervals = m ? QUALITY[m[2]!] : undefined;
  if (!m || !intervals) throw new Error(`화음을 읽을 수 없다: ${text}`);
  const root = pitchClass(m[1]!);
  return { root, bass: m[3] ? pitchClass(m[3]) : root, intervals };
}

/** "F#5" → 78 */
export function parseNote(text: string): number {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(text);
  if (!m) throw new Error(`음을 읽을 수 없다: ${text}`);
  return pitchClass(m[1]!) + (Number(m[2]) + 1) * 12;
}

export const midiHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** 마디마다의 화음 */
export function chordsOf(track: MusicTrack): Chord[][] {
  return track.chords.split('|').map((bar) => bar.trim().split(/\s+/).map(parseChord));
}

/** 가운데(center)에 가장 가깝게 모은 화음의 음들: 화음이 바뀌어도 손이 크게 뛰지 않는다 */
export function voicing(c: Chord, center: number): number[] {
  return c.intervals
    .map((i) => {
      const pc = (c.root + i) % 12;
      return center - 6 + ((((pc - (center - 6)) % 12) + 12) % 12);
    })
    .sort((a, b) => a - b);
}

/** 으뜸음부터 차례로 쌓은 음: 0·1·2…가 화음의 음, 넘치면 한 옥타브 위로 */
function ladder(c: Chord, oct: number, i: number): number {
  const base = c.root + (oct + 1) * 12;
  const sorted = [...new Set(c.intervals.map((x) => x % 12))].sort((a, b) => a - b);
  return base + sorted[i % sorted.length]! + 12 * Math.floor(i / sorted.length);
}

function bassNote(c: Chord, oct: number, token: string): number {
  const root = c.bass + (oct + 1) * 12;
  const third = c.intervals.includes(3) ? 3 : 4;
  const fifth = c.intervals.includes(6) ? 6 : 7;
  const step = { R: 0, '3': third, '5': fifth, '8': 12, L: -5 }[token];
  if (step === undefined) throw new Error(`베이스 기호를 모른다: ${token}`);
  return root + step;
}

export const DRUMS: ReadonlySet<string> = new Set(['kick', 'brush', 'hat', 'shaker', 'rim', 'clap', 'ride']);

/** 한 성부의 마디 하나 */
export function barNotes(track: MusicTrack, chords: Chord[][], layer: MusicLayer, bar: number): NoteEvent[] {
  const n = chords.length;
  const b = bar % n;
  if (b < (layer.from ?? 0) || b >= (layer.to ?? n)) return [];
  const here = chords[b]!;
  const beats = track.beats;
  const chordAt = (beat: number) => here[Math.min(here.length - 1, Math.floor((beat / beats) * here.length + 1e-6))]!;
  const out: NoteEvent[] = [];

  if (layer.melody) {
    const text = layer.melody[(b - (layer.from ?? 0)) % layer.melody.length]!;
    let beat = 0;
    for (const tok of text.split(/\s+/)) {
      const [name, len] = tok.split(':') as [string, string];
      const dur = Number(len);
      if (name !== '-') out.push({ beat, midi: parseNote(name) + (layer.shift ?? 0), dur, vel: beat % 2 === 0 ? 1 : 0.86 });
      beat += dur;
    }
  } else if (layer.pad !== undefined) {
    const len = beats / here.length;
    here.forEach((c, i) => {
      for (const m of voicing(c, layer.pad!)) out.push({ beat: i * len, midi: m, dur: len, vel: 1 });
    });
  } else {
    const pattern = (layer.arp ?? layer.comp ?? layer.bass ?? layer.hits)!;
    // 드럼·화음 무늬는 글자마다 한 칸, 분산화음은 띄어쓰기로 나눈다
    const steps = layer.arp ? pattern.split(/\s+/) : [...pattern.replace(/\s+/g, '')];
    const step = beats / steps.length;
    steps.forEach((tok, i) => {
      if (tok === '-' || tok === '.') return;
      const beat = i * step;
      let hold = 1;
      while (i + hold < steps.length && (steps[i + hold] === '.' || steps[i + hold] === '-')) hold++;
      const accent = tok === 'X' ? 1 : 0.8;
      const c = chordAt(beat);
      if (layer.hits) out.push({ beat, midi: 60, dur: step, vel: accent });
      else if (layer.comp) for (const m of voicing(c, layer.center ?? 60)) out.push({ beat, midi: m, dur: Math.min(hold * step, layer.hold ?? 99), vel: accent });
      else if (layer.arp) out.push({ beat, midi: ladder(c, layer.oct ?? 3, Number(tok)), dur: Math.max(hold * step, layer.hold ?? 0), vel: i % 4 === 0 ? 1 : 0.8 });
      else out.push({ beat, midi: bassNote(c, layer.oct ?? 2, tok), dur: hold * step, vel: 1 });
    });
  }
  // 스윙: 반 박 뒤의 음을 조금 늦게
  const sw = track.swing ?? 0;
  if (sw > 0) for (const e of out) if (Math.abs((e.beat % 1) - 0.5) < 0.01) e.beat += sw * 0.33;
  return out;
}

/** 곡 하나의 길이 (초) */
export function trackSeconds(track: MusicTrack): number {
  return (track.chords.split('|').length * track.beats * 60) / track.bpm;
}

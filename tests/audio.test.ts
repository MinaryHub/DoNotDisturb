import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readConfig } from '../tools/lib/readData';
import { INSTRUMENTS, renderInstrument, SUSTAINED } from '../src/presentation/audio/instruments';
import { pickTrack, soundFor, type MusicContext } from '../src/presentation/audio/scene';
import { barNotes, chordsOf, parseChord, parseNote, voicing } from '../src/presentation/audio/score';

const cfg = readConfig();
const { music, audioEvents } = cfg;
const free: MusicContext = { screen: 'free', sanctuary: false, kind: 'outdoor', layer: 'ground', area: 'boulevard', minutes: 600 };
const track = (c: Partial<MusicContext>) => pickTrack(music.scenes, { ...free, ...c });

describe('악보 (data/music.json)', () => {
  it('화음과 음 이름을 읽는다', () => {
    expect(parseNote('A4')).toBe(69);
    expect(parseNote('F#5')).toBe(78);
    expect(parseChord('D/F#')).toMatchObject({ root: 2, bass: 6 });
    expect(voicing(parseChord('Cmaj7'), 60).every((m) => m >= 54 && m < 66)).toBe(true);
  });

  it('가락은 마디마다 박 수가 딱 맞고, 모든 음이 마디 안에 있다', () => {
    for (const [id, t] of Object.entries(music.tracks)) {
      const chords = chordsOf(t);
      for (const l of t.layers) {
        for (const [i, bar] of (l.melody ?? []).entries()) {
          const sum = bar.split(/\s+/).reduce((n, x) => n + Number(x.split(':')[1]), 0);
          expect(sum, `${id} 가락 ${i + 1}마디`).toBeCloseTo(t.beats);
        }
        expect(l.to ?? 1, `${id} ${l.inst}`).toBeLessThanOrEqual(chords.length);
        for (let b = 0; b < chords.length; b++) {
          for (const e of barNotes(t, chords, l, b)) {
            expect(e.beat, `${id} ${l.inst}`).toBeLessThan(t.beats);
            expect(e.midi > 24 && e.midi < 103, `${id} ${l.inst} ${e.midi}`).toBe(true);
          }
        }
      }
    }
  });

  it('길게 머무는 가락 음은 화음과 부딪히지 않는다 (화음 음의 반음 위가 아니다)', () => {
    const bad: string[] = [];
    for (const [id, t] of Object.entries(music.tracks)) {
      const chords = chordsOf(t);
      for (const l of t.layers.filter((x) => x.melody)) {
        for (let b = 0; b < chords.length; b++) {
          for (const e of barNotes(t, chords, l, b)) {
            if (e.dur < 1) continue;
            const here = chords[b]!;
            const c = here[Math.min(here.length - 1, Math.floor((e.beat / t.beats) * here.length))]!;
            const tones = c.intervals.map((i) => (c.root + i) % 12);
            const pc = e.midi % 12;
            if (!tones.includes(pc) && tones.includes((pc + 11) % 12)) bad.push(`${id} ${b + 1}마디 ${e.beat + 1}박 ${pc}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('장면마다 어울리는 곡을 고른다', () => {
    expect(track({ screen: 'title' })).toBe('title');
    expect(track({})).toBe('street');
    expect(track({ minutes: 20 * 60 })).toBe('streetNight');
    expect(track({ kind: 'home', layer: 'apartment', area: 'home', minutes: 7.5 * 60, sanctuary: true })).toBe('morning');
    expect(track({ kind: 'home', layer: 'apartment', area: 'home', minutes: 21 * 60, sanctuary: true })).toBe('home');
    expect(track({ kind: 'indoor', area: 'mart' })).toBe('shop');
    expect(track({ screen: 'dialogue', kind: 'indoor', area: 'officeFloor' })).toBe('work');
    expect(track({ screen: 'seated', kind: 'indoor', area: 'restaurant' })).toBe('dinner');
    expect(track({ screen: 'burnout' })).toBeNull();
    expect(track({ screen: 'final' })).toBe('ending');
  });

  it('장면이 가리키는 구역이 모두 있다', () => {
    const ids = new Set(cfg.world.areas.map((a) => a.id));
    for (const s of music.scenes) for (const a of s.area ?? []) expect(ids.has(a), a).toBe(true);
    for (const a of audioEvents.shopBell) expect(ids.has(a), a).toBe(true);
  });
});

describe('악기 소리', () => {
  it('모든 악기가 넘치지도 비지도 않는 소리를 만든다', () => {
    for (const id of INSTRUMENTS) {
      const s = renderInstrument(id, 261.6, 16000);
      let peak = 0;
      for (const v of s) {
        if (!Number.isFinite(v)) throw new Error(`${id}: 숫자가 아니다`);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak, id).toBeGreaterThan(0.2);
      expect(peak, id).toBeLessThanOrEqual(0.95);
      // 이어지는 소리는 되풀이하는 이음매가 튀지 않아야 한다
      if (SUSTAINED.has(id)) expect(Math.abs(s[0]! - s[s.length - 1]!), id).toBeLessThan(0.12);
    }
  });
});

describe('효과음 (data/audio.json)', () => {
  const ids = new Set(Object.keys(audioEvents.sounds));

  it('이벤트·발소리·물건이 가리키는 소리가 모두 있다', () => {
    for (const [event, id] of audioEvents.on) if (id) expect(ids.has(id), `${event} → ${id}`).toBe(true);
    for (const id of [...Object.values(audioEvents.steps), ...Object.values(audioEvents.items)]) expect(ids.has(id), id).toBe(true);
    const items = new Set(cfg.items.consumables.map((c) => c.id));
    for (const id of Object.keys(audioEvents.items)) if (id !== 'default') expect(items.has(id), id).toBe(true);
  });

  it('코드가 부르는 소리가 모두 표에 있다', () => {
    const src = ['src/presentation/AudioDirector.ts', 'src/app/App.ts', 'src/gameplay/GameSession.ts', 'src/presentation/ui/MenuNav.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
    const used = [...src.matchAll(/(?:sounds\.play|audio\.play|[^.\w]play)\((?:s\.phoneOpen \? )?'([\w.]+)'(?: : '([\w.]+)')?/g)].flatMap((m) => [m[1]!, m[2]].filter((x): x is string => !!x));
    used.push(...[...src.matchAll(/type: 'sound', id: '(\w+)'/g)].map((m) => m[1]!));
    used.push('ui.move', 'ui.confirm', 'ui.back', 'ui.adjust', 'doorLock', 'doorUnlock');
    expect(used.length).toBeGreaterThan(20);
    expect([...new Set(used)].filter((id) => !ids.has(id))).toEqual([]);
  });

  it('먼저 맞는 규칙 하나만 쓴다', () => {
    expect(soundFor(audioEvents.on, 'bought:cafe')).toBe('coin');
    expect(soundFor(audioEvents.on, 'chore:shower')).toBe('water');
    expect(soundFor(audioEvents.on, 'chore:makeBed')).toBe('cloth');
    expect(soundFor(audioEvents.on, 'avoided:income')).toBeNull();
    expect(soundFor(audioEvents.on, 'enter:park')).toBeUndefined();
  });

  it('docs/audio.md의 표에 모든 소리와 곡이 적혀 있다', () => {
    expect(existsSync('docs/audio.md')).toBe(true);
    const doc = readFileSync('docs/audio.md', 'utf8');
    for (const id of [...ids, ...Object.keys(music.tracks)]) expect(doc.includes(`\`${id}\``), id).toBe(true);
  });

  it('파일을 적은 소리는 그 파일이 실제로 있다', () => {
    for (const d of [...Object.values(audioEvents.sounds), ...Object.values(music.tracks)]) if (d.file) expect(existsSync(`public/audio/${d.file}`), d.file).toBe(true);
  });
});

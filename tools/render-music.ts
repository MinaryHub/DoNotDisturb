// 악보(data/music.json)를 WAV로 뽑는다: 게임을 켜지 않고 곡을 들어 보고, 음량이 고른지 숫자로 본다.
//   npm run render:music            → 모든 곡의 길이·음량 표
//   npm run render:music title home → build/music/<곡>.wav 로 저장
import { mkdirSync, writeFileSync } from 'node:fs';
import { barNotes, chordsOf, midiHz, trackSeconds } from '../src/presentation/audio/score';
import { LOOP_SEC, renderInstrument, SUSTAINED } from '../src/presentation/audio/instruments';
import type { MusicLayer, MusicTrack } from '../src/core/configSchemas';
import { readConfig } from './lib/readData';

const SR = 32000;
const cfg = readConfig();
const cache = new Map<string, Float32Array>();

function sample(inst: MusicLayer['inst'], midi: number): Float32Array {
  const key = `${inst}${midi}`;
  let s = cache.get(key);
  if (!s) cache.set(key, (s = renderInstrument(inst, midiHz(midi), SR)));
  return s;
}

/** 한 바퀴를 좌우 두 줄로 (게임의 Music.ts와 같은 크기·길이 규칙, 잔향은 없음) */
function render(track: MusicTrack, only?: number): [Float32Array, Float32Array] {
  const spb = 60 / track.bpm;
  const n = Math.ceil((trackSeconds(track) + 3) * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const chords = chordsOf(track);
  track.layers.forEach((l, li) => {
    if (only !== undefined && li !== only) return;
    const a = ((l.pan + 1) * Math.PI) / 4;
    const gl = Math.cos(a) * l.gain * track.gain;
    const gr = Math.sin(a) * l.gain * track.gain;
    for (let bar = 0; bar < chords.length; bar++) {
      for (const e of barNotes(track, chords, l, bar)) {
        const s = sample(l.inst, e.midi);
        const at = Math.round((bar * track.beats + e.beat) * spb * SR);
        const dur = e.dur * spb;
        const sus = SUSTAINED.has(l.inst);
        const attack = l.inst === 'pad' ? Math.min(1.1, dur * 0.4) : 0.09;
        const release = l.inst === 'pad' ? 1.3 : 0.22;
        const len = sus ? Math.round((Math.max(attack, dur) + release) * SR) : s.length;
        for (let i = 0; i < len && at + i < n; i++) {
          const t = i / SR;
          const env = sus ? Math.min(1, t / attack) * Math.min(1, Math.max(0, (Math.max(attack, dur) + release - t) / release)) : t < dur ? 1 : Math.exp(-(t - dur) / (l.inst === 'bass' ? 0.06 : 0.22));
          const v = s[sus ? i % (LOOP_SEC * SR) : i]! * env * e.vel;
          L[at + i]! += v * gl;
          R[at + i]! += v * gr;
        }
      }
    }
  });
  return [L, R];
}

const db = (v: number) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');
function level([L, R]: [Float32Array, Float32Array]): { peak: number; rms: number } {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < L.length; i++) {
    peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
    sum += (L[i]! ** 2 + R[i]! ** 2) / 2;
  }
  return { peak, rms: Math.sqrt(sum / L.length) };
}

function wav([L, R]: [Float32Array, Float32Array], gain: number): Buffer {
  const b = Buffer.alloc(44 + L.length * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + L.length * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i]! * gain)) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i]! * gain)) * 32767), 46 + i * 4);
  }
  return b;
}

const names = process.argv.slice(2);
for (const [id, t] of Object.entries(cfg.music.tracks)) {
  if (names.length && !names.includes(id)) continue;
  const mix = render(t);
  const m = level(mix);
  console.log(`${id.padEnd(12)} ${trackSeconds(t).toFixed(0).padStart(4)}초  최대 ${db(m.peak).padStart(6)}dB  평균 ${db(m.rms).padStart(6)}dB  ${t.about}`);
  if (process.env['LAYERS']) t.layers.forEach((l, i) => console.log(`    ${l.inst.padEnd(9)} 평균 ${db(level(render(t, i)).rms)}dB`));
  if (names.length) {
    mkdirSync('build/music', { recursive: true });
    writeFileSync(`build/music/${id}.wav`, wav(mix, 0.7 / m.peak));
  }
}

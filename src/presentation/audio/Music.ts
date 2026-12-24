import type { MusicConfig, MusicTrack } from '../../core/configSchemas';
import type { AudioFiles } from './files';
import { LOOP_SEC, renderInstrument, SUSTAINED, UNPITCHED, type InstrumentId } from './instruments';
import { barNotes, chordsOf, midiHz, type Chord } from './score';
import type { SynthRequest } from './synth.worker';

/** 음을 미리 걸어 두는 시간. 화면이 잠깐 멈춰도 음악이 끊기지 않을 만큼 */
const AHEAD = 0.6;
/** 몇 음마다 소리 조각을 새로 만드는지 */
const SAMPLE_STEP = 5;
const SAMPLE_RATE = 32000;

interface Deck {
  id: string;
  track: MusicTrack;
  chords: Chord[][];
  out: GainNode;
  /** 성부마다 [크기 → 좌우] */
  layers: GainNode[];
  bar: number;
  nextBar: number;
  file: AudioBufferSourceNode | null;
}

/** 악보를 연주한다. 장면이 바뀌면 이전 곡은 서서히 멀어지고, 다시 돌아오면 멈춘 마디부터 이어진다 */
export class Music {
  private readonly decks = new Map<string, Deck>();
  /** 소리 조각. null = 만드는 중 */
  private readonly samples = new Map<string, AudioBuffer | null>();
  /** 곡마다 쓰이는 소리 조각 */
  private readonly needs = new Map<string, Set<string>>();
  private worker: Worker | null;
  private current: string | null = null;
  private wanted: string | null = null;
  private wantedSince = 0;
  private first = true;

  constructor(
    private readonly ctx: AudioContext,
    private readonly cfg: MusicConfig,
    /** 배경 음악과 가게 스피커 음악은 나가는 길이 다르다 */
    private readonly out: { score: AudioNode; diegetic: AudioNode },
    private readonly files: AudioFiles,
  ) {
    for (const t of Object.values(cfg.tracks)) if (t.file) files.load(t.file);
    this.worker = this.startWorker();
    // 집의 건반
    for (let m = 60; m <= 72; m++) this.request('felt', m);
  }

  get playing(): string | null {
    return this.current;
  }

  get diegetic(): boolean {
    return !!this.current && this.cfg.tracks[this.current]!.diegetic;
  }

  /** urgent: 기다리지 않고 바로 (도어락을 잠근 순간) */
  update(want: string | null, urgent = false): void {
    const now = this.ctx.currentTime;
    if (want !== this.wanted) {
      this.wanted = want;
      this.wantedSince = now;
    }
    if (this.wanted !== this.current) {
      const ready = !this.wanted || this.prepare(this.wanted);
      if (ready && (this.first || urgent || now - this.wantedSince >= this.cfg.settleSec)) {
        this.change(this.wanted, now);
        this.first = false;
      }
    }
    const deck = this.current ? this.decks.get(this.current) : undefined;
    if (!deck) return;
    if (deck.track.file) {
      const buffer = this.files.get(deck.track.file);
      if (buffer && !deck.file) {
        deck.file = this.ctx.createBufferSource();
        deck.file.buffer = buffer;
        deck.file.loop = true;
        deck.file.connect(deck.out);
        deck.file.start(now);
      }
      if (buffer) return;
    }
    // 창이 가려져 오래 멈췄으면 밀린 마디는 건너뛴다
    if (deck.nextBar < now) deck.nextBar = now + 0.06;
    while (deck.nextBar < now + AHEAD) {
      this.bar(deck, deck.nextBar);
      deck.nextBar += (deck.track.beats * 60) / deck.track.bpm;
      deck.bar = (deck.bar + 1) % deck.chords.length;
    }
  }

  /** 건반 하나 (집의 피아노) */
  note(midi: number, gain: number, out: AudioNode): void {
    this.voice('felt', midi, this.ctx.currentTime, 2, gain, out);
  }

  private change(to: string | null, now: number): void {
    const fade = this.cfg.fadeSec;
    const old = this.current ? this.decks.get(this.current) : undefined;
    if (old) {
      old.out.gain.cancelScheduledValues(now);
      old.out.gain.setTargetAtTime(0, now, fade / 4);
      old.file?.stop(now + fade * 1.5);
      old.file = null;
    }
    this.current = to;
    if (!to) return;
    const deck = this.decks.get(to) ?? this.open(to);
    deck.nextBar = now + (old ? fade * 0.35 : 0.12);
    deck.out.gain.cancelScheduledValues(now);
    deck.out.gain.setTargetAtTime(deck.track.gain, now + (old ? fade * 0.3 : 0), old ? fade / 5 : 0.05);
  }

  private open(id: string): Deck {
    const track = this.cfg.tracks[id]!;
    const out = this.ctx.createGain();
    out.gain.value = 0;
    out.connect(track.diegetic ? this.out.diegetic : this.out.score);
    const layers = track.layers.map((l) => {
      const g = this.ctx.createGain();
      g.gain.value = l.gain;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = l.pan;
      g.connect(pan).connect(out);
      return g;
    });
    const deck: Deck = { id, track, chords: chordsOf(track), out, layers, bar: 0, nextBar: 0, file: null };
    this.decks.set(id, deck);
    return deck;
  }

  private bar(deck: Deck, at: number): void {
    const spb = 60 / deck.track.bpm;
    const h = this.cfg.humanize;
    deck.track.layers.forEach((l, i) => {
      for (const e of barNotes(deck.track, deck.chords, l, deck.bar)) {
        if (l.loose && Math.random() < l.loose) continue;
        const t = at + e.beat * spb + Math.random() * h.timeSec;
        this.voice(l.inst, e.midi, t, e.dur * spb, e.vel * (1 - Math.random() * h.vel), deck.layers[i]!);
      }
    });
  }

  private voice(inst: InstrumentId, midi: number, at: number, dur: number, vel: number, out: AudioNode): void {
    const buffer = this.samples.get(this.request(inst, midi));
    if (!buffer) return;
    const base = UNPITCHED.has(inst) ? midi : Math.round(midi / SAMPLE_STEP) * SAMPLE_STEP;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 2 ** ((midi - base) / 12);
    const g = this.ctx.createGain();
    src.connect(g).connect(out);
    if (SUSTAINED.has(inst)) {
      // 이어지는 소리: 숨처럼 차올랐다가 다음 음과 겹치며 사라진다
      const attack = inst === 'pad' ? Math.min(1.1, dur * 0.4) : 0.09;
      const release = inst === 'pad' ? 1.3 : 0.22;
      src.loop = true;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vel, at + attack);
      g.gain.setValueAtTime(vel, at + Math.max(attack, dur - 0.05));
      g.gain.linearRampToValueAtTime(0, at + Math.max(attack, dur) + release);
      src.start(at, Math.random() * LOOP_SEC);
      src.stop(at + Math.max(attack, dur) + release + 0.05);
      return;
    }
    // 뜯고 두드린 소리: 길이가 지나면 손을 뗀 것처럼 멎는다
    g.gain.setValueAtTime(vel, at);
    if (!UNPITCHED.has(inst)) g.gain.setTargetAtTime(0, at + dur, inst === 'bass' ? 0.06 : 0.22);
    src.start(at);
  }

  // ───── 악기 소리 준비 ─────

  /** 곡에 쓰이는 소리를 미리 만들어 둔다. 모두 준비됐으면 true */
  private prepare(id: string): boolean {
    const track = this.cfg.tracks[id]!;
    let keys = this.needs.get(id);
    if (!keys) {
      const chords = chordsOf(track);
      keys = new Set<string>();
      for (const l of track.layers) {
        for (let b = 0; b < chords.length; b++) for (const e of barNotes(track, chords, l, b)) keys.add(this.request(l.inst, e.midi));
      }
      this.needs.set(id, keys);
    }
    for (const k of keys) if (!this.samples.get(k)) return false;
    return true;
  }

  /** 소리 조각을 부탁하고 이름을 돌려준다 (이미 있거나 만드는 중이면 이름만) */
  private request(inst: InstrumentId, midi: number): string {
    const pitched = !UNPITCHED.has(inst);
    const base = pitched ? Math.round(midi / SAMPLE_STEP) * SAMPLE_STEP : midi;
    const key = pitched ? `${inst}${base}` : inst;
    if (!this.samples.has(key)) {
      this.samples.set(key, null);
      const hz = midiHz(base);
      if (this.worker) this.worker.postMessage({ key, inst, hz, rate: SAMPLE_RATE } satisfies SynthRequest);
      else this.store(key, renderInstrument(inst, hz, SAMPLE_RATE));
    }
    return key;
  }

  private store(key: string, data: Float32Array<ArrayBuffer>): void {
    const b = this.ctx.createBuffer(1, data.length, SAMPLE_RATE);
    b.copyToChannel(data, 0);
    this.samples.set(key, b);
  }

  private startWorker(): Worker | null {
    try {
      const w = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ key: string; data: Float32Array<ArrayBuffer> }>) => this.store(e.data.key, e.data.data);
      w.onerror = () => {
        // 따로 돌릴 수 없는 곳이면 이 자리에서 계산한다
        this.worker = null;
        w.terminate();
        for (const [key, b] of this.samples) if (!b) this.samples.delete(key);
        this.needs.clear();
      };
      return w;
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.worker?.terminate();
  }
}

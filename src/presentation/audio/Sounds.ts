import type { SoundBus, SoundDef, SoundLayer } from '../../core/configSchemas';
import type { AudioFiles } from './files';

const WAVES = { sine: 'sine', triangle: 'triangle', saw: 'sawtooth' } as const;

export interface PlayOptions {
  /** 음높이 배율 */
  rate?: number;
  gain?: number;
  /** 지금부터 몇 초 뒤 */
  delay?: number;
}

/** 효과음 (data/audio.json): 겹겹의 사인·삼각파·노이즈로 만들거나, 파일이 있으면 그 파일을 튼다 */
export class Sounds {
  private readonly last = new Map<string, number>();
  /** 최근에 울린 소리 (디버그) */
  readonly recent: string[] = [];

  constructor(
    private readonly ctx: AudioContext,
    private readonly defs: Record<string, SoundDef>,
    private readonly buses: Record<SoundBus, AudioNode>,
    private readonly noise: AudioBuffer,
    private readonly files: AudioFiles,
  ) {
    for (const d of Object.values(defs)) if (d.file) files.load(d.file);
  }

  play(id: string, o: PlayOptions = {}): void {
    const d = this.defs[id];
    if (!d) return;
    const now = this.ctx.currentTime + (o.delay ?? 0);
    if (d.minGapSec > 0 && now - (this.last.get(id) ?? -99) < d.minGapSec) return;
    this.last.set(id, now);
    this.recent.push(id);
    if (this.recent.length > 60) this.recent.shift();
    const out = this.buses[d.bus];
    const gain = d.gain * (o.gain ?? 1);
    const file = this.files.get(d.file);
    if (file) {
      const src = this.ctx.createBufferSource();
      src.buffer = file;
      src.playbackRate.value = o.rate ?? 1;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(out);
      src.start(now);
      return;
    }
    for (const l of d.layers) for (let i = 0; i < l.repeat; i++) this.layer(l, i, now + l.at + i * l.every, gain, o.rate ?? 1, out);
  }

  private layer(l: SoundLayer, i: number, at: number, gain: number, rate: number, out: AudioNode): void {
    const ctx = this.ctx;
    const jitter = 1 + (Math.random() * 2 - 1) * l.spread;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, l.gain * gain), at + Math.min(l.attack, l.sec * 0.6));
    env.gain.exponentialRampToValueAtTime(0.0001, at + l.sec);
    env.connect(out);
    let head: AudioNode = env;
    const filter = (type: BiquadFilterType, hz: number, q: number, to?: number) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(hz, at);
      if (to) f.frequency.exponentialRampToValueAtTime(to, at + l.sec);
      f.Q.value = q;
      f.connect(head);
      head = f;
    };
    if (l.lowpass) filter('lowpass', l.lowpass, 0.7, l.lowpassTo);
    if (l.bandpass) filter('bandpass', l.bandpass[0] * (l.wave === 'noise' ? jitter : 1), l.bandpass[1]);
    if (l.wave === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.connect(head);
      src.start(at, Math.random() * 1.5);
      src.stop(at + l.sec + 0.03);
      return;
    }
    const f = Array.isArray(l.freq) ? l.freq[i % l.freq.length]! : (l.freq ?? 440);
    const osc = ctx.createOscillator();
    osc.type = WAVES[l.wave];
    osc.frequency.setValueAtTime(f * rate * jitter, at);
    if (l.to) osc.frequency.exponentialRampToValueAtTime(l.to * rate * jitter, at + l.sec * 0.85);
    osc.connect(head);
    osc.start(at);
    osc.stop(at + l.sec + 0.03);
  }
}

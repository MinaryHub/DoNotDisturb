// 악기 음색: 음원 파일 없이 계산으로 만든 짧은 소리 조각. 몇 음마다 하나씩 만들어 두고 빠르기를 바꿔 음높이를 맞춘다.
// 순수 계산 (Float32Array)이라 테스트할 수 있다. Web Audio는 Music.ts가 맡는다.

export type InstrumentId = 'felt' | 'ep' | 'pluck' | 'musicbox' | 'mallet' | 'bass' | 'pad' | 'flute' | 'kick' | 'brush' | 'hat' | 'shaker' | 'rim' | 'clap' | 'ride';

export const INSTRUMENTS: readonly InstrumentId[] = ['felt', 'ep', 'pluck', 'musicbox', 'mallet', 'bass', 'pad', 'flute', 'kick', 'brush', 'hat', 'shaker', 'rim', 'clap', 'ride'];

/** 이어지는 소리: 조각을 되풀이하고 길이만큼 붙든다 */
export const SUSTAINED: ReadonlySet<InstrumentId> = new Set(['pad', 'flute']);
/** 음높이가 없는 소리 */
export const UNPITCHED: ReadonlySet<InstrumentId> = new Set(['kick', 'brush', 'hat', 'shaker', 'rim', 'clap', 'ride']);
/** 되풀이하는 조각의 길이 (초) */
export const LOOP_SEC = 4;

const TAU = Math.PI * 2;

function noise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
    s ^= s >>> 12;
    return ((s >>> 0) / 2147483648) - 1;
  };
}

/** 사인 하나를 더한다. 삼각함수를 음마다 부르지 않고 회전으로 만든다 */
function addPartial(out: Float32Array, sr: number, freq: number, amp: number, t60: number, phase = 0, attack = 0.002): void {
  if (freq >= sr * 0.45) return;
  const w = (TAU * freq) / sr;
  const c = Math.cos(w);
  const s = Math.sin(w);
  let x = Math.cos(phase);
  let y = Math.sin(phase);
  const decay = t60 > 0 ? Math.pow(0.001, 1 / (t60 * sr)) : 1;
  let a = amp;
  const ramp = Math.max(1, attack * sr);
  for (let i = 0; i < out.length; i++) {
    out[i]! += y * a * (i < ramp ? i / ramp : 1);
    const nx = x * c - y * s;
    y = x * s + y * c;
    x = nx;
    a *= decay;
  }
}

function lowpass(out: Float32Array, sr: number, hz: number): void {
  const k = 1 - Math.exp((-TAU * hz) / sr);
  let v = 0;
  for (let i = 0; i < out.length; i++) {
    v += (out[i]! - v) * k;
    out[i] = v;
  }
}

function highpass(out: Float32Array, sr: number, hz: number): void {
  const k = 1 - Math.exp((-TAU * hz) / sr);
  let v = 0;
  for (let i = 0; i < out.length; i++) {
    v += (out[i]! - v) * k;
    out[i]! -= v;
  }
}

/** 끝을 매끄럽게 닫고 가장 큰 곳을 peak로 맞춘다 */
function finish(out: Float32Array, sr: number, peak: number, fade = 0.04): Float32Array<ArrayBuffer> {
  const n = Math.min(out.length, Math.round(fade * sr));
  for (let i = 0; i < n; i++) out[out.length - 1 - i]! *= i / n;
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < out.length; i++) out[i]! *= peak / max;
  return out as Float32Array<ArrayBuffer>;
}

const buf = (sr: number, sec: number) => new Float32Array(Math.round(sr * sec));

/** 펠트를 댄 피아노: 배음이 살짝 벌어지고 높은 배음부터 사그라든다. 두 줄이 미세하게 어긋나 일렁인다 */
function felt(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 3.6);
  const life = 5.5 * Math.pow(110 / hz, 0.42);
  for (let n = 1; n <= 9; n++) {
    const f = hz * n * Math.sqrt(1 + 0.00035 * n * n);
    const amp = Math.pow(n, -1.55) * Math.exp(-(f / 3200));
    const t = life / (1 + 0.55 * (n - 1));
    addPartial(out, sr, f, amp * 0.6, t, n * 0.7, 0.006);
    addPartial(out, sr, f * 1.0007, amp * 0.4, t * 1.25, n * 1.9, 0.008);
  }
  // 해머가 닿는 둔한 소리
  const r = noise(Math.round(hz));
  const knock = buf(sr, 0.06);
  for (let i = 0; i < knock.length; i++) knock[i] = r() * Math.exp((-i / sr) * 90);
  lowpass(knock, sr, 420);
  for (let i = 0; i < knock.length; i++) out[i]! += knock[i]! * 0.55;
  return finish(out, sr, 0.8);
}

/** 전기 피아노: 주파수 변조. 세게 시작해 둥글어진다 */
function ep(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 2.8);
  const w = (TAU * hz) / sr;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const index = 0.9 * Math.exp(-t * 3.2) + 0.12;
    const tine = Math.sin(w * i * 7.01) * 0.09 * Math.exp(-t * 14);
    const trem = 1 + 0.07 * Math.sin(TAU * 4.6 * t);
    out[i] = (Math.sin(w * i + index * Math.sin(w * i)) + tine) * Math.exp(-t * 1.35) * trem * Math.min(1, t / 0.004);
  }
  lowpass(out, sr, 3800);
  return finish(out, sr, 0.7);
}

/** 나일론 줄: 카플러스-스트롱 (뜯은 줄의 떨림) */
function pluck(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 2.2);
  const period = sr / hz;
  const len = Math.floor(period - 0.5);
  const frac = period - 0.5 - len;
  const line = new Float32Array(len);
  const r = noise(Math.round(hz * 13));
  let prev = 0;
  for (let i = 0; i < len; i++) {
    prev += (r() - prev) * 0.42;
    line[i] = prev;
  }
  let p = 0;
  let ap = 0;
  let last = 0;
  const loss = Math.pow(0.001, 1 / (hz * 2.4 * Math.pow(180 / hz, 0.3)));
  const g = (1 - frac) / (1 + frac);
  for (let i = 0; i < out.length; i++) {
    const v = line[p]!;
    out[i] = v;
    const avg = (v + last) * 0.5 * loss;
    last = v;
    // 소수 칸만큼의 늦음은 올패스로 (음정이 어긋나지 않게)
    const y = g * avg + ap;
    ap = avg - g * y;
    line[p] = y;
    p = (p + 1) % len;
  }
  highpass(out, sr, 60);
  return finish(out, sr, 0.7);
}

function musicbox(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 2.4);
  addPartial(out, sr, hz, 1, 2.6, 0, 0.002);
  addPartial(out, sr, hz * 2.003, 0.18, 1.4, 0.4, 0.001);
  addPartial(out, sr, hz * 5.42, 0.16, 0.4, 0.9, 0.001);
  addPartial(out, sr, hz * 8.9, 0.05, 0.16, 1.3, 0.001);
  return finish(out, sr, 0.62);
}

function mallet(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 1.0);
  addPartial(out, sr, hz, 1, 0.85, 0, 0.003);
  addPartial(out, sr, hz * 3.93, 0.22, 0.22, 0.5, 0.001);
  addPartial(out, sr, hz * 9.4, 0.06, 0.07, 1.1, 0.001);
  return finish(out, sr, 0.72);
}

function bass(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, 2.2);
  addPartial(out, sr, hz, 1, 2.6, 0, 0.012);
  addPartial(out, sr, hz * 2, 0.42, 1.3, 0.3, 0.008);
  addPartial(out, sr, hz * 3, 0.16, 0.7, 0.9, 0.006);
  addPartial(out, sr, hz * 4, 0.05, 0.4, 1.4, 0.004);
  return finish(out, sr, 0.8);
}

/** 되풀이해도 이음매가 없도록 조각 길이에 딱 맞는 주파수로 */
const snap = (f: number) => Math.round(f * LOOP_SEC) / LOOP_SEC;

function pad(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, LOOP_SEC);
  for (const [k, d] of [1, 1.003, 0.997].entries())
    for (let n = 1; n <= 7; n++) addPartial(out, sr, snap(hz * d * n), (Math.pow(n, -1.7) * Math.exp(-(hz * n) / 2600)) / 3, 0, k * 2.1 + n * 1.3, 0);
  return finish(out, sr, 0.55, 0);
}

function flute(sr: number, hz: number): Float32Array<ArrayBuffer> {
  const out = buf(sr, LOOP_SEC);
  const f = snap(hz);
  // 비브라토 (조각에 정수 번)
  const depth = 0.0035;
  const rate = 5;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const ph = TAU * f * t + ((f * depth) / rate) * Math.sin(TAU * rate * t);
    out[i] = Math.sin(ph) + 0.22 * Math.sin(2 * ph + 0.3) + 0.09 * Math.sin(3 * ph + 0.8) + 0.02 * Math.sin(4 * ph);
  }
  return finish(out, sr, 0.5, 0);
}

function drum(id: InstrumentId, sr: number): Float32Array<ArrayBuffer> {
  const r = noise(id.length * 977 + id.charCodeAt(0));
  const make = (sec: number, f: (t: number) => number) => {
    const out = buf(sr, sec);
    for (let i = 0; i < out.length; i++) out[i] = f(i / sr);
    return out;
  };
  switch (id) {
    case 'kick': {
      let ph = 0;
      const out = make(0.34, (t) => {
        ph += (TAU * (46 + 70 * Math.exp(-t * 38))) / sr;
        return Math.sin(ph) * Math.exp(-t * 11) * Math.min(1, t / 0.003);
      });
      return finish(out, sr, 0.9);
    }
    case 'brush': {
      const out = make(0.24, (t) => r() * (Math.exp(-t * 20) * 0.8 + 0.2 * Math.exp(-t * 9)) * Math.min(1, t / 0.008));
      highpass(out, sr, 900);
      lowpass(out, sr, 5200);
      return finish(out, sr, 0.5);
    }
    case 'hat': {
      const out = make(0.07, (t) => r() * Math.exp(-t * 75));
      highpass(out, sr, 5200);
      return finish(out, sr, 0.32);
    }
    case 'shaker': {
      const out = make(0.09, (t) => r() * Math.sin(Math.min(1, t / 0.08) * Math.PI));
      highpass(out, sr, 3800);
      return finish(out, sr, 0.3);
    }
    case 'rim': {
      const out = buf(sr, 0.12);
      addPartial(out, sr, 820, 0.6, 0.06);
      addPartial(out, sr, 1730, 0.4, 0.035, 0.7);
      return finish(out, sr, 0.5);
    }
    case 'clap': {
      const out = make(0.2, (t) => r() * (Math.exp(-((t % 0.011) * 260)) * (t < 0.033 ? 1 : 0) + Math.exp(-t * 24) * 0.5));
      highpass(out, sr, 700);
      lowpass(out, sr, 4200);
      return finish(out, sr, 0.5);
    }
    default: {
      const out = make(0.7, (t) => r() * Math.exp(-t * 7) * 0.5);
      highpass(out, sr, 5000);
      addPartial(out, sr, 3170, 0.1, 0.5);
      addPartial(out, sr, 4710, 0.07, 0.4);
      return finish(out, sr, 0.3);
    }
  }
}

/** 악기 소리 조각 하나 */
export function renderInstrument(id: InstrumentId, hz: number, sr: number): Float32Array<ArrayBuffer> {
  switch (id) {
    case 'felt':
      return felt(sr, hz);
    case 'ep':
      return ep(sr, hz);
    case 'pluck':
      return pluck(sr, hz);
    case 'musicbox':
      return musicbox(sr, hz);
    case 'mallet':
      return mallet(sr, hz);
    case 'bass':
      return bass(sr, hz);
    case 'pad':
      return pad(sr, hz);
    case 'flute':
      return flute(sr, hz);
    default:
      return drum(id, sr);
  }
}

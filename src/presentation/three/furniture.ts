import { ModelBuilder, type Model } from './kit';

// 실내 가구 모형. 붙어 있는 같은 칸을 묶은 직사각형(w×d칸)마다 하나씩, 높이 h는 판정과 무관한 presentation.json 값.
// 사람이 쓰는 쪽(face)을 앞(+z)으로 두고 만든 뒤 돌려 놓는다.

/** 사람이 다가오는 쪽: 0 남(+z) · 1 동(+x) · 2 북 · 3 서 */
export type Face = 0 | 1 | 2 | 3;

export const FACE_ROT: Record<Face, number> = { 0: 0, 1: Math.PI / 2, 2: Math.PI, 3: -Math.PI / 2 };

const WOOD = '#c99a6f';
const WOOD_DARK = '#a77c56';
const WOOD_PALE = '#e0bd95';
const WHITE = '#f8f3ea';
const DARK = '#3d414b';
const STEEL = '#c2c7ce';
const LEAF = ['#7fae6d', '#8fbb78', '#6f9f66'];
const GOODS = ['#e07a5f', '#f2c14e', '#81b29a', '#5b88c4', '#f4a9a8', '#fbf5e6', '#b48fc9', '#8fbf5f', '#e9965a'];
const CLOTHES = ['#d98c8c', '#8fa9c9', '#f0e2c8', '#7f9c86', '#c7a6cf', '#e6c06f', '#5f6b7d', '#f6f1e8'];
const BOOKS = ['#c96f5c', '#5f87ae', '#e3b762', '#6f9b7f', '#8d77a8', '#efe4cf', '#4f5a6b', '#d99a8a'];

type Rand = () => number;

function rng(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)]!;

function mug(b: ModelBuilder, x: number, y: number, z: number, color: string): void {
  b.cyl(color, 0.05, 0.042, 0.09, [x, y, z], 8);
}

function smallPlant(b: ModelBuilder, x: number, y: number, z: number, s = 1): void {
  b.cyl('#efe6d6', 0.075 * s, 0.055 * s, 0.1 * s, [x, y, z], 8);
  for (let i = 0; i < 4; i++) b.ball(LEAF[i % 3]!, 0.065 * s, [x + Math.cos(i * 1.6) * 0.05 * s, y + (0.14 + (i % 2) * 0.05) * s, z + Math.sin(i * 1.6) * 0.05 * s], { flat: true }, [1, 1, 1], 0);
}

function lampSmall(b: ModelBuilder, x: number, y: number, z: number, shade = '#ffe0a0'): void {
  b.cyl(DARK, 0.06, 0.075, 0.03, [x, y, z], 8);
  b.cyl(DARK, 0.012, 0.012, 0.22, [x, y + 0.02, z], 6);
  b.cyl(shade, 0.07, 0.12, 0.14, [x, y + 0.22, z], 10, { glow: 2.6, flat: true });
}

function chair(b: ModelBuilder, x: number, z: number, toward: -1 | 1, seat: string, wood = WOOD_DARK): void {
  b.soft(seat, [0.42, 0.06, 0.4], [x, 0.3, z], 0.03);
  for (const [dx, dz] of [[-0.17, -0.16], [0.17, -0.16], [-0.17, 0.16], [0.17, 0.16]] as const) b.box(wood, [0.04, 0.3, 0.04], [x + dx, 0, z + dz]);
  // 등받이는 탁자 반대쪽
  b.soft(wood, [0.42, 0.34, 0.045], [x, 0.38, z - toward * 0.2], 0.02);
}

function officeChair(b: ModelBuilder, x: number, z: number, color: string): void {
  b.cyl(DARK, 0.2, 0.22, 0.04, [x, 0.02, z], 5);
  b.cyl(DARK, 0.03, 0.03, 0.26, [x, 0.04, z], 6);
  b.soft(color, [0.46, 0.09, 0.44], [x, 0.29, z], 0.04);
  b.soft(color, [0.42, 0.44, 0.07], [x, 0.4, z + 0.22], 0.035);
}

/** 앞(+z)으로 앉는 책상: 자리마다 모니터·키보드·소지품 */
/** 집의 건반: 다리 달린 디지털 피아노와 의자, 옆에는 서랍장과 스탠드 */
function piano(b: ModelBuilder, L: number, D: number, h: number): void {
  const w = Math.min(1.7, L * 0.55);
  const x = L >= 2.6 ? 0.1 : 0;
  b.soft('#6b4f3f', [w, 0.2, D * 0.62], [x, h - 0.12, -0.08], 0.03);
  for (const s of [-1, 1]) b.box('#5a4234', [0.07, h - 0.1, D * 0.55], [x + s * (w / 2 - 0.06), 0, -0.08]);
  b.box('#5a4234', [w - 0.1, 0.24, 0.03], [x, 0.24, -D / 2 + 0.2]);
  b.box('#fbf7ee', [w - 0.16, 0.022, 0.17], [x, h + 0.08, 0.09], { flat: true });
  const n = Math.round((w - 0.16) / 0.075);
  for (let i = 0; i < n; i++) if (![2, 6].includes(i % 7)) b.box('#2e2a30', [0.036, 0.026, 0.1], [x - w / 2 + 0.12 + i * 0.075, h + 0.098, 0.05], { flat: true });
  b.box('#6b4f3f', [0.5, 0.3, 0.025], [x, h + 0.08, -0.22], { rot: [-0.25, 0, 0] });
  b.box('#fffdf5', [0.38, 0.25, 0.012], [x, h + 0.12, -0.2], { rot: [-0.25, 0, 0], flat: true });
  for (let i = 0; i < 4; i++) b.box('#9a94a2', [0.3, 0.008, 0.014], [x, h + 0.17 + i * 0.045, -0.196 - i * 0.011], { flat: true });
  b.soft('#e0a88f', [0.7, 0.1, 0.32], [x, 0.42, D / 2 + 0.24], 0.04);
  for (const sx of [-0.28, 0.28]) b.box('#5a4234', [0.05, 0.42, 0.24], [x + sx, 0, D / 2 + 0.24]);
  if (L < 2.6) return;
  // 서랍장 (위안 물건이 든 서랍)과 스탠드
  const dx = -L / 2 + 0.5;
  b.soft(WOOD_PALE, [0.84, h + 0.02, D - 0.16], [dx, 0, -0.02], 0.03);
  for (let i = 0; i < 3; i++) {
    b.box('#cfa67c', [0.72, 0.012, 0.012], [dx, 0.12 + i * 0.2, D / 2 - 0.095], { flat: true });
    b.ball('#8a6a4c', 0.025, [dx, 0.24 + i * 0.2, D / 2 - 0.08]);
  }
  lampSmall(b, dx - 0.18, h + 0.02, -0.08);
  smallPlant(b, dx + 0.24, h + 0.02, -0.05);
  const rx = L / 2 - 0.55;
  b.soft(WOOD_PALE, [0.8, h - 0.06, D - 0.2], [rx, 0, -0.04], 0.03);
  for (let i = 0; i < 9; i++) b.box(BOOKS[i % BOOKS.length]!, [0.06, 0.2 + ((i * 3) % 4) * 0.025, 0.17], [rx - 0.3 + i * 0.066, h - 0.06, -0.1]);
}

/** 세면대: 도자기 그릇과 수전, 벽에 큰 거울 */
function sinkCounter(b: ModelBuilder, L: number, D: number, h: number): void {
  b.box('#e7dccb', [L - 0.08, h - 0.08, D - 0.14], [0, 0, 0]);
  b.soft('#fbf8f2', [L - 0.02, 0.08, D - 0.04], [0, h - 0.08, 0], 0.025);
  const n = Math.max(1, Math.round(L / 1.6));
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + ((i + 0.5) / n) * L;
    b.cyl('#ffffff', 0.27, 0.2, 0.1, [x, h, 0.05], 18);
    b.cyl('#bfdce6', 0.22, 0.22, 0.012, [x, h + 0.095, 0.05], 18, { flat: true });
    b.cyl(STEEL, 0.025, 0.025, 0.28, [x, h, -0.24], 8);
    b.cyl(STEEL, 0.02, 0.02, 0.2, [x, h + 0.26, -0.24], 8, { rot: [Math.PI / 2, 0, 0] });
    b.soft('#d9e2e6', [0.95, 0.95, 0.04], [x, h + 0.42, -D / 2 + 0.04], 0.02);
    b.box('#cfe8f0', [0.84, 0.84, 0.012], [x, h + 0.475, -D / 2 + 0.066], { glow: 0.12, flat: true });
    b.cyl('#a9d3a5', 0.045, 0.045, 0.15, [x + 0.42, h, -0.1], 10);
    b.cyl('#f4a9a8', 0.04, 0.035, 0.11, [x - 0.42, h, -0.1], 10);
  }
}

/** 집 주방: 싱크·가스레인지·드립 세트·찬장 */
function kitchen(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  b.box('#dfe5df', [L - 0.06, h - 0.1, D - 0.12], [0, 0.04, 0]);
  b.box(DARK, [L - 0.14, 0.06, D - 0.18], [0, 0, 0]);
  b.soft('#f7f1e6', [L - 0.02, 0.07, D - 0.02], [0, h - 0.07, 0], 0.02);
  for (let x = -L / 2 + 0.8; x < L / 2 - 0.2; x += 0.8) b.box('#c3cdc4', [0.016, h - 0.22, 0.012], [x, 0.1, D / 2 - 0.055], { flat: true });
  for (let x = -L / 2 + 0.4; x < L / 2; x += 0.8) b.box('#a98463', [0.22, 0.025, 0.03], [x, h - 0.24, D / 2 - 0.045], { flat: true });
  // 싱크
  const sx = -L / 2 + 0.85;
  b.box('#b4bcc4', [0.72, 0.016, D * 0.56], [sx, h, 0.04], { flat: true });
  b.box('#8f98a2', [0.6, 0.012, D * 0.44], [sx, h + 0.008, 0.04], { flat: true });
  b.cyl(STEEL, 0.022, 0.022, 0.32, [sx, h, -0.3], 8);
  b.cyl(STEEL, 0.018, 0.018, 0.22, [sx, h + 0.3, -0.29], 8, { rot: [Math.PI / 2, 0, 0] });
  // 그릇 건조대
  for (let i = 0; i < 4; i++) b.cyl(['#ffffff', '#cfe3ea', '#f7dfc4', '#ffffff'][i]!, 0.13, 0.13, 0.02, [sx + 0.62 + i * 0.07, h + 0.14, -0.05], 14, { rot: [0, 0, Math.PI / 2 - 0.15] });
  b.box(STEEL, [0.4, 0.02, 0.32], [sx + 0.72, h, -0.05], { flat: true });
  // 핸드드립: 서버 위 드리퍼와 주전자
  const dx = L / 2 - 1.9;
  if (dx > sx + 1) {
    b.cyl('#cfe3ea', 0.12, 0.14, 0.18, [dx, h, 0.02], 14);
    b.cyl('#6b4a35', 0.11, 0.13, 0.07, [dx, h + 0.005, 0.02], 14);
    b.cyl('#ffffff', 0.17, 0.07, 0.13, [dx, h + 0.2, 0.02], 14);
    b.cyl('#7a5640', 0.13, 0.13, 0.01, [dx, h + 0.32, 0.02], 14, { flat: true });
    b.cyl('#e27d72', 0.13, 0.16, 0.22, [dx + 0.45, h, -0.04], 14);
    b.ball('#e27d72', 0.05, [dx + 0.45, h + 0.23, -0.04]);
    b.cyl('#e27d72', 0.018, 0.024, 0.26, [dx + 0.27, h + 0.04, 0], 8, { rot: [0, 0, 0.9] });
    mug(b, dx - 0.32, h, 0.12, '#f2c14e');
    mug(b, dx - 0.45, h, -0.02, '#81b29a');
  }
  // 레인지
  const gx = L / 2 - 0.65;
  b.box(DARK, [0.8, 0.02, D * 0.66], [gx, h, 0], { flat: true });
  for (const o of [-0.2, 0.2]) b.torus('#6a707c', 0.12, 0.015, [gx + o, h + 0.025, 0], { rot: [Math.PI / 2, 0, 0] });
  b.cyl('#f3d9a4', 0.17, 0.15, 0.17, [gx + 0.2, h + 0.03, 0], 14);
  b.cyl('#e9c98a', 0.175, 0.175, 0.03, [gx + 0.2, h + 0.2, 0], 14);
  b.ball(DARK, 0.03, [gx + 0.2, h + 0.23, 0]);
  if (r() < 2) smallPlant(b, sx - 0.55, h, -0.22);
}

function desk(b: ModelBuilder, L: number, D: number, h: number, r: Rand, chairs: boolean): void {
  b.soft(WOOD_PALE, [L - 0.06, 0.06, D - 0.06], [0, h - 0.06, 0], 0.025);
  b.box(WHITE, [L - 0.2, h - 0.14, 0.04], [0, 0.06, -D / 2 + 0.12]);
  const seats = Math.max(1, Math.round(L / 1.7));
  for (let i = 0; i <= seats; i++) b.box(WHITE, [0.05, h - 0.06, D - 0.16], [-L / 2 + 0.08 + (i / seats) * (L - 0.16), 0, 0]);
  for (let i = 0; i < seats; i++) {
    const x = -L / 2 + ((i + 0.5) / seats) * L;
    b.soft('#eceff2', [0.32, h - 0.1, D - 0.3], [x + Math.min(0.5, L / seats / 2 - 0.24), 0.02, -0.02], 0.02);
    const mz = Math.max(-D / 2 + 0.2, -0.26);
    b.soft(DARK, [0.62, 0.38, 0.035], [x, h + 0.1, mz], 0.012);
    b.box(pick(r, ['#bfe0f2', '#d9ecd2', '#f3e3c6', '#cfd8f0']), [0.56, 0.31, 0.01], [x, h + 0.135, mz + 0.022], { glow: 1.4, flat: true });
    b.box('#5b8fbf', [0.24, 0.03, 0.012], [x - 0.12, h + 0.38, mz + 0.024], { glow: 1, flat: true });
    b.cyl(DARK, 0.03, 0.09, 0.11, [x, h, mz - 0.01], 8);
    const kz = Math.min(D / 2 - 0.14, 0.16);
    b.soft('#f1f2f4', [0.42, 0.025, 0.14], [x - 0.02, h, kz], 0.01);
    b.soft('#d9dce1', [0.08, 0.03, 0.11], [x + 0.29, h, kz], 0.012);
    const k = Math.floor(r() * 5);
    if (k === 0) smallPlant(b, x - 0.42, h, mz + 0.05);
    else if (k === 1) lampSmall(b, x - 0.44, h, mz + 0.04);
    else if (k === 2) {
      b.box('#ffffff', [0.22, 0.03, 0.28], [x - 0.42, h, 0.02], { rot: [0, 0.2, 0], flat: true });
      b.box('#f7e6a4', [0.1, 0.012, 0.1], [x - 0.4, h + 0.03, 0.04], { flat: true });
    } else if (k === 3) for (let j = 0; j < 4; j++) b.box(pick(r, BOOKS), [0.05, 0.2 + r() * 0.05, 0.16], [x - 0.5 + j * 0.055, h, mz + 0.06]);
    mug(b, x + 0.42, h, mz + 0.16, pick(r, GOODS));
    if (chairs) officeChair(b, x + (r() - 0.5) * 0.16, D / 2 + 0.16 + r() * 0.08, pick(r, ['#6f8297', '#7d9686', '#8f8296', '#55606f']));
  }
}

function counter(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  b.box(DARK, [L - 0.16, 0.08, D - 0.16], [0, 0, 0]);
  b.box(WOOD, [L - 0.06, h - 0.13, D - 0.08], [0, 0.07, 0]);
  for (let x = -L / 2 + 0.25; x < L / 2 - 0.1; x += 0.25) b.box(WOOD_DARK, [0.02, h - 0.2, 0.012], [x, 0.1, D / 2 - 0.035], { flat: true });
  b.soft('#f3ece0', [L, 0.07, D], [0, h - 0.06, 0], 0.025);
  const slots = Math.max(1, Math.floor(L / 1.3));
  const register = Math.floor(r() * slots);
  for (let i = 0; i < slots; i++) {
    const x = -L / 2 + ((i + 0.5) / slots) * L;
    if (i === register) {
      b.soft(DARK, [0.34, 0.09, 0.3], [x, h, -0.04], 0.02);
      b.soft(DARK, [0.32, 0.24, 0.03], [x, h + 0.12, -0.1], 0.01, { rot: [-0.25, 0, 0] });
      b.box('#cfe8f2', [0.27, 0.18, 0.012], [x, h + 0.155, -0.077], { rot: [-0.25, 0, 0], glow: 1.4, flat: true });
      b.soft('#f2c14e', [0.12, 0.12, 0.02], [x + 0.32, h, 0.12], 0.01);
      continue;
    }
    const k = Math.floor(r() * 4);
    if (k === 0) {
      // 진열장: 빵·케이크
      b.box('#dfeaf0', [0.86, 0.32, D * 0.55], [x, h, -0.05], { flat: true, glow: 0.4 });
      for (let j = 0; j < 4; j++) b.soft(pick(r, ['#d9a066', '#e9c08a', '#f4d3c4', '#b9764c']), [0.15, 0.09, 0.15], [x - 0.3 + j * 0.2, h + 0.32, -0.05], 0.04);
    } else if (k === 1) {
      smallPlant(b, x, h, 0, 1.4);
    } else if (k === 2) {
      b.soft(STEEL, [0.46, 0.34, 0.34], [x, h, -0.06], 0.04);
      b.box(DARK, [0.34, 0.05, 0.2], [x, h + 0.02, 0.1]);
      mug(b, x - 0.08, h + 0.05, 0.12, '#ffffff');
      mug(b, x + 0.08, h + 0.05, 0.12, '#ffffff');
    } else {
      b.soft('#efe3cc', [0.3, 0.05, 0.22], [x, h, 0], 0.02);
      for (let j = 0; j < 3; j++) mug(b, x - 0.1 + j * 0.1, h + 0.05, 0, pick(r, GOODS));
    }
  }
}

function table(b: ModelBuilder, w: number, d: number, h: number, r: Rand, sides: readonly boolean[], reading: boolean): void {
  const round = w === d && w <= 2 && !reading;
  if (round) {
    b.cyl(WOOD_PALE, w / 2 - 0.05, w / 2 - 0.07, 0.06, [0, h - 0.06, 0], 22);
    b.cyl(DARK, 0.05, 0.06, h - 0.06, [0, 0, 0], 8);
    b.cyl(DARK, w * 0.2, w * 0.24, 0.04, [0, 0, 0], 14);
  } else {
    b.soft(reading ? WOOD : WOOD_PALE, [w - 0.06, 0.07, d - 0.06], [0, h - 0.07, 0], 0.03);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(WOOD_DARK, [0.07, h - 0.07, 0.07], [sx * (w / 2 - 0.14), 0, sz * (d / 2 - 0.14)]);
  }
  const seat = pick(r, ['#d9a08b', '#8fa9a0', '#e0c391', '#a8a0bf']);
  const [s, e, n, wst] = sides;
  const along = (len: number, place: (t: number) => void) => {
    const k = Math.max(1, Math.round(len / 1.2));
    for (let i = 0; i < k; i++) place(-len / 2 + ((i + 0.5) / k) * len);
  };
  if (s) along(w, (x) => chair(b, x, d / 2 + 0.14, -1, seat));
  if (n) along(w, (x) => chair(b, x, -d / 2 - 0.14, 1, seat));
  // 동·서쪽 의자는 등받이 방향만 다르다
  const sideChair = (x: number, z: number, dir: -1 | 1) => {
    b.soft(seat, [0.4, 0.06, 0.42], [x, 0.3, z], 0.03);
    for (const [dx, dz] of [[-0.16, -0.17], [0.16, -0.17], [-0.16, 0.17], [0.16, 0.17]] as const) b.box(WOOD_DARK, [0.04, 0.3, 0.04], [x + dx, 0, z + dz]);
    b.soft(WOOD_DARK, [0.045, 0.34, 0.42], [x + dir * 0.2, 0.38, z], 0.02);
  };
  if (e && d <= 3) along(d, (z) => sideChair(w / 2 + 0.14, z, 1));
  if (wst && d <= 3) along(d, (z) => sideChair(-w / 2 - 0.14, z, -1));
  if (reading) {
    for (let x = -w / 2 + 0.6; x < w / 2 - 0.2; x += 1.6) {
      lampSmall(b, x, h, 0, '#bfe6c3');
      b.box(pick(r, BOOKS), [0.2, 0.05, 0.26], [x + 0.45, h, 0.16], { rot: [0, r() - 0.5, 0], flat: true });
      b.box('#fffaf0', [0.32, 0.02, 0.22], [x + 0.4, h, -0.2], { flat: true });
    }
    return;
  }
  const n2 = Math.max(1, Math.round((w * d) / 2));
  for (let i = 0; i < n2; i++) {
    const x = (r() - 0.5) * (w - 0.7);
    const z = (r() - 0.5) * (d - 0.7);
    const k = Math.floor(r() * 4);
    if (k < 2) {
      b.cyl('#ffffff', 0.09, 0.06, 0.02, [x, h, z], 10);
      mug(b, x, h + 0.015, z, pick(r, ['#ffffff', '#f2c14e', '#81b29a']));
    } else if (k === 2) smallPlant(b, x, h, z, 0.9);
    else b.box('#fbf5e6', [0.16, 0.12, 0.1], [x, h, z]);
  }
}

/** 물건이 가득한 진열대: 앞뒤 모두 (마트 통로) */
function shelf(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  b.box('#efe9df', [L - 0.06, h, 0.06], [0, 0, 0]);
  const rows = 3;
  for (let k = 0; k < rows; k++) {
    const y = 0.06 + (k / rows) * (h - 0.1);
    const depth = D - 0.1 - k * 0.12;
    b.box('#d9d2c6', [L - 0.04, 0.035, depth], [0, y, 0]);
    for (const side of [-1, 1]) {
      const z = side * (depth / 2 - 0.13);
      b.box(side > 0 ? '#e8795c' : '#d9d2c6', [L - 0.04, 0.05, 0.015], [0, y - 0.01, side * (depth / 2 + 0.005)], { flat: true });
      let x = -L / 2 + 0.12;
      while (x < L / 2 - 0.14) {
        // 같은 물건이 서너 개씩 줄지어 선다
        const c = pick(r, GOODS);
        const w = 0.1 + r() * 0.07;
        const gh = 0.13 + r() * 0.1;
        const can = r() < 0.35;
        const n = 2 + Math.floor(r() * 3);
        for (let i = 0; i < n && x < L / 2 - 0.1; i++) {
          if (can) b.cyl(c, w * 0.42, w * 0.42, gh, [x + w / 2, y + 0.035, z], 7);
          else b.box(c, [w * 0.88, gh, 0.17], [x + w / 2, y + 0.035, z]);
          x += w;
        }
        x += 0.03;
      }
    }
  }
  for (const x of [-L / 2 + 0.02, L / 2 - 0.02]) b.box('#c9c1b4', [0.05, h + 0.06, D * 0.6], [x, 0, 0]);
  b.box('#fbf5e6', [Math.min(1.2, L - 0.3), 0.16, 0.03], [0, h + 0.03, 0], { glow: 0.6, flat: true });
}

function bookshelf(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  b.box(WOOD_DARK, [L - 0.04, h, 0.06], [0, 0, -D / 2 + 0.12]);
  const rows = 4;
  for (let k = 0; k <= rows; k++) b.box(WOOD, [L - 0.04, 0.045, D - 0.2], [0, (k / rows) * (h - 0.045), 0]);
  for (let x = -L / 2 + 0.03; x <= L / 2; x += Math.max(0.94, (L - 0.06) / Math.max(1, Math.round(L)))) b.box(WOOD, [0.05, h, D - 0.2], [x, 0, 0]);
  for (let k = 0; k < rows; k++) {
    const y = (k / rows) * (h - 0.045) + 0.045;
    const room = h / rows - 0.08;
    {
      let x = -L / 2 + 0.1;
      while (x < L / 2 - 0.12) {
        const w = 0.045 + r() * 0.045;
        if (r() < 0.06) {
          x += 0.16;
          continue;
        }
        const bh = room * (0.66 + r() * 0.3);
        b.box(pick(r, BOOKS), [w * 0.92, bh, 0.24], [x + w / 2, y, D / 2 - 0.26], r() < 0.08 ? { rot: [0, 0, 0.2] } : undefined);
        x += w;
      }
    }
  }
  if (L >= 2) smallPlant(b, L / 2 - 0.4, h, 0, 1.3);
}

function rack(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  const lines = D >= 1.8 ? [-D / 4, D / 4] : [0];
  for (const z of lines) {
    b.box(STEEL, [L - 0.14, 0.035, 0.035], [0, h - 0.03, z]);
    for (const x of [-L / 2 + 0.1, L / 2 - 0.1]) {
      b.box(STEEL, [0.035, h, 0.035], [x, 0, z]);
      b.box(DARK, [0.05, 0.04, 0.46], [x, 0, z]);
    }
    const base = Math.floor(r() * CLOTHES.length);
    let i = 0;
    for (let x = -L / 2 + 0.2; x < L / 2 - 0.16; x += 0.115, i++) {
      const c = CLOTHES[(base + Math.floor(i / 4)) % CLOTHES.length]!;
      const len = 0.46 + ((i * 7) % 5) * 0.045;
      b.soft(c, [0.075, len, 0.4], [x, h - 0.09 - len, z], 0.03);
      b.box(c, [0.06, 0.05, 0.2], [x, h - 0.1, z], { flat: true });
    }
  }
}

function partition(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  const thin = Math.min(D, L) >= 1;
  const d = thin ? 0.12 : D - 0.06;
  const long = L >= D;
  const w = long ? L : d;
  const dd = long ? d : D;
  b.soft(pick(r, ['#c9d3d8', '#d8cfc2', '#cdd8cb']), [w, h - 0.06, dd], [0, 0.03, 0], 0.03);
  b.box('#f3ece0', [w + 0.01, 0.05, dd + 0.03], [0, h - 0.04, 0]);
  if (long) {
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.7) {
      if (r() < 0.55) b.box(pick(r, ['#f7e6a4', '#ffffff', '#f4a9a8', '#bfe0f2']), [0.14, 0.14, 0.01], [x, h * (0.45 + r() * 0.25), dd / 2 + 0.006], { flat: true });
    }
  }
}

function bed(b: ModelBuilder, w: number, d: number, h: number): void {
  b.soft(WOOD, [w - 0.06, h * 0.55, d - 0.06], [0, 0, 0], 0.05);
  b.soft(WOOD, [w - 0.04, h + 0.42, 0.12], [0, 0, -d / 2 + 0.09], 0.05);
  b.soft('#fdf8ee', [w - 0.14, h * 0.62, d - 0.22], [0, h * 0.42, 0.04], 0.08);
  const n = w >= 2 ? 2 : 1;
  for (let i = 0; i < n; i++) b.soft('#ffffff', [Math.min(0.72, w / n - 0.2), 0.15, 0.4], [(i - (n - 1) / 2) * (w / n - 0.06), h, -d / 2 + 0.46], 0.07);
  b.soft('#9db7cf', [w - 0.08, 0.13, d * 0.62], [0, h - 0.02, d * 0.17], 0.06);
  b.soft('#f3ead9', [w - 0.07, 0.15, 0.3], [0, h - 0.02, -d * 0.13], 0.07);
  b.soft('#e7b79c', [w - 0.05, 0.14, 0.4], [0, h - 0.005, d * 0.33], 0.06);
}

function sofa(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  const c = '#d9a795';
  b.soft('#c99685', [L - 0.06, 0.24, D - 0.08], [0, 0.04, 0], 0.08);
  b.soft(c, [L - 0.06, h + 0.22, 0.26], [0, 0.06, -D / 2 + 0.17], 0.1);
  for (const x of [-L / 2 + 0.15, L / 2 - 0.15]) b.soft(c, [0.24, h + 0.06, D - 0.1], [x, 0.05, 0], 0.09);
  const n = Math.max(1, Math.round((L - 0.5) / 0.95));
  const cw = (L - 0.54) / n;
  for (let i = 0; i < n; i++) b.soft('#e6bba9', [cw - 0.03, 0.17, D - 0.36], [-L / 2 + 0.27 + cw * (i + 0.5), 0.26, 0.1], 0.07);
  b.soft(pick(r, ['#f2d08a', '#9db7a4']), [0.36, 0.34, 0.14], [-L / 2 + 0.52, 0.42, -D / 2 + 0.42], 0.07, { rot: [-0.3, 0.2, 0] });
  if (L >= 2.5) b.soft('#f5ede0', [0.34, 0.32, 0.14], [L / 2 - 0.52, 0.42, -D / 2 + 0.42], 0.07, { rot: [-0.3, -0.2, 0] });
}

function vending(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  const n = Math.max(1, Math.round(L));
  const hh = h + 0.45;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    b.soft(['#e27d72', '#6f9fc7', '#7fb597'][i % 3]!, [L / n - 0.08, hh, D - 0.14], [x, 0, 0], 0.05);
    b.box('#eaf6fd', [L / n - 0.26, hh * 0.56, 0.02], [x, hh * 0.36, D / 2 - 0.06], { glow: 1.8, flat: true });
    for (let k = 0; k < 3; k++) for (let j = 0; j < 5; j++) b.cyl(pick(r, GOODS), 0.045, 0.045, 0.14, [x - 0.24 + j * 0.12, hh * 0.4 + k * 0.27, D / 2 - 0.03], 7, { glow: 0.5, flat: true });
    b.box(DARK, [L / n - 0.3, 0.15, 0.03], [x, 0.16, D / 2 - 0.06], { flat: true });
  }
}

function washer(b: ModelBuilder, L: number, D: number, h: number): void {
  const n = Math.max(1, Math.round(L));
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    b.soft('#f7f8fa', [L / n - 0.06, h, D - 0.12], [x, 0, 0], 0.05);
    b.cyl(STEEL, 0.29, 0.29, 0.05, [x, h * 0.4 - 0.025, D / 2 - 0.05], 18, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.cyl('#7fa3b8', 0.22, 0.22, 0.06, [x, h * 0.4 - 0.03, D / 2 - 0.04], 16, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.box('#dfe5ea', [L / n - 0.12, 0.13, 0.02], [x, h - 0.17, D / 2 - 0.055], { flat: true });
    b.cyl('#8f97a1', 0.045, 0.045, 0.03, [x + 0.22, h - 0.12, D / 2 - 0.04], 8, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.box('#86e0b0', [0.12, 0.04, 0.02], [x - 0.18, h - 0.13, D / 2 - 0.045], { glow: 1.6, flat: true });
  }
}

/** 냉장고·조리대: 칸마다 번갈아 */
function appliance(b: ModelBuilder, L: number, D: number, h: number, r: Rand): void {
  const n = Math.max(1, Math.round(L));
  const start = Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    const w = L / n - 0.05;
    if ((i + start) % 3 === 0) {
      b.soft('#eef1f2', [w, h + 0.5, D - 0.1], [x, 0, 0], 0.05);
      b.box('#d4d9dd', [w - 0.02, 0.02, 0.015], [x, (h + 0.5) * 0.62, D / 2 - 0.045], { flat: true });
      for (const y of [0.42, 0.7]) b.box('#a8afb7', [0.035, 0.22, 0.04], [x - w / 2 + 0.12, (h + 0.5) * y, D / 2 - 0.03], { flat: true });
      b.box('#f2c14e', [0.09, 0.09, 0.012], [x + 0.12, (h + 0.5) * 0.76, D / 2 - 0.042], { flat: true });
    } else {
      b.box('#e7dccb', [w, h * 0.68, D - 0.1], [x, 0, 0]);
      b.soft('#f7f3ec', [w + 0.05, 0.06, D - 0.04], [x, h * 0.68, 0], 0.02);
      b.box('#cbbca6', [w - 0.12, 0.02, 0.015], [x, h * 0.44, D / 2 - 0.045], { flat: true });
      if ((i + start) % 3 === 1) {
        b.box('#b9c0c7', [w * 0.62, 0.02, D * 0.5], [x, h * 0.68 + 0.055, 0.02], { flat: true });
        b.cyl(STEEL, 0.02, 0.02, 0.24, [x, h * 0.74, -D * 0.28], 6);
      } else {
        b.box(DARK, [w * 0.74, 0.02, D * 0.6], [x, h * 0.68 + 0.055, 0], { flat: true });
        b.cyl('#e27d72', 0.15, 0.13, 0.16, [x - 0.1, h * 0.68 + 0.07, 0], 12);
        b.cyl('#f7f3ec', 0.155, 0.155, 0.025, [x - 0.1, h * 0.68 + 0.23, 0], 12);
      }
    }
  }
}

function grill(b: ModelBuilder, w: number, d: number, h: number, r: Rand, sides: readonly boolean[]): void {
  b.soft('#a8765a', [w - 0.06, 0.08, d - 0.06], [0, h - 0.08, 0], 0.03);
  b.box(DARK, [w * 0.4, h - 0.08, d * 0.4], [0, 0, 0]);
  const n = Math.max(1, Math.round(w / 2.2));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) / n) * w;
    b.cyl('#4a4d55', 0.32, 0.32, 0.05, [x, h - 0.01, 0], 18);
    b.cyl('#e9744a', 0.25, 0.25, 0.02, [x, h + 0.03, 0], 16, { glow: 1.6, flat: true });
    for (let k = -2; k <= 2; k++) b.box('#6b6f78', [0.03, 0.02, 0.5], [x + k * 0.1, h + 0.045, 0], { flat: true });
    for (let k = 0; k < 4; k++) b.soft(pick(r, ['#b5654d', '#c97a5e', '#9c5140']), [0.13, 0.035, 0.08], [x - 0.14 + (k % 2) * 0.24, h + 0.06, -0.1 + Math.floor(k / 2) * 0.18], 0.015, { flat: true });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      const px = x + Math.cos(a) * Math.min(0.78, w / n / 2 - 0.14);
      const pz = Math.sin(a) * Math.min(0.62, d / 2 - 0.14);
      b.cyl('#fdfaf2', 0.1, 0.07, 0.035, [px, h, pz], 10);
      b.ball(pick(r, ['#d9583f', '#8fbf5f', '#f2c14e', '#f3ece0']), 0.06, [px, h + 0.04, pz], { flat: true }, [1, 0.5, 1], 0);
    }
    // 연기 빨아들이는 관
    b.cyl(STEEL, 0.09, 0.2, 0.18, [x, h + 1.0, 0], 12, { flat: true });
    b.cyl(STEEL, 0.07, 0.07, 1.4, [x, h + 1.18, 0], 10, { flat: true });
  }
  const stool = (x: number, z: number) => {
    b.cyl('#d9705c', 0.19, 0.19, 0.07, [x, 0.27, z], 12);
    b.cyl('#c2c7ce', 0.17, 0.2, 0.27, [x, 0, z], 10);
  };
  const [s, , nn] = sides;
  for (let x = -w / 2 + 0.6; x < w / 2; x += 1.1) {
    if (s) stool(x, d / 2 + 0.16);
    if (nn) stool(x, -d / 2 - 0.16);
  }
}

function pottedPlant(b: ModelBuilder, kind: number, h: number): void {
  if (kind === 0) {
    b.cyl('#f3ece0', 0.2, 0.15, 0.32, [0, 0, 0], 12);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      b.ball(LEAF[i % 3]!, 0.2, [Math.cos(a) * 0.17, 0.52 + (i % 3) * h * 0.22, Math.sin(a) * 0.17], { wind: 0.012, flat: true }, [1.1, 0.55, 1.1], 1);
    }
  } else if (kind === 1) {
    b.soft('#c98663', [0.36, 0.3, 0.36], [0, 0, 0], 0.05);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      b.cone(i % 2 ? '#8fbb78' : '#6a9a62', 0.055, h * (0.6 + (i % 3) * 0.18), [Math.cos(a) * 0.1, 0.28, Math.sin(a) * 0.1], 4, { wind: 0.012, rot: [Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22] });
    }
  } else {
    b.cyl('#a9b8b0', 0.19, 0.16, 0.34, [0, 0, 0], 12);
    b.cyl('#a98463', 0.03, 0.04, h * 0.6, [0, 0.3, 0], 6);
    for (let i = 0; i < 6; i++) b.ball(LEAF[i % 3]!, 0.21, [Math.cos(i) * 0.14, 0.42 + h * 0.55 + (i % 2) * 0.12, Math.sin(i) * 0.14], { wind: 0.014, flat: true }, [1, 0.9, 1], 1);
  }
}

export interface FurnitureSpec {
  id: string;
  w: number;
  d: number;
  h: number;
  seed: number;
  face: Face;
  /** 남·동·북·서쪽 가장자리로 사람이 다닐 수 있는지 (의자를 놓을 쪽) */
  open: readonly [boolean, boolean, boolean, boolean];
  /** 의자를 놓는다 */
  chairs: boolean;
}

/** 모형이 있는 가구 타일 */
export const FURNITURE = new Set(['desk', 'partition', 'counter', 'shelf', 'rack', 'table', 'readingTable', 'grill', 'bed', 'sofa', 'plant', 'bookshelf', 'vending', 'washer', 'appliance', 'piano', 'sinkCounter', 'kitchen']);

/** 원점은 가구 가운데 바닥. 돌리는 것까지 끝낸 모형 */
export function furnitureModel(s: FurnitureSpec): { model: Model; rot: number } {
  const b = new ModelBuilder();
  const r = rng(s.seed);
  const rot = FACE_ROT[s.face];
  const L = s.face % 2 === 0 ? s.w : s.d;
  const D = s.face % 2 === 0 ? s.d : s.w;
  switch (s.id) {
    case 'piano':
      piano(b, L, D, s.h);
      return { model: b.build(), rot };
    case 'sinkCounter':
      sinkCounter(b, L, D, s.h);
      return { model: b.build(), rot };
    case 'kitchen':
      kitchen(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'desk':
      desk(b, L, D, s.h, r, s.chairs && s.open[s.face]!);
      return { model: b.build(), rot };
    case 'counter':
      counter(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'shelf':
      shelf(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'bookshelf':
      bookshelf(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'rack':
      rack(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'vending':
      vending(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'washer':
      washer(b, L, D, s.h);
      return { model: b.build(), rot };
    case 'appliance':
      appliance(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'sofa':
      sofa(b, L, D, s.h, r);
      return { model: b.build(), rot };
    case 'table':
    case 'readingTable':
      table(b, s.w, s.d, s.h, r, s.chairs ? s.open : [false, false, false, false], s.id === 'readingTable');
      return { model: b.build(), rot: 0 };
    case 'grill':
      grill(b, s.w, s.d, s.h, r, s.chairs ? s.open : [false, false, false, false]);
      return { model: b.build(), rot: 0 };
    case 'partition':
      partition(b, s.w, s.d, s.h, r);
      return { model: b.build(), rot: 0 };
    case 'bed':
      bed(b, s.w, s.d, s.h);
      return { model: b.build(), rot: 0 };
    case 'plant':
      pottedPlant(b, s.seed % 3, s.h);
      return { model: b.build(), rot: 0 };
    default:
      throw new Error(`3D 가구 모형이 없다: ${s.id}`);
  }
}

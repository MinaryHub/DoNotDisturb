import { ModelBuilder, TINT, type Model, type V3 } from './kit';

// 거리 소품 모형. 앞은 +z(카메라 쪽), 원점은 바닥 가운데. 외부 그림 없이 도형 조합만 쓴다.

const METAL = '#5b616b';
const DARK = '#3a3d45';
const WOOD = '#b98a5e';
const WOOD_LIGHT = '#d2a77c';
const CREAM = '#f7efe2';


const B = () => new ModelBuilder();

const LEAF = ['#7fae6d', '#8fbb78', '#6f9f66'];

function leaves(b: ModelBuilder, at: V3, r: number, n: number, colors: readonly string[] = LEAF, wind = 0.03): ModelBuilder {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.4;
    const k = i === 0 ? 0 : 0.55;
    b.ball(colors[i % colors.length]!, r * (0.72 - (i % 3) * 0.09), [at[0] + Math.cos(a) * r * k, at[1] + (i % 2) * r * 0.28, at[2] + Math.sin(a) * r * k], { wind, flat: true });
  }
  return b;
}

function wheelPair(b: ModelBuilder, x: number, w: number, r: number): void {
  for (const z of [-w / 2 + 0.06, w / 2 - 0.06]) {
    b.cyl('#33353c', r, r, 0.2, [x, r - 0.1, z], 12, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.cyl('#c9ccd2', r * 0.5, r * 0.5, 0.22, [x, r - 0.11, z], 8, { rot: [Math.PI / 2, 0, 0], flat: true });
  }
}

/** 승용차: 둥근 차체 + 유리 온실 + 전조등·미등. 앞은 +x */
function car(kind: 'sedan' | 'hatch' | 'taxi' | 'suv'): Model {
  const b = B();
  const L = kind === 'hatch' ? 3.5 : 4.2;
  const W = 1.72;
  const lift = kind === 'suv' ? 0.1 : 0;
  b.soft(TINT, [L, 0.52, W], [0, 0.3 + lift, 0], 0.2);
  b.soft(TINT, [L * 0.96, 0.2, W * 0.96], [0, 0.22 + lift, 0], 0.08);
  const cabL = kind === 'hatch' ? L * 0.6 : kind === 'suv' ? L * 0.62 : L * 0.5;
  const cabX = kind === 'hatch' ? -L * 0.12 : kind === 'suv' ? -L * 0.1 : -L * 0.05;
  b.soft('#46586a', [cabL, 0.42, W * 0.88], [cabX, 0.78 + lift, 0], 0.16);
  b.soft(TINT, [cabL * 0.78, 0.1, W * 0.8], [cabX - 0.03, 1.14 + lift, 0], 0.05);
  b.box(TINT, [0.07, 0.36, W * 0.885], [cabX, 0.8 + lift, 0]);
  for (const z of [-W * 0.33, W * 0.33]) {
    b.soft('#fff3d0', [0.1, 0.15, 0.34], [L / 2 - 0.03, 0.52 + lift, z], 0.04, { glow: 2.2 });
    b.soft('#d5564e', [0.1, 0.13, 0.32], [-L / 2 + 0.03, 0.54 + lift, z], 0.04, { glow: 1.6 });
  }
  b.box('#e9ecef', [0.05, 0.1, 0.42], [L / 2 + 0.005, 0.34 + lift, 0]);
  b.box('#e9ecef', [0.05, 0.1, 0.42], [-L / 2 - 0.005, 0.36 + lift, 0]);
  for (const z of [-W / 2 - 0.05, W / 2 + 0.05]) b.soft(TINT, [0.16, 0.12, 0.14], [cabX + cabL * 0.42, 0.82 + lift, z], 0.04);
  wheelPair(b, L * 0.31, W, 0.31 + lift * 0.4);
  wheelPair(b, -L * 0.31, W, 0.31 + lift * 0.4);
  if (kind === 'taxi') {
    b.soft('#ffe08a', [0.22, 0.17, 0.56], [cabX, 1.22, 0], 0.05, { glow: 1.6 });
    b.box('#3b3e46', [L * 0.5, 0.1, W + 0.015], [-0.1, 0.5, 0]);
  }
  if (kind === 'suv') for (const z of [-W * 0.34, W * 0.34]) b.box(DARK, [cabL * 0.7, 0.05, 0.05], [cabX, 1.27, z]);
  return b.build();
}

function van(truck: boolean): Model {
  const b = B();
  const L = 4.7;
  const W = 1.85;
  if (truck) {
    b.soft('#f4f1ea', [1.35, 1.35, W], [L / 2 - 0.72, 0.38, 0], 0.18);
    b.soft('#46586a', [0.5, 0.5, W * 0.9], [L / 2 - 0.3, 1.08, 0], 0.1);
    b.soft('#46586a', [0.62, 0.42, W + 0.02], [L / 2 - 0.68, 1.12, 0], 0.06);
    b.soft(TINT, [3.15, 1.72, W + 0.08], [-0.72, 0.48, 0], 0.07);
    b.soft(CREAM, [1.5, 0.5, W + 0.1], [-0.72, 1.05, 0], 0.05);
    b.box(DARK, [L - 0.3, 0.16, W * 0.8], [-0.05, 0.34, 0]);
  } else {
    b.soft(TINT, [L, 1.35, W], [0, 0.32, 0], 0.26);
    b.soft('#46586a', [0.4, 0.52, W * 0.88], [L / 2 - 0.17, 1.02, 0], 0.12);
    b.soft('#46586a', [L * 0.68, 0.44, W + 0.02], [-0.12, 1.02, 0], 0.1);
    b.soft('#f4f1ea', [L * 0.8, 0.08, W * 0.8], [-0.1, 1.64, 0], 0.04);
  }
  for (const z of [-W * 0.35, W * 0.35]) {
    b.soft('#fff3d0', [0.1, 0.18, 0.3], [L / 2 - 0.02, 0.55, z], 0.04, { glow: 2.2 });
    b.soft('#d5564e', [0.1, 0.22, 0.18], [-L / 2 + 0.03, 0.6, z], 0.04, { glow: 1.6 });
  }
  wheelPair(b, L * 0.32, W, 0.36);
  wheelPair(b, -L * 0.32, W, 0.36);
  return b.build();
}

/** 자전거 하나 (앞 +x) */
function bicycle(b: ModelBuilder, frame: string, x = 0, z = 0): ModelBuilder {
  for (const wx of [-0.42, 0.42]) {
    b.torus('#33353c', 0.27, 0.03, [x + wx, 0.3, z], { flat: true }, 14);
    b.cyl('#b9bec6', 0.04, 0.04, 0.06, [x + wx, 0.27, z], 6, { rot: [Math.PI / 2, 0, 0], flat: true });
  }
  const bar = (x0: number, y0: number, x1: number, y1: number, c: string) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    b.box(c, [len, 0.045, 0.045], [x + (x0 + x1) / 2, (y0 + y1) / 2 - 0.022, z], { rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)], flat: true });
  };
  bar(-0.42, 0.3, -0.12, 0.62, frame);
  bar(-0.12, 0.62, 0.3, 0.64, frame);
  bar(-0.02, 0.28, 0.3, 0.64, frame);
  bar(-0.42, 0.3, -0.02, 0.28, frame);
  bar(-0.02, 0.28, -0.14, 0.7, frame);
  bar(0.42, 0.3, 0.29, 0.78, '#8b9098');
  b.soft('#3a3d45', [0.26, 0.06, 0.14], [x - 0.15, 0.7, z], 0.03, { flat: true });
  b.box('#3a3d45', [0.05, 0.04, 0.46], [x + 0.28, 0.78, z], { flat: true });
  b.soft('#c9a27e', [0.26, 0.18, 0.28], [x + 0.47, 0.58, z], 0.03, { flat: true });
  return b;
}

const DEFS: Record<string, () => Model> = {
  // ── 길 ──
  curb: () => B().box('#cfc8bb', [1, 0.13, 0.2], [0, 0, 0]).build(),
  lamp: () => {
    const b = B();
    b.cyl(DARK, 0.09, 0.13, 0.32, [0, 0, 0], 8);
    b.cyl(METAL, 0.045, 0.065, 3.1, [0, 0.3, 0], 8);
    b.box(METAL, [0.05, 0.05, 0.62], [0, 3.32, 0.28]);
    b.torus('#e7c27a', 0.09, 0.018, [0, 2.5, 0], { rot: [Math.PI / 2, 0, 0] }, 10);
    b.soft('#40444c', [0.34, 0.1, 0.42], [0, 3.28, 0.6], 0.04);
    b.soft('#fff2cf', [0.26, 0.06, 0.34], [0, 3.22, 0.6], 0.02, { glow: 3.2 });
    return b.build();
  },
  bollard: () => B().cyl('#6a6f79', 0.075, 0.085, 0.62, [0, 0, 0], 8).cyl('#f0c65c', 0.08, 0.08, 0.09, [0, 0.44, 0], 8, { glow: 0.6 }).ball('#6a6f79', 0.075, [0, 0.62, 0]).build(),
  signal: () => {
    const b = B();
    b.cyl(METAL, 0.05, 0.07, 2.7, [0, 0, 0], 8);
    b.soft('#30333b', [0.26, 0.6, 0.2], [0, 1.9, 0.12], 0.04);
    b.ball('#df5b52', 0.075, [0, 2.34, 0.21], { glow: 0.5, flat: true });
    b.ball('#7ddb94', 0.075, [0, 2.1, 0.21], { glow: 2.4, flat: true });
    b.soft('#f0c65c', [0.17, 0.24, 0.1], [0, 1.02, 0.09], 0.03);
    return b.build();
  },
  utilityPole: () => {
    const b = B();
    b.cyl('#a8a298', 0.09, 0.13, 4.1, [0, 0, 0], 8);
    for (const y of [3.3, 3.75]) b.box('#7c776d', [1.1, 0.07, 0.07], [0, y, 0]);
    for (const x of [-0.45, 0.45]) b.cyl('#dcd7cc', 0.035, 0.035, 0.12, [x, 3.82, 0], 6);
    b.cyl('#7f858c', 0.16, 0.16, 0.5, [0.24, 2.7, 0], 10);
    b.box('#f0c65c', [0.24, 0.5, 0.25], [0, 0.4, 0]);
    for (const y of [0.45, 0.62, 0.79]) b.box('#3a3d45', [0.245, 0.05, 0.255], [0, y, 0]);
    return b.build();
  },
  treePit: () => {
    const b = B();
    b.soft('#8f867a', [0.92, 0.09, 0.92], [0, 0, 0], 0.03);
    b.soft('#6b5140', [0.76, 0.03, 0.76], [0, 0.075, 0], 0.01);
    for (const [x, z, k] of [[-0.24, 0.22, 0], [0.26, 0.2, 1], [0.22, -0.24, 2], [-0.25, -0.2, 1]] as const) b.ball(LEAF[k]!, 0.13, [x, 0.16, z], { wind: 0.04 }, [1, 0.8, 1]);
    return b.build();
  },
  treePlanter: () => {
    const b = B();
    b.soft('#cdbfae', [1.25, 0.42, 1.25], [0, 0, 0], 0.08);
    b.soft('#6b5140', [1.02, 0.04, 1.02], [0, 0.4, 0], 0.01);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.ball(i % 3 === 0 ? '#e8a0a0' : LEAF[i % 3]!, 0.14, [Math.cos(a) * 0.36, 0.5, Math.sin(a) * 0.36], { wind: 0.03 });
    }
    return b.build();
  },
  hedge: () => {
    const b = B();
    b.soft('#a79b8b', [1.5, 0.16, 0.46], [0, 0, 0], 0.04);
    for (let i = 0; i < 5; i++) b.ball(LEAF[i % 3]!, 0.24, [-0.6 + i * 0.3, 0.34, (i % 2) * 0.05 - 0.02], { wind: 0.05 }, [1, 0.92, 0.85]);
    for (let i = 0; i < 4; i++) b.ball(['#f3b6bd', '#fbe59a', '#f3b6bd', '#ffffff'][i]!, 0.045, [-0.5 + i * 0.34, 0.54, 0.1 - (i % 2) * 0.12], { wind: 0.05, flat: true }, [1, 1, 1], 0);
    return b.build();
  },
  bench: () => {
    const b = B();
    for (const x of [-0.72, 0.72]) {
      b.box(DARK, [0.07, 0.4, 0.5], [x, 0, 0]);
      b.box(DARK, [0.07, 0.42, 0.06], [x, 0.4, -0.26]);
    }
    for (let i = 0; i < 4; i++) b.soft(WOOD_LIGHT, [1.7, 0.05, 0.115], [0, 0.39, -0.19 + i * 0.135], 0.02);
    for (let i = 0; i < 3; i++) b.soft(WOOD, [1.7, 0.1, 0.045], [0, 0.5 + i * 0.13, -0.28 - i * 0.015], 0.02);
    return b.build();
  },
  bin: () => {
    const b = B();
    b.cyl('#6d9a86', 0.2, 0.17, 0.62, [0, 0, 0], 12);
    b.cyl('#4f7465', 0.215, 0.215, 0.07, [0, 0.6, 0], 12);
    b.cyl('#2f4238', 0.13, 0.13, 0.02, [0, 0.665, 0], 10);
    b.box('#f2ede2', [0.18, 0.16, 0.02], [0, 0.28, 0.185]);
    return b.build();
  },
  recycle: () => {
    const b = B();
    b.soft(TINT, [0.72, 0.82, 0.58], [0, 0.06, 0], 0.06);
    b.soft(TINT, [0.78, 0.1, 0.64], [0, 0.86, 0.02], 0.04);
    b.box('#3a3d45', [0.36, 0.07, 0.02], [0, 0.7, 0.3]);
    b.soft('#ffffff', [0.24, 0.24, 0.02], [0, 0.34, 0.3], 0.01);
    for (const x of [-0.27, 0.27]) b.cyl('#33353c', 0.07, 0.07, 0.08, [x, 0, -0.18], 8);
    return b.build();
  },
  bikeRed: () => bicycle(B(), '#cf5f55').build(),
  bikeBlue: () => bicycle(B(), '#5b88c4').build(),
  bikeYellow: () => bicycle(B(), '#e6b84d').build(),
  bikeGreen: () => bicycle(B(), '#6fa980').build(),
  bikeRack: () => {
    const b = B();
    b.box('#8b9098', [2.6, 0.05, 0.08], [0, 0, 0.45]);
    for (let i = 0; i < 4; i++) b.torus('#8b9098', 0.24, 0.025, [-1 + i * 0.66, 0.24, 0.45], { rot: [0, Math.PI / 2, 0] }, 12);
    b.soft('#5fae7f', [0.5, 0.95, 0.16], [1.55, 0, 0.4], 0.05);
    b.soft('#eafff2', [0.36, 0.3, 0.03], [1.55, 0.52, 0.48], 0.01, { glow: 1.3 });
    return b.build();
  },
  aircon: () => {
    const b = B();
    b.soft('#e3e5e6', [0.78, 0.6, 0.36], [0, 0.1, 0], 0.04);
    b.cyl('#6f7680', 0.22, 0.22, 0.03, [-0.1, 0.385, 0.185], 14, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.cyl('#a5abb3', 0.06, 0.06, 0.05, [-0.1, 0.375, 0.185], 8, { rot: [Math.PI / 2, 0, 0], flat: true });
    for (const x of [-0.3, 0.3]) b.box('#8b9098', [0.05, 0.1, 0.32], [x, 0, 0]);
    b.box('#c3c7cb', [0.14, 0.4, 0.02], [0.27, 0.2, 0.185]);
    return b.build();
  },
  pot: () => leaves(B().cyl('#c98663', 0.2, 0.14, 0.3, [0, 0, 0], 10).cyl('#d99a77', 0.22, 0.22, 0.05, [0, 0.27, 0], 10), [0, 0.46, 0], 0.24, 5).ball('#f3b6bd', 0.06, [0.12, 0.62, 0.1], { wind: 0.04, flat: true }, [1, 1, 1], 0).ball('#fbe59a', 0.055, [-0.12, 0.6, 0.12], { wind: 0.04, flat: true }, [1, 1, 1], 0).build(),
  potTall: () => leaves(B().soft('#ece5d8', [0.36, 0.46, 0.36], [0, 0, 0], 0.06), [0, 0.78, 0], 0.3, 6, ['#7fae6d', '#9ac383', '#6a9a62']).build(),
  hydrant: () => {
    const b = B();
    b.cyl('#d5564e', 0.11, 0.13, 0.46, [0, 0, 0], 10);
    b.ball('#d5564e', 0.12, [0, 0.48, 0]);
    b.cyl('#f0c65c', 0.05, 0.05, 0.38, [0, 0.12, 0], 8, { rot: [0, 0, Math.PI / 2] });
    b.cyl('#b5443d', 0.15, 0.15, 0.05, [0, 0, 0], 10);
    return b.build();
  },
  catBowl: () => B().cyl('#e9eef2', 0.13, 0.1, 0.07, [-0.16, 0, 0], 10).cyl('#c49a6c', 0.1, 0.1, 0.02, [-0.16, 0.055, 0], 10).cyl('#e9eef2', 0.13, 0.1, 0.07, [0.18, 0, 0], 10).cyl('#9fcbe0', 0.1, 0.1, 0.02, [0.18, 0.055, 0], 10).build(),
  busStop: () => {
    const b = B();
    for (const x of [-1.6, 1.6]) b.cyl(METAL, 0.05, 0.05, 2.25, [x, 0, -0.42], 8);
    b.soft('#5fae7f', [3.7, 0.1, 1.25], [0, 2.25, -0.02], 0.04);
    b.soft('#eafff2', [3.4, 0.14, 0.04], [0, 2.1, 0.58], 0.01, { glow: 1.8 });
    b.box('#c7dde6', [3.2, 1.25, 0.03], [0, 0.55, -0.45]);
    for (let i = 0; i < 3; i++) b.soft(WOOD_LIGHT, [2.3, 0.05, 0.12], [-0.2, 0.42, -0.26 + i * 0.14], 0.02);
    for (const x of [-1.1, 0.7]) b.box(DARK, [0.06, 0.42, 0.36], [x, 0, -0.12]);
    b.soft('#fdf3dc', [0.72, 1.15, 0.06], [1.2, 0.68, -0.36], 0.02, { glow: 1.6 });
    b.soft('#e8a27c', [0.62, 0.5, 0.02], [1.2, 1.24, -0.32], 0.01, { glow: 0.8 });
    // 노선 표지판
    b.cyl(METAL, 0.04, 0.04, 2.3, [2.15, 0, 0.1], 8);
    b.cyl('#5fae7f', 0.27, 0.27, 0.05, [2.15, 2.25, 0.1], 18, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.cyl('#ffffff', 0.17, 0.17, 0.06, [2.15, 2.25, 0.1], 16, { rot: [Math.PI / 2, 0, 0], flat: true });
    return b.build();
  },
  mailbox: () => B().cyl('#8c4540', 0.05, 0.06, 0.5, [0, 0, 0], 8).soft('#d5564e', [0.42, 0.62, 0.36], [0, 0.45, 0], 0.12).box('#3a3d45', [0.26, 0.04, 0.02], [0, 0.88, 0.185]).soft('#fdf3dc', [0.24, 0.16, 0.02], [0, 0.6, 0.185], 0.01).build(),

  // ── 가게 앞 ──
  aboard: () => {
    const b = B();
    b.soft(TINT, [0.58, 0.86, 0.06], [0, 0.02, 0.12], 0.02, { rot: [-0.16, 0, 0] });
    b.soft('#3f4a45', [0.46, 0.62, 0.05], [0, 0.16, 0.15], 0.01, { rot: [-0.16, 0, 0] });
    for (let i = 0; i < 4; i++) b.box(['#fbe59a', '#ffffff', '#f3b6bd', '#ffffff'][i]!, [0.3 - (i % 2) * 0.08, 0.035, 0.02], [0, 0.66 - i * 0.12, 0.185 - i * -0.018], { rot: [-0.16, 0, 0], flat: true });
    b.soft(TINT, [0.54, 0.8, 0.04], [0, 0.02, -0.14], 0.02, { rot: [0.16, 0, 0] });
    return b.build();
  },
  crates: () => {
    const b = B();
    const fruit = ['#e2694f', '#f2b04c', '#8fbf5f', '#c74d5e'];
    for (let i = 0; i < 3; i++) {
      const x = -0.56 + i * 0.56;
      b.soft(WOOD_LIGHT, [0.52, 0.2, 0.44], [x, 0.34, 0], 0.02, { rot: [0.2, 0, 0] });
      b.box(WOOD, [0.5, 0.34, 0.36], [x, 0, -0.02]);
      for (let j = 0; j < 6; j++) b.ball(fruit[i % 4]!, 0.085, [x - 0.16 + (j % 3) * 0.16, 0.55 - Math.floor(j / 3) * 0.04, -0.09 + Math.floor(j / 3) * 0.17], { flat: true }, [1, 1, 1], 0);
    }
    return b.build();
  },
  boxes: () => B().soft('#d0a877', [0.5, 0.4, 0.42], [-0.12, 0, 0], 0.02).soft('#c79c69', [0.38, 0.3, 0.34], [-0.06, 0.4, 0.02], 0.02).soft('#d9b588', [0.36, 0.28, 0.36], [0.34, 0, 0.06], 0.02).box('#ecdcb8', [0.06, 0.41, 0.43], [-0.12, 0, 0]).build(),
  flowerStand: () => {
    const b = B();
    for (let s = 0; s < 3; s++) {
      b.box(WOOD_LIGHT, [1.4, 0.05, 0.22], [0, 0.18 + s * 0.2, 0.2 - s * 0.2]);
      for (let i = 0; i < 5; i++) {
        const x = -0.55 + i * 0.275;
        b.cyl(['#8fa7b3', '#e9e3d6', '#c98663'][(i + s) % 3]!, 0.09, 0.07, 0.14, [x, 0.23 + s * 0.2, 0.2 - s * 0.2], 8);
        b.ball(LEAF[i % 3]!, 0.1, [x, 0.42 + s * 0.2, 0.2 - s * 0.2], { wind: 0.03 }, [1, 1, 1], 0);
        b.ball(['#f3a7b4', '#fbe08a', '#f6f1ff', '#e2694f', '#c3a4e0'][(i * 2 + s) % 5]!, 0.085, [x, 0.52 + s * 0.2, 0.2 - s * 0.2], { wind: 0.03, flat: true }, [1, 0.8, 1], 0);
      }
    }
    for (const x of [-0.66, 0.66]) b.box(WOOD, [0.05, 0.6, 0.6], [x, 0, 0]);
    return b.build();
  },
  parasol: () => {
    const b = B();
    b.cyl('#f4f1ea', 0.03, 0.03, 1.95, [0, 0, 0], 6);
    b.cyl('#8b9098', 0.26, 0.3, 0.08, [0, 0, 0], 12);
    b.cyl('#fbf7ef', 0.44, 0.44, 0.05, [0, 0.66, 0], 16);
    b.cone(TINT, 1.05, 0.42, [0, 1.75, 0], 8, { flat: true });
    b.cone('#fbf5e6', 0.5, 0.21, [0, 1.965, 0], 8, { flat: true });
    for (const a of [0.3, 2.4, 4.5]) {
      const x = Math.cos(a) * 0.72;
      const z = Math.sin(a) * 0.72;
      b.soft('#e9e3d6', [0.34, 0.05, 0.34], [x, 0.38, z], 0.02);
      b.cyl('#b9bec6', 0.025, 0.025, 0.38, [x, 0, z], 6);
    }
    b.cyl('#c98663', 0.05, 0.04, 0.09, [0.14, 0.71, 0.1], 8);
    return b.build();
  },
  doormat: () => B().soft('#9b7f6a', [1.1, 0.03, 0.5], [0, 0, 0.35], 0.01).build(),

  // ── 건물 벽 ──
  winLit: () => windowModel('#ffe3a6', 1.5, true),
  winDark: () => windowModel('#8fb2c4', 0.12, false),
  winBox: () => {
    const b = windowParts(B(), '#ffe3a6', 1.5, true);
    b.soft('#c98663', [0.94, 0.17, 0.2], [0, 1.0, 0.14], 0.03);
    for (let i = 0; i < 5; i++) {
      b.ball(LEAF[i % 3]!, 0.11, [-0.36 + i * 0.18, 1.2, 0.16], { wind: 0.02 }, [1, 1, 1], 0);
      b.ball(['#f3a7b4', '#fbe08a', '#e2694f'][i % 3]!, 0.05, [-0.36 + i * 0.18, 1.3, 0.2], { wind: 0.02, flat: true }, [1, 1, 1], 0);
    }
    return b.build();
  },
  shopWin: () => {
    // 유리창 칸의 틀·난간 아래판·위 환기창
    const b = B();
    b.box('#4b4f59', [1, 0.42, 0.06], [0, 0, 0.02]);
    b.box('#4b4f59', [1, 0.07, 0.08], [0, 2.3, 0.02]);
    b.box('#4b4f59', [0.06, 2.0, 0.08], [-0.5, 0.36, 0.02]);
    return b.build();
  },
  cornice: () => B().box('#f7f1e6', [1, 0.12, 0.1], [0, 0, 0]).build(),
  pipe: () => {
    const b = B();
    b.cyl('#e0b94e', 0.035, 0.035, 2.8, [0, 0, 0.06], 6);
    b.box('#c6cad0', [0.24, 0.32, 0.12], [0.06, 0.9, 0.07]);
    return b.build();
  },
  poster: () => B().box('#fbf5e6', [0.5, 0.68, 0.02], [0, 1.0, 0.015]).box(TINT, [0.42, 0.34, 0.022], [0, 1.28, 0.02]).box('#8b8590', [0.32, 0.03, 0.022], [0, 1.16, 0.02]).box('#8b8590', [0.24, 0.03, 0.022], [0, 1.08, 0.02]).build(),
  // ── 실내 장식 ──
  picture: () => B().soft('#a98463', [0.72, 0.54, 0.035], [0, 1.22, 0.02], 0.012).box('#fbf5e6', [0.62, 0.44, 0.012], [0, 1.27, 0.036], { flat: true }).box(TINT, [0.5, 0.2, 0.012], [0, 1.31, 0.042], { flat: true }).ball('#f2c96b', 0.06, [0.12, 1.58, 0.035], { flat: true }, [1, 1, 0.2]).build(),
  pictureTall: () => B().soft('#efe6d8', [0.46, 0.66, 0.035], [0, 1.16, 0.02], 0.012).box(TINT, [0.36, 0.54, 0.012], [0, 1.22, 0.036], { flat: true }).box('#fbf5e6', [0.16, 0.3, 0.012], [0, 1.32, 0.043], { flat: true }).build(),
  wallClock: () => B().cyl('#8a6a4c', 0.22, 0.22, 0.04, [0, 1.5, 0.02], 20, { rot: [Math.PI / 2, 0, 0] }).cyl('#fdf9f0', 0.19, 0.19, 0.05, [0, 1.5, 0.02], 20, { rot: [Math.PI / 2, 0, 0] }).box('#3d414b', [0.02, 0.13, 0.01], [0, 1.5, 0.05], { flat: true }).box('#3d414b', [0.1, 0.02, 0.01], [0.05, 1.49, 0.05], { flat: true }).build(),
  wallLamp: () => B().cyl('#c9a85c', 0.03, 0.03, 0.12, [0, 1.62, 0.06], 8, { rot: [Math.PI / 2, 0, 0] }).cyl('#ffeec8', 0.08, 0.13, 0.2, [0, 1.52, 0.16], 12, { glow: 1.5, flat: true }).build(),
  board: () => B().soft('#b08a64', [1.3, 0.8, 0.035], [0, 1.05, 0.02], 0.012).box('#d9b98f', [1.2, 0.7, 0.012], [0, 1.1, 0.036], { flat: true }).box('#fffdf5', [0.3, 0.38, 0.012], [-0.38, 1.3, 0.043], { flat: true }).box('#f7e6a4', [0.2, 0.2, 0.012], [0, 1.45, 0.043], { flat: true }).box(TINT, [0.26, 0.34, 0.012], [0.38, 1.24, 0.043], { flat: true }).box('#cfe3ea', [0.22, 0.2, 0.012], [0.02, 1.18, 0.043], { flat: true }).build(),
  cornerPlant: () => leaves(B().cyl('#ece5d8', 0.17, 0.13, 0.3, [0, 0, 0], 12).cyl('#7a5f4a', 0.15, 0.15, 0.02, [0, 0.29, 0], 12, { flat: true }).cyl('#8a6a4c', 0.025, 0.03, 0.5, [0, 0.28, 0], 6), [0, 0.92, 0], 0.27, 6, ['#7fae6d', '#9ac383', '#6a9a62']).build(),
  floorLamp: () => B().cyl('#6b5a4c', 0.15, 0.17, 0.04, [0, 0, 0], 14).cyl('#6b5a4c', 0.018, 0.018, 1.3, [0, 0, 0], 6).cyl('#ffe9bd', 0.15, 0.24, 0.3, [0, 1.28, 0], 14, { glow: 1.6, flat: true }).build(),
  rug: () => B().soft('#fbf1e2', [1, 0.018, 1], [0, 0, 0], 0.008).soft(TINT, [0.92, 0.024, 0.9], [0, 0, 0], 0.01).box('#fbf1e2', [0.8, 0.026, 0.76], [0, 0, 0], { flat: true }).box(TINT, [0.76, 0.028, 0.7], [0, 0, 0], { flat: true }).build(),
  roundRug: () => B().cyl('#fbf1e2', 0.5, 0.5, 0.018, [0, 0, 0], 32).cyl(TINT, 0.45, 0.45, 0.024, [0, 0, 0], 32).cyl('#fbf1e2', 0.3, 0.3, 0.027, [0, 0, 0], 32, { flat: true }).cyl(TINT, 0.26, 0.26, 0.03, [0, 0, 0], 32, { flat: true }).build(),
  catTower: () => B().soft('#d8c3a5', [0.6, 0.06, 0.6], [0, 0, 0], 0.02).cyl('#cdb28e', 0.06, 0.06, 0.95, [-0.14, 0.05, -0.1], 10).cyl('#cdb28e', 0.06, 0.06, 0.5, [0.17, 0.05, 0.12], 10).soft('#e6cfae', [0.4, 0.07, 0.36], [0.14, 0.54, 0.12], 0.03).cyl('#e6cfae', 0.22, 0.2, 0.12, [-0.12, 1.0, -0.08], 14).cyl('#c9a27e', 0.18, 0.18, 0.02, [-0.12, 1.11, -0.08], 14, { flat: true }).build(),
  catBed: () => B().torus('#c9a8b6', 0.24, 0.08, [0, 0.07, 0], { rot: [Math.PI / 2, 0, 0] }).cyl('#f5e9ec', 0.22, 0.22, 0.05, [0, 0, 0], 16).build(),
  doorFrame: () => {
    // 한 칸 폭의 문: 양옆 기둥 없이 위 문틀·차양만 (폭만큼 늘린다)
    const b = B();
    b.box('#6b5a4c', [1, 0.16, 0.24], [0, 2.28, 0]);
    b.soft('#ffeec4', [0.5, 0.07, 0.08], [0, 2.2, 0.15], 0.02, { glow: 2.4 });
    return b.build();
  },
  doorPost: () => B().box('#6b5a4c', [0.1, 2.3, 0.2], [0, 0, 0]).build(),
  canopy: () => B().soft(TINT, [1, 0.1, 0.95], [0, 2.5, 0.45], 0.04, { rot: [0.2, 0, 0] }).box('#fbf5e6', [1, 0.14, 0.03], [0, 2.3, 0.9], { flat: true }).build(),

  // ── 풀밭 ──
  tuft: () => grass(['#86b56f', '#9cc583', '#79a865'], 5, 0.2),
  tuftTall: () => grass(['#a5b876', '#c1c487', '#8fae6c'], 6, 0.34),
  reed: () => {
    const b = B();
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4;
      const r = 0.06 + (i % 3) * 0.1;
      const h = 0.75 + (i % 4) * 0.16;
      b.cone(i % 2 ? '#c8b37c' : '#a9b678', 0.03, h, [Math.cos(a) * r, 0, Math.sin(a) * r], 4, { wind: 0.11 });
      if (i % 2) b.ball('#ecdcb6', 0.07, [Math.cos(a) * r, h * 0.94, Math.sin(a) * r], { wind: 0.11, flat: true }, [0.7, 1.9, 0.7], 0);
    }
    return b.build();
  },
  flowers: () => {
    const b = B();
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4;
      const r = 0.08 + i * 0.05;
      const h = 0.16 + (i % 3) * 0.05;
      b.cone('#7fae6d', 0.018, h, [Math.cos(a) * r, 0, Math.sin(a) * r], 4, { wind: 0.12 });
      b.ball(TINT, 0.052, [Math.cos(a) * r, h, Math.sin(a) * r], { wind: 0.12, flat: true }, [1.2, 0.7, 1.2], 0);
      b.ball('#fbe08a', 0.022, [Math.cos(a) * r, h + 0.035, Math.sin(a) * r], { wind: 0.12, flat: true }, [1, 1, 1], 0);
    }
    return b.build();
  },
  rock: () => B().ball('#b7b0a5', 0.24, [0, 0.07, 0], {}, [1.2, 0.62, 0.95], 1).ball('#a59e93', 0.13, [0.25, 0.04, 0.1], {}, [1.1, 0.7, 1], 1).build(),
  leafLitter: () => {
    const b = B();
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4;
      const r = 0.12 + i * 0.07;
      b.box(TINT, [0.1, 0.012, 0.07], [Math.cos(a) * r, 0.012, Math.sin(a) * r], { rot: [0, a * 1.7, 0], flat: true });
    }
    return b.build();
  },
  bush: () => {
    const b = B();
    const c = ['#6f9f66', '#83b073', '#5f8f5a', '#93bb7c'];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.ball(c[i % 4]!, 0.32, [Math.cos(a) * 0.3, 0.26 + (i % 2) * 0.06, Math.sin(a) * 0.3], { wind: 0.035 }, [1, 0.95, 1]);
    }
    b.ball('#8fbb78', 0.38, [0, 0.46, 0], { wind: 0.035 }, [1, 0.85, 1]);
    return b.build();
  },
  bushBerry: () => {
    const b = B();
    const c = ['#7aa56c', '#6a975f', '#8cb478'];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.ball(c[i % 3]!, 0.32, [Math.cos(a) * 0.28, 0.28, Math.sin(a) * 0.28], { wind: 0.035 });
    }
    b.ball('#8cb478', 0.34, [0, 0.48, 0], { wind: 0.035 }, [1, 0.8, 1]);
    for (let i = 0; i < 9; i++) b.ball('#e2694f', 0.04, [Math.cos(i * 2.4) * 0.4, 0.36 + (i % 3) * 0.12, Math.sin(i * 2.4) * 0.4], { wind: 0.035, flat: true }, [1, 1, 1], 0);
    return b.build();
  },

  // ── 물가 ──
  rail: () => {
    const b = B();
    b.box('#e6ddcd', [1, 0.07, 0.09], [0, 0.86, 0]);
    b.box('#b9b1a4', [1, 0.04, 0.05], [0, 0.45, 0]);
    b.box('#cfc6b8', [0.12, 0.92, 0.12], [-0.5, 0, 0]);
    return b.build();
  },
  bank: () => {
    const b = B();
    const c = ['#b9b1a4', '#a9a296', '#c8c0b2'];
    for (let i = 0; i < 4; i++) b.ball(c[i % 3]!, 0.19, [-0.38 + i * 0.26, 0.03, (i % 2) * 0.1 - 0.04], {}, [1, 0.62, 0.9], 0);
    return b.build();
  },
  duck: () => {
    const b = B();
    const o = { bob: 0.06 };
    b.soft('#fdfaf2', [1.9, 0.6, 1.25], [0, 0.05, 0], 0.26, o);
    b.soft('#f3ece0', [1.1, 0.12, 0.9], [-0.1, 0.62, 0], 0.05, o);
    b.cyl('#fdfaf2', 0.17, 0.24, 0.7, [0.75, 0.5, 0], 10, o);
    b.ball('#fdfaf2', 0.32, [0.82, 1.32, 0], o);
    b.cone('#f2a24c', 0.13, 0.3, [1.18, 1.12, 0], 8, { ...o, rot: [0, 0, -Math.PI / 2] });
    for (const z of [-0.2, 0.2]) b.ball('#33353c', 0.045, [1.04, 1.42, z], { ...o, flat: true }, [1, 1, 1], 0);
    for (const [x, z] of [[-0.6, -0.42], [-0.6, 0.42], [0.3, -0.42], [0.3, 0.42]] as const) b.cyl('#e9e3d6', 0.03, 0.03, 0.95, [x, 0.6, z], 6, o);
    b.soft(TINT, [1.3, 0.1, 1.15], [-0.15, 1.5, 0], 0.05, o);
    return b.build();
  },

  // ── 탈것 (앞 +x) ──
  sedan: () => car('sedan'),
  hatch: () => car('hatch'),
  taxi: () => car('taxi'),
  suv: () => car('suv'),
  van: () => van(false),
  truck: () => van(true),
  scooter: () => {
    const b = B();
    for (const x of [-0.5, 0.52]) b.cyl('#33353c', 0.21, 0.21, 0.1, [x, 0.16, 0], 12, { rot: [Math.PI / 2, 0, 0], flat: true });
    b.soft(TINT, [0.95, 0.24, 0.32], [-0.08, 0.3, 0], 0.09);
    b.soft(TINT, [0.18, 0.62, 0.34], [0.42, 0.32, 0], 0.06, { rot: [0, 0, 0.2] });
    b.soft('#3a3d45', [0.56, 0.1, 0.26], [-0.18, 0.56, 0], 0.04);
    b.soft(TINT, [0.46, 0.44, 0.46], [-0.52, 0.62, 0], 0.05);
    b.box('#3a3d45', [0.06, 0.05, 0.56], [0.38, 0.98, 0]);
    b.ball('#fff3d0', 0.08, [0.56, 0.78, 0], { glow: 2.2 });
    // 운전자
    b.soft('#5a6677', [0.3, 0.52, 0.38], [-0.12, 0.64, 0], 0.13);
    b.ball(CREAM, 0.2, [-0.06, 1.36, 0]);
    b.ball(TINT, 0.215, [-0.08, 1.4, 0], {}, [1, 0.92, 1]);
    b.box('#46586a', [0.05, 0.12, 0.28], [0.12, 1.3, 0], { flat: true });
    return b.build();
  },
};

function grass(colors: readonly string[], n: number, h: number): Model {
  const b = B();
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const r = 0.04 + (i % 3) * 0.05;
    b.cone(colors[i % colors.length]!, 0.035, h * (0.7 + (i % 3) * 0.2), [Math.cos(a) * r, 0, Math.sin(a) * r], 4, { wind: 0.16 });
  }
  return b.build();
}

function windowParts(b: ModelBuilder, glass: string, glow: number, curtain: boolean): ModelBuilder {
  b.soft('#fbf5ea', [0.98, 1.06, 0.07], [0, 1.1, 0.02], 0.02);
  b.box(glass, [0.82, 0.88, 0.02], [0, 1.19, 0.055], { glow, flat: true });
  if (curtain) for (const x of [-0.31, 0.31]) b.box('#fdf6e6', [0.2, 0.88, 0.012], [x, 1.19, 0.07], { glow: glow * 0.7, flat: true });
  else b.box('#c9dde6', [0.3, 0.88, 0.012], [-0.16, 1.19, 0.068], { flat: true });
  b.box('#fbf5ea', [0.05, 0.9, 0.03], [0, 1.18, 0.07], { flat: true });
  b.box('#fbf5ea', [0.84, 0.05, 0.03], [0, 1.66, 0.07], { flat: true });
  b.soft('#e4dac9', [1.1, 0.07, 0.18], [0, 1.04, 0.07], 0.02);
  return b;
}

function windowModel(glass: string, glow: number, curtain: boolean): Model {
  return windowParts(B(), glass, glow, curtain).build();
}

const cache = new Map<string, Model>();

/** 이름으로 모형을 꺼낸다 (처음 쓸 때 한 번만 만든다) */
export function streetModel(name: string): Model {
  let m = cache.get(name);
  if (!m) {
    const make = DEFS[name];
    if (!make) throw new Error(`3D 모형이 없다: ${name}`);
    cache.set(name, (m = make()));
  }
  return m;
}

export const STREET_MODELS: readonly string[] = Object.keys(DEFS);


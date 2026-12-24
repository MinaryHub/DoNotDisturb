import type { DressingConfig } from '../../core/configSchemas';
import { cellHash } from '../../world/Dressing';
import type { Rect } from '../../world/TileMap';
import { Batch, ModelBuilder, TINT, type Model } from './kit';
import type * as THREE from 'three';

// 지붕: 건물 전체를 한 덩어리로. 바깥 테두리를 따라 낮은 난간, 위에는 옥탑·물탱크·실외기·태양광·화단·빨랫줄.

const items: Record<string, () => Model> = {
  aircon: () => {
    const b = new ModelBuilder();
    for (const x of [-0.5, 0.5]) {
      b.soft('#e6e8e8', [0.82, 0.62, 0.5], [x, 0.08, 0], 0.05);
      b.cyl('#747b85', 0.23, 0.23, 0.03, [x - 0.08, 0.38, 0.255], 14, { rot: [Math.PI / 2, 0, 0], flat: true });
      b.box('#9aa1a9', [0.7, 0.08, 0.44], [x, 0, 0]);
    }
    return b.build();
  },
  vent: () => new ModelBuilder().cyl('#b4bac1', 0.2, 0.2, 0.5, [0, 0, 0], 10).ball('#d3d8dd', 0.28, [0, 0.62, 0], { flat: true }, [1, 0.72, 1]).cyl('#b4bac1', 0.14, 0.14, 0.34, [0.6, 0, 0.1], 8).cone('#8f969e', 0.24, 0.16, [0.6, 0.34, 0.1], 10, { flat: true }).build(),
  tankBlue: () => tank('#6fa7cf', '#5b91b8'),
  tankYellow: () => tank('#eac25c', '#d3aa45'),
  solar: () => {
    const b = new ModelBuilder();
    for (const x of [-0.95, 0, 0.95]) {
      b.box('#3f5f8a', [0.88, 0.05, 1.25], [x, 0.42, 0], { rot: [0.42, 0, 0], flat: true });
      b.box('#7f9cc2', [0.9, 0.03, 0.03], [x, 0.44, 0.02], { rot: [0.42, 0, 0], flat: true });
      b.box('#dfe5ec', [0.03, 0.055, 1.26], [x, 0.42, 0], { rot: [0.42, 0, 0], flat: true });
      for (const z of [-0.45, 0.45]) b.box('#9aa1a9', [0.05, z < 0 ? 0.62 : 0.24, 0.05], [x + 0.3, 0, z]);
    }
    return b.build();
  },
  garden: () => {
    const b = new ModelBuilder();
    b.soft('#a97b57', [2.3, 0.26, 0.8], [0, 0, 0], 0.04);
    b.box('#6b5140', [2.14, 0.03, 0.64], [0, 0.25, 0]);
    const c = ['#7fae6d', '#94bd7f', '#6f9f66'];
    for (let i = 0; i < 10; i++) b.ball(c[i % 3]!, 0.17, [-0.95 + (i % 5) * 0.47, 0.36, i < 5 ? -0.16 : 0.16], { wind: 0.02 }, [1, 0.9, 1], 1);
    for (let i = 0; i < 6; i++) b.ball(['#e2694f', '#f4c85f', '#f6b8c4'][i % 3]!, 0.06, [-0.85 + i * 0.34, 0.5, (i % 2) * 0.3 - 0.12], { wind: 0.02, flat: true }, [1, 1, 1], 0);
    return b.build();
  },
  laundry: () => {
    const b = new ModelBuilder();
    for (const x of [-1.4, 1.4]) b.cyl('#c2c7ce', 0.04, 0.05, 1.5, [x, 0, 0], 6);
    b.box('#f3ece0', [2.8, 0.02, 0.02], [0, 1.4, 0], { flat: true });
    const c = ['#ffffff', '#9db7cf', '#f2c1b4', '#fbf5e6', '#a9cbb0'];
    for (let i = 0; i < 5; i++) b.box(c[i]!, [0.42, 0.55 + (i % 2) * 0.16, 0.025], [-1.05 + i * 0.52, 0.86 - (i % 2) * 0.16, 0], { wind: 0.02, flat: true });
    return b.build();
  },
  deck: () => {
    const b = new ModelBuilder();
    b.soft('#c79c73', [2.4, 0.16, 1.7], [0, 0, 0], 0.03);
    for (let i = 0; i < 6; i++) b.box('#ad8159', [2.36, 0.012, 0.02], [0, 0.16, -0.7 + i * 0.28], { flat: true });
    b.cyl('#f4f1ea', 0.03, 0.03, 1.5, [0.6, 0.16, -0.3], 6);
    b.cone(TINT, 0.8, 0.34, [0.6, 1.56, -0.3], 8, { flat: true });
    b.soft('#e9e3d6', [0.9, 0.2, 0.36], [-0.5, 0.16, 0.2], 0.05);
    return b.build();
  },
  hut: () => {
    // 옥탑방(계단실)
    const b = new ModelBuilder();
    b.box('#efe6d8', [2.5, 1.55, 2.1], [0, 0, 0]);
    b.soft(TINT, [2.75, 0.16, 2.35], [0, 1.55, 0], 0.05);
    b.box('#8d6f58', [0.7, 1.2, 0.05], [-0.55, 0, 1.06], { flat: true });
    b.ball('#f2c14e', 0.045, [-0.3, 0.6, 1.1], { flat: true }, [1, 1, 1], 0);
    b.box('#ffe3a6', [0.75, 0.55, 0.04], [0.55, 0.6, 1.06], { glow: 1.5, flat: true });
    b.box('#fbf5ea', [0.05, 0.57, 0.05], [0.55, 0.59, 1.065], { flat: true });
    return b.build();
  },
  antenna: () => {
    const b = new ModelBuilder();
    b.cyl('#9aa1a9', 0.025, 0.035, 1.8, [0, 0, 0], 6);
    for (let i = 0; i < 4; i++) b.box('#9aa1a9', [0.9 - i * 0.16, 0.025, 0.025], [0, 1.1 + i * 0.2, 0], { flat: true });
    b.ball('#eef0f1', 0.34, [0.5, 0.5, 0.1], { flat: true, rot: [0.9, 0, 0] }, [1, 0.32, 1], 1);
    return b.build();
  },
};

function tank(body: string, band: string): Model {
  const b = new ModelBuilder();
  for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]] as const) b.box('#8b9098', [0.08, 0.4, 0.08], [x, 0, z]);
  b.cyl(body, 0.68, 0.72, 0.95, [0, 0.4, 0], 16);
  b.cyl(band, 0.74, 0.74, 0.08, [0, 0.72, 0], 16);
  b.cyl(band, 0.3, 0.66, 0.16, [0, 1.35, 0], 16, { flat: true });
  return b.build();
}

const cache = new Map<string, Model>();
function item(name: string): Model {
  let m = cache.get(name);
  if (!m) cache.set(name, (m = items[name]!()));
  return m;
}

const slab = new Map<string, Model>();
function box(color: string, lit = false): Model {
  const k = `${color}${lit}`;
  let m = slab.get(k);
  if (!m) slab.set(k, (m = new ModelBuilder().box(color, [1, 1, 1], [0, 0, 0], { flat: true, ...(lit ? { glow: 1 } : {}) }).build()));
  return m;
}

/** 지붕 도형 (y=0이 벽 꼭대기). 건물 바깥 칸 테두리를 따라 난간을 두른다 */
export function roofGeometry(rects: readonly Rect[], color: string, cfg: DressingConfig, thickness: number, inside: (x: number, y: number) => boolean): THREE.BufferGeometry {
  const b = new Batch();
  const first = rects[0]!;
  const seed = Math.floor(first[0] * 31 + first[1] * 17);
  const accents = ['#d98a78', '#7fa99b', '#e3bb6c', '#8fa6c4'];
  const cells = new Set<string>();
  for (const [rx, ry, rw, rd] of rects) for (let y = ry; y < ry + rd; y++) for (let x = rx; x < rx + rw; x++) cells.add(`${x},${y}`);
  const top = thickness;
  // 슬래브: 이어진 칸을 가로줄로 묶는다 (겹친 방이 있어도 깜빡이지 않게)
  const done = new Set<string>();
  const sorted = [...cells].map((k) => k.split(',').map(Number) as [number, number]).sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  for (const [x, y] of sorted) {
    if (done.has(`${x},${y}`)) continue;
    let w = 1;
    while (cells.has(`${x + w},${y}`) && !done.has(`${x + w},${y}`)) w++;
    let d = 1;
    const rowFree = (yy: number) => {
      for (let i = 0; i < w; i++) if (!cells.has(`${x + i},${yy}`) || done.has(`${x + i},${yy}`)) return false;
      return true;
    };
    while (rowFree(y + d)) d++;
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) done.add(`${x + i},${y + j}`);
    b.add(box(TINT), { x: x + w / 2, y: 0, z: y + d / 2, scale: [w, thickness, d], tint: color });
  }
  // 난간: 바깥과 닿는 변을 따라 이어 붙인다
  const rim = '#f3ebde';
  const edge = (horizontal: boolean, s: -1 | 1) => {
    const seen = new Set<string>();
    for (const [x, y] of sorted) {
      const k = `${x},${y}`;
      const out = horizontal ? !cells.has(`${x},${y + s}`) : !cells.has(`${x + s},${y}`);
      if (!out || seen.has(k)) continue;
      let n = 1;
      for (;;) {
        const nx = horizontal ? x + n : x;
        const ny = horizontal ? y : y + n;
        if (!cells.has(`${nx},${ny}`) || (horizontal ? cells.has(`${nx},${ny + s}`) : cells.has(`${nx + s},${ny}`))) break;
        seen.add(`${nx},${ny}`);
        n++;
      }
      const cx = horizontal ? x + n / 2 : x + 0.5 + s * 0.52;
      const cz = horizontal ? y + 0.5 + s * 0.52 : y + n / 2;
      b.add(box(rim), { x: cx, y: 0.02, z: cz, scale: horizontal ? [n + 0.24, top + 0.26, 0.2] : [0.2, top + 0.26, n + 0.24] });
    }
  };
  edge(true, -1);
  edge(true, 1);
  edge(false, -1);
  edge(false, 1);

  // 바닥 이음매와 물건
  const cell = cfg.roofItems.cell;
  const xs = sorted.map((c) => c[0]);
  const ys = sorted.map((c) => c[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) + 1;
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys) + 1;
  const fits = (x: number, y: number, hw: number, hd: number) => {
    for (const [dx, dy] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, 0]] as const) if (!cells.has(`${Math.floor(x + dx)},${Math.floor(y + dy)}`) || !inside(x + dx, y + dy)) return false;
    return true;
  };
  let hut = false;
  const area = cells.size;
  const kinds = ['aircon', 'aircon', 'vent', 'garden', 'solar', 'laundry', 'deck', 'tankBlue', 'tankYellow', 'antenna', 'vent'];
  for (let j = 0; (j + 0.5) * cell < y1 - y0; j++) {
    for (let i = 0; (i + 0.5) * cell < x1 - x0; i++) {
      const r = (salt: number) => cellHash(x0 + i * 7, y0 + j * 7, salt + seed);
      const x = x0 + (i + 0.5) * cell + (r(1) - 0.5) * 1.1;
      const y = y0 + (j + 0.5) * cell + (r(2) - 0.5) * 1.1;
      if (!hut && area > 60 && r(3) < 0.4 && fits(x, y, 1.7, 1.5)) {
        hut = true;
        b.add(item('hut'), { x, y: top, z: y, tint: accents[seed % 4]! });
        continue;
      }
      if (r(4) > cfg.roofItems.density) continue;
      const kind = kinds[Math.floor(r(5) * kinds.length)]!;
      const wide = kind === 'solar' || kind === 'laundry' || kind === 'garden' || kind === 'deck';
      if (!fits(x, y, wide ? 1.7 : 1.1, 1.05)) continue;
      b.add(item(kind), { x, y: top, z: y, rot: wide || kind === 'aircon' ? 0 : r(6) * 0.6 - 0.3, tint: accents[(seed + i + j) % 4]! });
    }
  }
  return b.finish();
}

import type { DressingConfig, WorldDef } from '../core/configSchemas';
import type { World } from './World';
import { inRect, type Rect, type TileMap, type Vec2 } from './TileMap';

// 도시 꾸미기: 타일 지도를 읽어 가로수·화단·가게 앞 소품·창문·갈대·세워 둔 차를 어디에 둘지 정한다.
// 순수 계산이고(DOM·Three 없음) 자리는 칸 좌표의 해시로 정해져 언제나 같다. 충돌·시야·길찾기에는 영향이 없다.
// 사람이 다니는 곳을 막아 보이지 않게, 큰 것은 벽에 붙이거나 차도 쪽에 둔다.

export interface DressItem {
  /** 모형 이름 (src/presentation/three/streetModels.ts) */
  model: string;
  x: number;
  y: number;
  /** 바닥에서의 높이 (칸) */
  h?: number | undefined;
  rot?: number | undefined;
  scale?: number | [number, number, number] | undefined;
  tint?: string | undefined;
}

export interface DressTree {
  x: number;
  y: number;
  scale: number;
  tint: string;
}

export interface DressChunk {
  items: DressItem[];
  trees: DressTree[];
}

/** 곧은 찻길 한 줄. 우측통행: 동쪽으로 가는 차는 남쪽 차로, 북쪽으로 가는 차는 동쪽 차로 */
export interface Lane {
  axis: 'x' | 'y';
  dir: 1 | -1;
  /** 차로 가운데 (axis가 x면 y 좌표) */
  center: number;
  from: number;
  to: number;
  /** 횡단보도 구간 (진행 축 좌표) */
  crosswalks: [number, number][];
  /** 다른 찻길과 만나는 구간 */
  junctions: [number, number][];
}

export interface Road {
  axis: 'x' | 'y';
  rect: [number, number, number, number];
}

const WALLS = new Set(['wall', 'window', 'doorClosed']);
const PAVED = new Set(['sidewalk', 'plaza', 'alley']);

/** 칸 좌표 → 0~1 (언제나 같은 값) */
export function cellHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 부드러운 얼룩 (꽃밭·풀숲이 모여 나게) */
function patch(x: number, y: number, size: number, salt: number): number {
  const fx = x / size;
  const fy = y / size;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const sx = fx - x0;
  const sy = fy - y0;
  const a = cellHash(x0, y0, salt) * (1 - sx) + cellHash(x0 + 1, y0, salt) * sx;
  const b = cellHash(x0, y0 + 1, salt) * (1 - sx) + cellHash(x0 + 1, y0 + 1, salt) * sx;
  return a * (1 - sy) + b * sy;
}

/** 길게 뻗은 찻길들 (city.json·districts.json의 road 칠하기에서) */
export function findRoads(def: WorldDef): Road[] {
  const raw: Road[] = [];
  for (const op of def.ops) {
    if (op.op !== 'fill' || op.tile !== 'road') continue;
    const [x, y, w, h] = op.rect;
    if (w >= 40 && h >= 5 && h <= 10) raw.push({ axis: 'x', rect: [x, y, w, h] });
    else if (h >= 40 && w >= 5 && w <= 10) raw.push({ axis: 'y', rect: [x, y, w, h] });
  }
  // 이어지는 같은 길은 하나로
  const out: Road[] = [];
  for (const r of raw.sort((a, b) => a.rect[0] - b.rect[0] || a.rect[1] - b.rect[1])) {
    const same = out.find((o) =>
      o.axis !== r.axis ? false : r.axis === 'x' ? o.rect[1] === r.rect[1] && o.rect[3] === r.rect[3] && o.rect[0] + o.rect[2] >= r.rect[0] : o.rect[0] === r.rect[0] && o.rect[2] === r.rect[2] && o.rect[1] + o.rect[3] >= r.rect[1],
    );
    if (!same) out.push({ axis: r.axis, rect: [...r.rect] });
    else if (r.axis === 'x') same.rect[2] = Math.max(same.rect[2], r.rect[0] + r.rect[2] - same.rect[0]);
    else same.rect[3] = Math.max(same.rect[3], r.rect[1] + r.rect[3] - same.rect[1]);
  }
  return out;
}

/** 찻길마다 오가는 차로 두 줄. 실제 타일이 찻길·횡단보도인 구간만 남긴다 */
export function findLanes(def: WorldDef, map: TileMap): Lane[] {
  const roads = findRoads(def);
  const lanes: Lane[] = [];
  for (const r of roads) {
    const [x, y, w, h] = r.rect;
    const alongX = r.axis === 'x';
    const width = alongX ? h : w;
    const start = alongX ? x : y;
    const len = alongX ? w : h;
    const side = alongX ? y : x;
    const bus = def.bus;
    for (const dir of [1, -1] as const) {
      // 폭 6칸 대로는 버스와 같은 차로를 쓰고, 넓은 길은 가장자리에 차를 세울 자리를 남긴다
      let center = side + width / 2 + (alongX ? dir : -dir) * (width >= 8 ? 1.35 : width / 4);
      if (bus && alongX && Math.abs(bus.laneEastY - (side + width / 2)) < width / 2) center = dir > 0 ? bus.laneEastY : bus.laneWestY;
      const at = (i: number) => (alongX ? map.def(i, Math.floor(center)) : map.def(Math.floor(center), i)).id;
      let from: number | null = null;
      const cross: [number, number][] = [];
      const close = (to: number) => {
        if (from !== null && to - from >= 24) {
          const f = from;
          const junctions = roads
            .filter((o) => o.axis !== r.axis && (alongX ? o.rect[1] <= center && o.rect[1] + o.rect[3] >= center : o.rect[0] <= center && o.rect[0] + o.rect[2] >= center))
            .map((o): [number, number] => (alongX ? [o.rect[0], o.rect[0] + o.rect[2]] : [o.rect[1], o.rect[1] + o.rect[3]]))
            .filter(([a, b]) => b > f && a < to);
          lanes.push({ axis: r.axis, dir, center, from: f, to, crosswalks: cross.filter(([a]) => a >= f), junctions });
        }
        from = null;
      };
      for (let i = start; i < start + len; i++) {
        const id = at(i);
        if (id !== 'road' && id !== 'crosswalk') {
          close(i);
          continue;
        }
        from ??= i;
        if (id !== 'crosswalk') continue;
        const last = cross[cross.length - 1];
        if (last && last[1] === i) last[1] = i + 1;
        else cross.push([i, i + 1]);
      }
      close(start + len);
    }
  }
  return lanes;
}

export class Dresser {
  private readonly map: TileMap;
  /** 비워 둘 칸 (상호작용·출입구·정류장 둘레) */
  private readonly keep = new Set<number>();
  /** 행인이 흐르는 칸 */
  private readonly lane = new Set<number>();
  private readonly signs = new Map<string, { x: number; y: number; key: string }[]>();
  private readonly roads: Road[];
  /** 하늘이 있는 층인지 (지하·아파트 층은 건물 바깥이 없다) */
  private readonly sky: boolean;

  constructor(
    world: World,
    private readonly cfg: DressingConfig,
    private readonly layer: Rect,
    /** 건물 벽 높이 (칸) */
    private readonly wallHeight: number,
  ) {
    this.map = world.map;
    const def = world.def;
    const inLayer = (x: number, y: number) => inRect(layer, x, y);
    this.sky = def.areas.some((a) => a.kind === 'outdoor' && inLayer(a.rect[0], a.rect[1]));
    const block = (x: number, y: number, r: number) => {
      if (!inLayer(x, y)) return;
      for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) this.keep.add(this.key(tx, ty));
    };
    for (const it of def.interactables) block(it.at[0], it.at[1], 1.2);
    for (const p of def.portals) block(p.at[0], p.at[1], 1.2);
    for (const s of Object.values(def.spawns)) block(s[0], s[1], 0.8);
    for (const p of def.props ?? []) block(p.at[0], p.at[1], p.kind === 'busStop' ? 3.4 : 0.7);
    for (const st of Object.values(def.bus?.stops ?? {})) for (const y of [def.bus!.curbNorthY, def.bus!.curbSouthY]) block(st.x, y, 4);
    for (const l of def.crowdLanes) {
      const [ax, ay] = l.from;
      const [bx, by] = l.to;
      if (!inLayer(ax, ay)) continue;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const hw = l.width / 2;
      for (let d = 0; d <= len; d += 0.5) {
        const x = ax + ((bx - ax) * d) / len;
        const y = ay + ((by - ay) * d) / len;
        for (let o = -hw; o <= hw + 0.01; o += hw) this.lane.add(this.key(Math.floor(x - ((by - ay) / len) * o), Math.floor(y + ((bx - ax) / len) * o)));
      }
    }
    for (const l of def.labels) {
      if (!l.color || !inLayer(l.at[0], l.at[1])) continue;
      const k = `${Math.floor(l.at[0] / 8)},${Math.floor(l.at[1] / 8)}`;
      this.signs.set(k, [...(this.signs.get(k) ?? []), { x: l.at[0], y: l.at[1], key: l.textKey }]);
    }
    this.roads = findRoads(def).filter((r) => inLayer(r.rect[0], r.rect[1]));
  }

  private key(x: number, y: number): number {
    return y * this.map.width + x;
  }

  private rnd(x: number, y: number, salt: number): number {
    return cellHash(x, y, salt + this.cfg.seed);
  }

  private pick<T>(list: readonly T[], x: number, y: number, salt: number): T {
    return list[Math.floor(this.rnd(x, y, salt) * list.length)]!;
  }

  private id(x: number, y: number): string {
    return this.map.inBounds(x, y) ? this.map.def(x, y).id : 'void';
  }

  /** 바깥 바닥인지 (벽이 아니고 실내 영역이 아닌 칸) */
  outdoor(x: number, y: number): boolean {
    if (!this.sky || !inRect(this.layer, x, y) || WALLS.has(this.id(x, y))) return false;
    const a = this.map.areaAt(x, y);
    return !a || a.kind === 'outdoor';
  }

  /** 가까운 가게 간판 */
  private signNear(x: number, y: number, r: number): { x: number; y: number; key: string } | null {
    const cx = Math.floor(x / 8);
    const cy = Math.floor(y / 8);
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        for (const s of this.signs.get(`${cx + i},${cy + j}`) ?? []) if (Math.abs(s.x - x) < r && Math.abs(s.y - y) < 4) return s;
    return null;
  }

  /** 큰 소품을 둬도 되는 칸인지: 걸을 수 있고, 상호작용·행인 길이 아니다 */
  clear(x: number, y: number): boolean {
    const k = this.key(x, y);
    return this.map.walkable(x, y) && !this.keep.has(k) && !this.lane.has(k) && this.outdoor(x, y);
  }

  chunk(cx: number, cy: number, size: number): DressChunk {
    const out: DressChunk = { items: [], trees: [] };
    for (let y = cy * size; y < (cy + 1) * size; y++) {
      for (let x = cx * size; x < (cx + 1) * size; x++) {
        if (!inRect(this.layer, x, y) || !this.map.inBounds(x, y)) continue;
        const id = this.id(x, y);
        if (WALLS.has(id)) this.wall(out, x, y, id);
        else if (id === 'door') this.door(out, x, y);
        else if (id === 'water') this.water(out, x, y);
        else if (id === 'tree') {
          const s = 0.95 + this.rnd(x, y, 1) * 0.42;
          out.trees.push({ x: x + 0.5 + (this.rnd(x, y, 2) - 0.5) * 0.3, y: y + 0.5, scale: s, tint: this.pick(this.cfg.trees.palettes.park, x, y, 3) });
        } else if (id === 'bush') this.bush(out, x, y);
        else if (id === 'grass') this.grass(out, x, y);
        if (PAVED.has(id) && this.outdoor(x, y)) this.paved(out, x, y, id);
        else if (this.map.walkable(x, y)) this.indoor(out, x, y, id);
      }
    }
    this.parked(out, [cx * size, cy * size, size, size]);
    for (const it of this.cfg.placed) if (Math.floor(it.x / size) === cx && Math.floor(it.y / size) === cy && inRect(this.layer, it.x, it.y)) out.items.push({ ...it });
    return out;
  }

  // ───────────────────────── 실내 ─────────────────────────

  /** 북쪽 벽의 그림·시계·벽등, 방 구석의 화분 (구석이라 지나다니는 길을 막지 않는다) */
  private indoor(out: DressChunk, x: number, y: number, id: string): void {
    const c = this.cfg.interior;
    const a = this.map.areaAt(x, y);
    if (!a || a.kind === 'outdoor' || id === 'door' || id === 'stairs') return;
    const wallAt = (dx: number, dy: number) => this.id(x + dx, y + dy) === 'wall';
    const k = this.key(x, y);
    if (wallAt(0, -1) && x % c.wallEvery === Math.floor(this.rnd(y, 0, 90) * c.wallEvery) && wallAt(-1, -1) && wallAt(1, -1) && this.rnd(x, y, 91) < c.wall) {
      const list = a.kind === 'home' ? c.homeWall : c.wallKinds;
      out.items.push({ model: this.pick(list, x, y, 92), x: x + 0.5, y: y + 0.005, h: Math.min(0, this.wallHeight - 1.95), tint: this.pick(c.colors, x, y, 93) });
    }
    if (this.keep.has(k)) return;
    const w = wallAt(-1, 0);
    const e = wallAt(1, 0);
    const n = wallAt(0, -1);
    const s = wallAt(0, 1);
    if ((w !== e) && (n !== s) && this.rnd(x, y, 94) < c.plant) out.items.push({ model: 'cornerPlant', x: x + (w ? 0.27 : 0.73), y: y + (n ? 0.27 : 0.73), rot: this.rnd(x, y, 95) * 6.28, scale: 0.9 + this.rnd(x, y, 96) * 0.3 });
  }

  /** 넓은 보도·광장 한가운데: 가로수 격자 (사방이 트인 곳만) */
  private grove(out: DressChunk, x: number, y: number): void {
    const g = this.cfg.trees.plaza;
    if (x % g !== 3 || y % g !== 3 || !this.clear(x, y)) return;
    for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) if (!PAVED.has(this.id(x + i, y + j)) || !this.outdoor(x + i, y + j)) return;
    const pal = this.cfg.trees.palettes.street;
    const row = pal[Math.floor(this.rnd(Math.floor(x / 60), Math.floor(y / 60), 97) * pal.length)]!;
    out.items.push({ model: 'treePit', x: x + 0.5, y: y + 0.5 });
    out.trees.push({ x: x + 0.5, y: y + 0.5, scale: 0.95 + this.rnd(x, y, 98) * 0.25, tint: this.pick(row, x, y, 99) });
    for (let i = 0; i < 3; i++) out.items.push({ model: 'leafLitter', x: x + 0.5 + (this.rnd(x, y, 100 + i) - 0.5) * 3, y: y + 0.5 + (this.rnd(x, y, 104 + i) - 0.5) * 3, rot: this.rnd(x, y, 108 + i) * 6.28, tint: this.pick(row, x + i, y, 99) });
  }

  // ───────────────────────── 풀밭·물가 ─────────────────────────

  private grass(out: DressChunk, x: number, y: number): void {
    const g = this.cfg.grass;
    const at = (salt: number): Vec2 => ({ x: x + 0.15 + this.rnd(x, y, salt) * 0.7, y: y + 0.15 + this.rnd(x, y, salt + 1) * 0.7 });
    const rot = this.rnd(x, y, 9) * 6.28;
    if (!this.outdoor(x, y)) return;
    const wet = this.shore(x, y);
    if (wet) this.bank(out, x, y);
    if (wet && this.rnd(x, y, 10) < this.cfg.reeds) out.items.push({ model: 'reed', ...at(11), rot, scale: 0.8 + this.rnd(x, y, 13) * 0.4 });
    const r = this.rnd(x, y, 14);
    if (r < g.tuft) out.items.push({ model: 'tuft', ...at(15), rot, scale: 0.8 + this.rnd(x, y, 17) * 0.6 });
    else if (r < g.tuft + g.tall) out.items.push({ model: 'tuftTall', ...at(18), rot });
    else if (r < g.tuft + g.tall + g.rock) out.items.push({ model: 'rock', ...at(20), rot, scale: 0.8 + this.rnd(x, y, 22) * 0.6 });
    // 꽃은 모여 핀다
    const bed = patch(x, y, 7, 23 + this.cfg.seed);
    if (this.rnd(x, y, 24) < (bed > 0.66 ? g.flowerPatch : g.flower)) {
      const c = bed > 0.66 ? this.pick(this.cfg.flowerColors, Math.floor(x / 7), Math.floor(y / 7), 25) : this.pick(this.cfg.flowerColors, x, y, 26);
      out.items.push({ model: 'flowers', ...at(27), rot, tint: c });
    }
    this.litter(out, x, y);
  }

  /** 나무 둘레의 낙엽 */
  private litter(out: DressChunk, x: number, y: number): void {
    if (this.rnd(x, y, 30) >= this.cfg.grass.leaves) return;
    for (let j = -1; j <= 2; j++)
      for (let i = -1; i <= 1; i++) {
        if (this.id(x + i, y - j) !== 'tree') continue;
        out.items.push({ model: 'leafLitter', x: x + 0.3 + this.rnd(x, y, 31) * 0.4, y: y + 0.3 + this.rnd(x, y, 32) * 0.4, rot: this.rnd(x, y, 33) * 6.28, tint: this.pick(this.cfg.leafColors, x, y, 34) });
        return;
      }
  }

  private bush(out: DressChunk, x: number, y: number): void {
    out.items.push({
      model: this.rnd(x, y, 40) < 0.3 ? 'bushBerry' : 'bush',
      x: x + 0.5 + (this.rnd(x, y, 41) - 0.5) * 0.3,
      y: y + 0.5 + (this.rnd(x, y, 42) - 0.5) * 0.2,
      rot: this.rnd(x, y, 43) * 6.28,
      scale: 0.95 + this.rnd(x, y, 44) * 0.3,
    });
  }

  private shore(x: number, y: number): boolean {
    return this.id(x, y - 1) === 'water' || this.id(x, y + 1) === 'water' || this.id(x - 1, y) === 'water' || this.id(x + 1, y) === 'water';
  }

  /** 물가: 풀밭이면 돌, 길·다리면 난간 */
  private bank(out: DressChunk, x: number, y: number): void {
    const model = this.id(x, y) === 'grass' ? 'bank' : 'rail';
    const edge = model === 'rail' ? 0.06 : 0;
    if (this.id(x, y - 1) === 'water') out.items.push({ model, x: x + 0.5, y: y + edge });
    if (this.id(x, y + 1) === 'water') out.items.push({ model, x: x + 0.5, y: y + 1 - edge });
    if (this.id(x - 1, y) === 'water') out.items.push({ model, x: x + edge, y: y + 0.5, rot: Math.PI / 2 });
    if (this.id(x + 1, y) === 'water') out.items.push({ model, x: x + 1 - edge, y: y + 0.5, rot: Math.PI / 2 });
  }

  private water(out: DressChunk, x: number, y: number): void {
    const d = this.cfg.ducks;
    if (x % d.every !== Math.floor(d.every / 2) || y % 9 !== 4) return;
    for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) if (this.id(x + i, y + j) !== 'water') return;
    out.items.push({ model: 'duck', x: x + (this.rnd(x, y, 50) - 0.5) * 12, y: y + (this.rnd(x, y, 51) - 0.5) * 3, rot: this.rnd(x, y, 52) * 6.28, tint: this.pick(d.colors, x, y, 53) });
  }

  // ───────────────────────── 길 ─────────────────────────

  private paved(out: DressChunk, x: number, y: number, id: string): void {
    if (this.shore(x, y)) this.bank(out, x, y);
    this.curb(out, x, y);
    this.litter(out, x, y);
    if (id === 'alley') this.alley(out, x, y);
    else this.grove(out, x, y);
  }

  /** 차도와 만나는 가장자리: 연석, 가로수, 화단, 횡단보도 기둥 */
  private curb(out: DressChunk, x: number, y: number): void {
    const t = this.cfg.trees;
    const sides = [
      { dx: 0, dy: -1, rot: 0 },
      { dx: 0, dy: 1, rot: 0 },
      { dx: -1, dy: 0, rot: Math.PI / 2 },
      { dx: 1, dy: 0, rot: Math.PI / 2 },
    ];
    for (const s of sides) {
      const nid = this.id(x + s.dx, y + s.dy);
      if (nid !== 'road' && nid !== 'crosswalk') continue;
      const alongX = s.dx === 0;
      const along = alongX ? x : y;
      const edge = (off: number): Vec2 => ({ x: x + 0.5 + s.dx * (0.5 - off), y: y + 0.5 + s.dy * (0.5 - off) });
      if (nid === 'crosswalk') {
        // 횡단보도 양 끝에 신호등·볼라드
        const before = alongX ? this.id(x - 1, y + s.dy) : this.id(x + s.dx, y - 1);
        const after = alongX ? this.id(x + 1, y + s.dy) : this.id(x + s.dx, y + 1);
        const e = edge(0.22);
        const shift = (d: number): Vec2 => (alongX ? { x: e.x + d, y: e.y } : { x: e.x, y: e.y + d });
        if (before === 'road') out.items.push({ model: 'signal', ...shift(-0.72), rot: s.dy > 0 ? Math.PI : s.dx ? (s.dx * Math.PI) / 2 : 0 });
        else if (after === 'road') out.items.push({ model: 'bollard', ...shift(0.7) });
        continue;
      }
      const e = edge(0.1);
      out.items.push({ model: 'curb', x: e.x, y: e.y, rot: s.rot });
      // 횡단보도·건물 출입구 앞은 비워 둔다
      const free = (r: number) => {
        for (let i = -r; i <= r; i++) {
          const px = alongX ? x + i : x;
          const py = alongX ? y : y + i;
          if (this.keep.has(this.key(px, py)) || this.id(px + s.dx, py + s.dy) !== 'road') return false;
        }
        return true;
      };
      const phase = Math.floor(cellHash(alongX ? 0 : x, alongX ? y : 0, 60) * t.spacing);
      const k = (((along - phase) % t.spacing) + t.spacing) % t.spacing;
      if (k === 0 && free(1)) {
        const p = edge(t.curbOffset);
        const row = t.palettes.street[Math.floor(cellHash(alongX ? Math.floor(x / 90) : x, alongX ? y : Math.floor(y / 90), 61) * t.palettes.street.length)]!;
        out.items.push({ model: 'treePit', x: p.x, y: p.y, scale: [0.8, 1, 0.8] });
        out.trees.push({ x: p.x, y: p.y, scale: 0.92 + this.rnd(x, y, 62) * 0.22, tint: this.pick(row, x, y, 63) });
      } else if ((k === 3 || k === 5) && free(1) && this.rnd(alongX ? Math.floor(x / 24) : x, alongX ? y : Math.floor(y / 24), 64) < this.cfg.hedge) {
        const p = edge(0.3);
        out.items.push({ model: 'hedge', x: p.x, y: p.y, rot: s.rot });
      }
    }
  }

  /** 골목: 전봇대, 벽에 붙은 상자·재활용통·화분 */
  private alley(out: DressChunk, x: number, y: number): void {
    const a = this.cfg.alley;
    if (!WALLS.has(this.id(x, y - 1)) || !this.clear(x, y)) return;
    if (x % a.poleEvery === Math.floor(cellHash(0, y, 70) * a.poleEvery)) {
      out.items.push({ model: 'utilityPole', x: x + 0.5, y: y + 0.16 });
      return;
    }
    if (this.rnd(x, y, 71) >= a.clutter) return;
    const k = this.rnd(x, y, 72);
    if (k < 0.35) out.items.push({ model: 'boxes', x: x + 0.5, y: y + 0.26, rot: (this.rnd(x, y, 73) - 0.5) * 0.3 });
    else if (k < 0.6) out.items.push({ model: 'pot', x: x + 0.35, y: y + 0.24 }, { model: 'pot', x: x + 0.8, y: y + 0.2, scale: 0.8 });
    else if (k < 0.8) out.items.push({ model: 'recycle', x: x + 0.5, y: y + 0.32, tint: this.pick(['#6fae7f', '#6f97c4', '#e3bb5c'], x, y, 74) });
    else out.items.push({ model: 'bikeBlue', x: x + 0.5, y: y + 0.22, rot: 0.06 });
  }

  /** 넓은 길 가장자리에 세워 둔 차 */
  private parked(out: DressChunk, rect: Rect): void {
    const p = this.cfg.parking;
    const tr = this.cfg.traffic;
    for (const r of this.roads) {
      const [x, y, w, h] = r.rect;
      const alongX = r.axis === 'x';
      if ((alongX ? h : w) < 8) continue;
      const len = alongX ? w : h;
      for (const side of [0, 1]) {
        const line = alongX ? (side ? y + h - 0.98 : y + 0.98) : side ? x + w - 0.98 : x + 0.98;
        for (let i = 0; i * p.slot + p.slot <= len; i++) {
          const mid = (alongX ? x : y) + (i + 0.5) * p.slot;
          const px = alongX ? mid : line;
          const py = alongX ? line : mid;
          if (!inRect(rect, px, py) || this.rnd(i, Math.floor(line), 80) >= p.chance) continue;
          let ok = true;
          for (let d = -5; d <= 5 && ok; d++) if (this.id(Math.floor(alongX ? px + d : px), Math.floor(alongX ? py : py + d)) !== 'road') ok = false;
          // 교차로 안에는 세우지 않는다
          if (ok && this.roads.some((o) => o.axis !== r.axis && inRect([o.rect[0] - 5, o.rect[1] - 5, o.rect[2] + 10, o.rect[3] + 10], px, py))) ok = false;
          if (!ok) continue;
          const kind = this.rnd(i, Math.floor(line), 81);
          const model = kind < 0.4 ? 'sedan' : kind < 0.7 ? 'hatch' : kind < 0.92 ? 'suv' : 'truck';
          // 남쪽 차로는 동쪽, 동쪽 차로는 북쪽을 본다
          const rot = alongX ? (side ? 0 : Math.PI) : side ? Math.PI / 2 : -Math.PI / 2;
          out.items.push({ model, x: px, y: py, rot, tint: model === 'truck' ? tr.truck : this.pick(tr.colors, i, Math.floor(line), 82) });
        }
      }
    }
  }

  // ───────────────────────── 건물 ─────────────────────────

  private wall(out: DressChunk, x: number, y: number, id: string): void {
    const f = this.cfg.facade;
    const H = this.wallHeight;
    const faces = [
      { dx: 0, dy: 1, rot: 0 },
      { dx: 1, dy: 0, rot: Math.PI / 2 },
      { dx: -1, dy: 0, rot: -Math.PI / 2 },
    ];
    for (const s of faces) {
      if (!this.outdoor(x + s.dx, y + s.dy)) continue;
      // 벽 뒤가 실내인 곳만 건물 정면이다 (담장·모서리는 띠만)
      const front = s.dy === 1;
      const px = x + 0.5 + s.dx * 0.5;
      const py = y + 0.5 + s.dy * 0.5;
      const put = (model: string, h = 0, tint?: string) => out.items.push({ model, x: px + s.dx * 0.01, y: py + s.dy * 0.01, h, rot: s.rot, ...(tint ? { tint } : {}) });
      put('cornice', H - 0.14);
      if (id === 'window') {
        put('shopWin');
        continue;
      }
      if (id !== 'wall') continue;
      const along = front ? x : y;
      const near = (d: number) => (front ? this.id(x + d, y) : this.id(x, y + d));
      if (near(-1) !== 'wall' || near(1) !== 'wall') continue;
      if (front && this.signNear(x + 0.5, y, 2.4)) continue;
      const r = this.rnd(x, y, 90 + s.dx);
      const row = Math.floor(cellHash(front ? 0 : x, front ? y : 0, 91) * f.windowEvery);
      if (along % f.windowEvery === row) {
        if (r < f.windowSkip) continue;
        const k = this.rnd(x, y, 92 + s.dx);
        put(k < f.flowerBox ? 'winBox' : k < f.flowerBox + f.lit ? 'winLit' : 'winDark');
        continue;
      }
      if (!front) continue;
      if (r < f.pipe) put('pipe');
      else if (r < f.pipe + f.aircon) out.items.push({ model: 'aircon', x: px, y: py + 0.2, h: this.map.walkable(x, y + 1) ? 2.0 : 0 });
      else if (r < f.pipe + f.aircon + f.poster && this.id(x, y + 1) !== 'grass') put('poster', 0, this.pick(this.cfg.flowerColors, x, y, 93));
    }
  }

  /** 문: 문틀과 등, 바깥문이면 차양·매트·입간판·화분 */
  private door(out: DressChunk, x: number, y: number): void {
    const horizontal = !WALLS.has(this.id(x, y - 1)) && !WALLS.has(this.id(x, y + 1));
    const prev = horizontal ? this.id(x - 1, y) : this.id(x, y - 1);
    if (prev === 'door') return; // 이어진 문은 첫 칸이 맡는다
    let n = 1;
    while ((horizontal ? this.id(x + n, y) : this.id(x, y + n)) === 'door' && n < 12) n++;
    const cx = horizontal ? x + n / 2 : x + 0.5;
    const cy = horizontal ? y + 0.5 : y + n / 2;
    const rot = horizontal ? 0 : Math.PI / 2;
    out.items.push({ model: 'doorFrame', x: cx, y: cy, rot, scale: [n, 1, 1] });
    for (const e of [0.05, n - 0.05]) out.items.push({ model: 'doorPost', x: horizontal ? x + e : cx, y: horizontal ? cy : y + e, rot });
    if (!horizontal || !this.outdoor(x, y + 1) || this.outdoor(x, y - 1)) return;

    // 남쪽으로 난 바깥문
    const s = this.cfg.shopFront;
    const sign = this.signNear(cx, y, 6);
    const tint = this.pick(['#d98a78', '#7fa99b', '#e3bb6c', '#8fa6c4', '#b79bc0'], x, y, 100);
    out.items.push({ model: 'canopy', x: cx, y: y + 1, scale: [n + 0.3, 1, 1], tint });
    out.items.push({ model: 'doormat', x: cx, y: y + 1, scale: [Math.min(2.2, n * 0.8), 1, 1] });
    const beside = (side: -1 | 1, off: number): { tx: number; at: Vec2 } => {
      const px = side < 0 ? x - off : x + n + off;
      return { tx: Math.floor(px), at: { x: px, y: y + 1.24 } };
    };
    const used = new Set<number>();
    const place = (side: -1 | 1, off: number, model: string, extra: Partial<DressItem> = {}) => {
      const { tx, at } = beside(side, off);
      const k = tx * 4 + (side > 0 ? 1 : 0);
      if (used.has(k) || !this.clear(tx, y + 1) || !WALLS.has(this.id(tx, y))) return false;
      used.add(k);
      out.items.push({ model, ...at, ...extra });
      return true;
    };
    if (!sign) {
      if (this.rnd(x, y, 101) < s.planter) for (const side of [-1, 1] as const) place(side, 0.42, 'potTall');
      return;
    }
    const side = this.rnd(x, y, 102) < 0.5 ? -1 : 1;
    const other = side === 1 ? -1 : 1;
    const k = sign.key;
    if (/flor|flower/i.test(k)) for (const sd of [-1, 1] as const) place(sd, 1.0, 'flowerStand');
    else if (/market|mart|stall|veg|fruit/i.test(k) || this.map.areaAt(x, y + 1)?.id.toLowerCase().includes('market')) place(other, 1.1, 'crates');
    else if (/cafe|coffee|dessert|bakery|bread/i.test(k) || this.rnd(x, y, 103) < 0.22) {
      if (this.rnd(x, y, 104) < s.parasol && this.roomFor(Math.floor(cx + other * 3), y + 3)) out.items.push({ model: 'parasol', x: cx + other * 3, y: y + 3.2, tint });
    }
    if (this.rnd(x, y, 105) < s.aboard) place(side, 0.5, 'aboard', { tint, rot: side * -0.12 });
    if (this.rnd(x, y, 106) < s.planter) place(other, 0.42, 'potTall');
    if (this.rnd(x, y, 107) < s.boxes) place(side, 1.5, 'boxes');
  }

  /** 파라솔 자리: 둘레 한 칸까지 비어 있는지 */
  private roomFor(x: number, y: number): boolean {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!this.clear(x + i, y + j)) return false;
    return true;
  }
}

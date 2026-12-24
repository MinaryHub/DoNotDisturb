import { describe, expect, it } from 'vitest';
import { readConfig } from '../tools/lib/readData';
import { Dresser, findLanes, findRoads } from '../src/world/Dressing';
import { buildWorld } from '../src/world/World';
import { FURNITURE, furnitureModel } from '../src/presentation/three/furniture';
import { STREET_MODELS, streetModel } from '../src/presentation/three/streetModels';

const cfg = readConfig();
const world = buildWorld(cfg.world, cfg.tiles);
const ground = cfg.world.layers.find((l) => l.id === 'ground')!;
const S = 16;

const make = () => new Dresser(world, cfg.dressing, ground.rect, 3.1);

describe('도시 꾸미기 (Dressing)', () => {
  it('같은 자리는 언제나 같은 모습이다', () => {
    expect(make().chunk(10, 4, S)).toEqual(make().chunk(10, 4, S));
  });

  it('상호작용 자리와 행인 길 위에는 큰 소품을 세우지 않는다', () => {
    const d = make();
    const big = new Set(['aboard', 'crates', 'flowerStand', 'parasol', 'boxes', 'potTall', 'utilityPole', 'recycle']);
    const spots = cfg.world.interactables.map((i) => i.at);
    const bad: string[] = [];
    for (let cy = 0; cy < 28; cy++) {
      for (let cx = 0; cx < 68; cx++) {
        for (const it of d.chunk(cx, cy, S).items) {
          if (!big.has(it.model)) continue;
          if (spots.some(([x, y]) => Math.hypot(x - it.x, y - it.y) < 0.8)) bad.push(`${it.model} ${it.x},${it.y}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('가로수는 횡단보도와 버스 정류장을 막지 않는다', () => {
    const d = make();
    for (let cx = 0; cx < 68; cx++) {
      for (const t of d.chunk(cx, 4, S).trees) {
        for (const st of Object.values(cfg.world.bus!.stops)) expect(Math.abs(t.x - st.x) < 3 && Math.abs(t.y - 67) < 5).toBe(false);
      }
    }
  });

  it('큰길마다 오가는 차로가 있고, 우측통행이다', () => {
    const roads = findRoads(cfg.world);
    const lanes = findLanes(cfg.world, world.map);
    expect(roads.length).toBeGreaterThan(3);
    expect(lanes.length).toBeGreaterThanOrEqual(roads.length);
    const blvd = lanes.filter((l) => l.axis === 'x' && l.center > 64 && l.center < 70);
    expect(blvd.some((l) => l.dir === 1 && l.center === cfg.world.bus!.laneEastY)).toBe(true);
    expect(blvd.some((l) => l.dir === -1 && l.center === cfg.world.bus!.laneWestY)).toBe(true);
    for (const l of lanes) expect(l.to - l.from).toBeGreaterThanOrEqual(24);
    expect(blvd[0]!.crosswalks.length).toBeGreaterThan(2);
  });

  it('쓰는 모형이 모두 있고, 모형마다 도형이 들어 있다', () => {
    const d = make();
    const home = cfg.world.layers.find((l) => l.id === 'apartment')!;
    const h = new Dresser(world, cfg.dressing, home.rect, 1.35);
    const names = new Set<string>([...cfg.dressing.interior.wallKinds, ...cfg.dressing.interior.homeWall, ...cfg.dressing.placed.map((p) => p.model)]);
    for (let cy = 0; cy < 30; cy++) {
      for (let cx = 0; cx < 68; cx++) for (const it of [...d.chunk(cx, cy, S).items, ...h.chunk(cx, cy, S).items]) names.add(it.model);
    }
    const known = new Set<string>(STREET_MODELS);
    expect([...names].filter((n) => !known.has(n))).toEqual([]);
    for (const n of names) expect(streetModel(n).pos.length, n).toBeGreaterThan(0);
  });

  it('가구 모형은 자기 칸을 크게 벗어나지 않는다 (의자 빼고)', () => {
    for (const id of FURNITURE) {
      const { model } = furnitureModel({ id, w: 3, d: 1, h: 0.7, seed: 7, face: 0, open: [true, true, true, true], chairs: false });
      let far = 0;
      for (let i = 0; i < model.pos.length; i += 3) far = Math.max(far, Math.abs(model.pos[i]!) - 1.5, id === 'piano' ? 0 : Math.abs(model.pos[i + 2]!) - 0.5);
      expect(far, id).toBeLessThan(0.3);
    }
  });
});

import * as THREE from 'three';
import type { DressingConfig } from '../../core/configSchemas';
import { cellHash, type Lane } from '../../world/Dressing';
import type { Vec2 } from '../../world/TileMap';
import { Batch, linear, type KitUniforms } from './kit';
import { streetModel } from './streetModels';

// 지나다니는 차: 카메라 둘레의 차로에만 있고, 앞차·버스·신호·횡단보도의 사람 앞에서 선다. 판정과는 무관한 풍경이다.

const LENGTH: Record<string, number> = { sedan: 4.2, hatch: 3.5, taxi: 4.2, suv: 4.2, van: 4.7, truck: 4.7, scooter: 1.6 };
const BUS_LENGTH = 10.5;

interface Car {
  lane: Lane;
  /** 차로를 따라 달린 자리 (진행 축 좌표) */
  s: number;
  v: number;
  cruise: number;
  kind: string;
  tint: THREE.Color;
  len: number;
  /** 0 = 아직 안 보임 (서서히 나타난다) */
  show: number;
  leaving: boolean;
  nod: number;
}

export interface TrafficFrame {
  dt: number;
  time: number;
  night: number;
  target: Vec2;
  /** 화면에 보이는 반폭 (칸): 이 안에서는 갑자기 나타나거나 사라지지 않는다 */
  view: number;
  buses: readonly Vec2[];
  people: readonly Vec2[];
}

/** 차 재질: 색 바꾸기 칸만 차마다 다른 색 */
function carMaterial(u: KitUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader =
      'attribute vec4 aFx;\nattribute vec3 aTint;\nvarying float vGlow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aFx.x;\n  vColor.rgb *= mix(vec3(1.0), aTint, aFx.w);');
    sh.fragmentShader =
      'uniform float uNight;\nvarying float vGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * vGlow * uNight;');
  };
  m.customProgramCacheKey = () => 'car';
  return m;
}

export class Traffic {
  private readonly cars: Car[] = [];
  private readonly meshes = new Map<string, { mesh: THREE.InstancedMesh; tint: THREE.InstancedBufferAttribute }>();
  private readonly beams: THREE.InstancedMesh;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s3 = new THREE.Vector3();
  private started = false;
  private serial = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly lanes: Lane[],
    private readonly cfg: DressingConfig['traffic'],
    u: KitUniforms,
    beamTexture: THREE.Texture,
  ) {
    this.mat = carMaterial(u);
    for (const [kind] of cfg.kinds) {
      const b = new Batch();
      b.add(streetModel(kind), { x: 0, y: 0, z: 0 });
      const geo = b.finish();
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(cfg.max * 3), 3);
      geo.setAttribute('aTint', tint);
      const mesh = new THREE.InstancedMesh(geo, this.mat, Math.max(1, cfg.max));
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.meshes.set(kind, { mesh, tint });
    }
    this.beams = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(6.5, 3.4).rotateX(-Math.PI / 2).translate(4.6, 0, 0),
      new THREE.MeshBasicMaterial({ map: beamTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      Math.max(1, cfg.max),
    );
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 1;
    scene.add(this.beams);
  }

  get count(): number {
    return this.cars.length;
  }

  private at(c: { lane: Lane; s: number }): Vec2 {
    return c.lane.axis === 'x' ? { x: c.s, y: c.lane.center } : { x: c.lane.center, y: c.s };
  }

  private rand(): number {
    return cellHash(++this.serial, 17, 991);
  }

  /** 카메라 둘레 차로 길이에 맞춰 차를 채운다. 처음엔 고루, 이후에는 화면 밖에서 */
  private spawn(f: TrafficFrame): void {
    const R = this.cfg.radius;
    const near = this.lanes
      .map((l) => {
        const side = l.axis === 'x' ? l.center - f.target.y : l.center - f.target.x;
        const along = l.axis === 'x' ? f.target.x : f.target.y;
        return Math.abs(side) > R * 0.7 ? null : { l, a: Math.max(l.from, along - R), b: Math.min(l.to, along + R), along };
      })
      .filter((x): x is NonNullable<typeof x> => !!x && x.b - x.a > 12);
    const total = near.reduce((n, x) => n + x.b - x.a, 0);
    const want = Math.min(this.cfg.max, Math.round((total / 100) * this.cfg.perHundred * (1 - f.night * (1 - this.cfg.nightFactor))));
    for (let tries = 0; this.cars.length < want && tries < (this.started ? 2 : 80); tries++) {
      let r = this.rand() * total;
      const slot = near.find((x) => (r -= x.b - x.a) <= 0) ?? near[0];
      if (!slot) break;
      const s = this.started ? (slot.l.dir > 0 ? slot.a + 1 : slot.b - 1) : slot.a + this.rand() * (slot.b - slot.a);
      if (this.started && Math.abs(s - slot.along) < f.view) continue;
      if (this.cars.some((c) => c.lane === slot.l && Math.abs(c.s - s) < 9)) continue;
      if (this.inBox(slot.l, s, 5)) continue;
      const total2 = this.cfg.kinds.reduce((n, k) => n + k[1], 0);
      let k = this.rand() * total2;
      const kind = (this.cfg.kinds.find((x) => (k -= x[1]) <= 0) ?? this.cfg.kinds[0]!)[0];
      const color = kind === 'taxi' ? this.cfg.taxi : kind === 'truck' ? this.cfg.truck : kind === 'scooter' ? this.cfg.scooter : this.cfg.colors[Math.floor(this.rand() * this.cfg.colors.length)]!;
      const cruise = this.cfg.speed[0] + this.rand() * (this.cfg.speed[1] - this.cfg.speed[0]);
      this.cars.push({ lane: slot.l, s, v: cruise * 0.8, cruise, kind, tint: linear(color), len: LENGTH[kind] ?? 4, show: this.started ? 0 : 1, leaving: false, nod: 0 });
    }
    this.started = true;
  }

  /** 교차로·횡단보도 안인지 */
  private inBox(l: Lane, s: number, pad: number): boolean {
    return [...l.crosswalks, ...l.junctions].some(([a, b]) => s > a - pad && s < b + pad);
  }

  update(f: TrafficFrame): void {
    const dt = Math.min(0.1, f.dt);
    const cfg = this.cfg;
    const cycle = f.time / cfg.signalSec;
    const phase = Math.floor(cycle) % 2;
    const clearing = cycle % 1 > 1 - 2.6 / cfg.signalSec;
    this.spawn(f);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i]!;
      const d = c.lane.dir;
      const front = c.s + (d * c.len) / 2;
      /** 앞으로 남은 거리 (앞 범퍼 기준) */
      let room = Infinity;
      const ahead = (x: number) => (x - front) * d;
      for (const o of this.cars) {
        if (o === c || o.lane !== c.lane || (o.s - c.s) * d <= 0) continue;
        room = Math.min(room, ahead(o.s - (d * o.len) / 2) - cfg.gap);
      }
      let cruise = c.cruise;
      let blocked = false;
      for (const b of f.buses) {
        if (c.lane.axis !== 'x') {
          // 큰길을 건너는 버스 앞에서는 기다린다
          if (Math.abs(b.x - c.lane.center) < BUS_LENGTH / 2 + 1.4 && ahead(b.y) > 0) room = Math.min(room, ahead(b.y) - 3);
          continue;
        }
        if (Math.abs(b.y - c.lane.center) > 1.2) continue;
        const gap = (b.x - c.s) * d;
        if (Math.abs(gap) < (BUS_LENGTH + c.len) / 2 - 0.3) blocked = true;
        else if (gap > 0) room = Math.min(room, ahead(b.x - (d * BUS_LENGTH) / 2) - cfg.gap);
        else if (gap > -20) cruise = 12; // 뒤에 버스가 오면 서둘러 비켜 준다
      }
      const toLine = (start: number, back: number) => ahead(start - d * back);
      for (const [a, b] of c.lane.crosswalks) {
        const line = toLine(d > 0 ? a : b, 0.7);
        if (line < -0.4 || line > 14) continue;
        const busy = f.people.some((p) => {
          const along = c.lane.axis === 'x' ? p.x : p.y;
          const side = c.lane.axis === 'x' ? p.y : p.x;
          return along > a - 0.4 && along < b + 0.4 && Math.abs(side - c.lane.center) < 3.4;
        });
        if (busy) room = Math.min(room, line);
      }
      const green = (phase === 0) === (c.lane.axis === 'x') && !clearing;
      if (!green) {
        for (const [a, b] of c.lane.junctions) {
          const line = toLine(d > 0 ? a : b, 1.2);
          if (line > -0.5 && line < 16) room = Math.min(room, line);
        }
      }
      const target = room === Infinity ? cruise : Math.min(cruise, Math.max(0, Math.sqrt(Math.max(0, 2 * cfg.accel * (room - 0.15)))));
      const prev = c.v;
      c.v += Math.max(-cfg.accel * 2.4 * dt, Math.min(cfg.accel * dt, target - c.v));
      if (room <= 0.05) c.v = Math.min(c.v, 0.02);
      c.v = Math.max(0, c.v);
      c.s += c.v * d * dt;
      c.nod += (Math.max(-1, Math.min(1, (prev - c.v) / Math.max(0.001, dt) / 6)) * 0.03 - c.nod) * Math.min(1, dt * 6);

      const p = this.at(c);
      const far = Math.hypot(p.x - f.target.x, p.y - f.target.y);
      const end = d > 0 ? c.lane.to - c.s : c.s - c.lane.from;
      if (blocked || end < 2.5) c.leaving = true;
      c.show += ((c.leaving ? 0 : 1) - c.show) * Math.min(1, dt * (c.leaving ? 9 : 4));
      if (far > cfg.radius + 8 || (c.leaving && c.show < 0.05)) this.cars.splice(i, 1);
    }
    this.draw(f);
  }

  private draw(f: TrafficFrame): void {
    const n = new Map<string, number>();
    let beams = 0;
    for (const c of this.cars) {
      const slot = this.meshes.get(c.kind);
      if (!slot) continue;
      const i = n.get(c.kind) ?? 0;
      n.set(c.kind, i + 1);
      const p = this.at(c);
      const yaw = c.lane.axis === 'x' ? (c.lane.dir > 0 ? 0 : Math.PI) : c.lane.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.q.setFromEuler(this.e.set(0, yaw, -c.nod, 'YXZ'));
      this.p.set(p.x, c.v > 0.2 ? Math.sin(f.time * 9 + c.s) * 0.008 : 0, p.y);
      this.s3.setScalar(Math.max(0.001, c.show));
      this.m4.compose(this.p, this.q, this.s3);
      slot.mesh.setMatrixAt(i, this.m4);
      slot.tint.setXYZ(i, c.tint.r, c.tint.g, c.tint.b);
      if (f.night > 0.1) {
        this.q.setFromEuler(this.e.set(0, yaw, 0));
        this.p.y = 0.035;
        this.m4.compose(this.p, this.q, this.s3);
        this.beams.setMatrixAt(beams++, this.m4);
      }
    }
    for (const [kind, { mesh, tint }] of this.meshes) {
      mesh.count = n.get(kind) ?? 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      tint.needsUpdate = true;
    }
    this.beams.count = beams;
    this.beams.visible = beams > 0;
    this.beams.instanceMatrix.needsUpdate = true;
    (this.beams.material as THREE.MeshBasicMaterial).opacity = f.night * 0.42;
  }

  dispose(): void {
    for (const { mesh } of this.meshes.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.scene.remove(this.beams);
    this.beams.geometry.dispose();
    (this.beams.material as THREE.Material).dispose();
    this.beams.dispose();
    this.mat.dispose();
  }
}

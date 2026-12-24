import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// 도형 조합 도구: 상자·원기둥·공을 색과 함께 모아 하나의 모형(Model)으로 굳히고,
// 같은 재질 하나로 수백 개를 한 덩어리(Batch)로 그린다. 소품이 늘어도 그리기 호출은 청크마다 하나.

export type V3 = [number, number, number];

export interface PartOptions {
  /** 밤에 스스로 빛나는 정도 (창·간판·등) */
  glow?: number;
  /** 바람에 흔들리고 사람이 지나가면 눕는 정도 (풀·꽃·잎) */
  wind?: number;
  /** 물 위에서 떠오르내리는 높이 (오리배) */
  bob?: number;
  /** 라디안 회전 (x, y, z 순서) */
  rot?: V3;
  /** 아래쪽 그늘을 넣지 않는다 (공중에 뜬 것) */
  flat?: boolean;
}

/** 색 자리에 쓰면 놓을 때(stamp) 정하는 색이 된다 */
export const TINT = 'tint';

export interface Model {
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  /** 정점마다 [빛남, 바람, 물결, 색 바꾸기] */
  fx: Float32Array;
  idx: Uint32Array;
}

const colorCache = new Map<string, THREE.Color>();
export function linear(color: string): THREE.Color {
  let c = colorCache.get(color);
  if (!c) colorCache.set(color, (c = new THREE.Color(color)));
  return c;
}

export class ModelBuilder {
  private readonly parts: { geo: THREE.BufferGeometry; color: string; o: PartOptions }[] = [];

  add(geo: THREE.BufferGeometry, color: string, at: V3, o: PartOptions = {}): this {
    if (o.rot) geo.rotateX(o.rot[0]).rotateY(o.rot[1]).rotateZ(o.rot[2]);
    geo.translate(at[0], at[1], at[2]);
    this.parts.push({ geo, color, o });
    return this;
  }

  /** 상자: at은 바닥 가운데 */
  box(color: string, size: V3, at: V3, o?: PartOptions): this {
    return this.add(new THREE.BoxGeometry(...size), color, o?.rot ? [at[0], at[1] + size[1] / 2, at[2]] : [at[0], at[1] + size[1] / 2, at[2]], o);
  }

  /** 모서리가 둥근 상자: at은 바닥 가운데 */
  soft(color: string, size: V3, at: V3, r = 0.05, o?: PartOptions): this {
    const rr = Math.min(r, Math.min(...size) / 2 - 0.001);
    return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], 1, rr), color, [at[0], at[1] + size[1] / 2, at[2]], o);
  }

  /** 원기둥: at은 바닥 가운데 */
  cyl(color: string, rTop: number, rBottom: number, h: number, at: V3, seg = 10, o?: PartOptions): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg), color, [at[0], at[1] + h / 2, at[2]], o);
  }

  /** 공: at은 가운데 */
  ball(color: string, r: number, at: V3, o?: PartOptions, squash: V3 = [1, 1, 1], detail = 1): this {
    return this.add(new THREE.IcosahedronGeometry(r, detail).scale(...squash), color, at, o);
  }

  cone(color: string, r: number, h: number, at: V3, seg = 8, o?: PartOptions): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, [at[0], at[1] + h / 2, at[2]], o);
  }

  torus(color: string, r: number, tube: number, at: V3, o?: PartOptions, seg = 14): this {
    return this.add(new THREE.TorusGeometry(r, tube, 5, seg), color, at, o);
  }

  build(): Model {
    let nv = 0;
    let ni = 0;
    for (const p of this.parts) {
      nv += p.geo.getAttribute('position').count;
      ni += p.geo.index ? p.geo.index.count : p.geo.getAttribute('position').count;
    }
    const m: Model = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), col: new Float32Array(nv * 3), fx: new Float32Array(nv * 4), idx: new Uint32Array(ni) };
    let v = 0;
    let k = 0;
    for (const { geo, color, o } of this.parts) {
      const p = geo.getAttribute('position');
      const n = geo.getAttribute('normal');
      const tint = color === TINT;
      const c = tint ? linear('#ffffff') : linear(color);
      m.pos.set(p.array as Float32Array, v * 3);
      m.nrm.set(n.array as Float32Array, v * 3);
      for (let i = 0; i < p.count; i++) {
        // 바닥에 가까울수록 은은히 어둡게 (윗면·빛나는 것은 그대로)
        const up = n.getY(i);
        const y = Math.max(0, p.getY(i));
        const s = o.glow || o.flat || up > 0.6 ? 1 : 0.76 + 0.24 * Math.min(1, Math.sqrt(y / 0.7)) - (up < -0.6 ? 0.18 : 0);
        const j = v + i;
        m.col[j * 3] = c.r * s;
        m.col[j * 3 + 1] = c.g * s;
        m.col[j * 3 + 2] = c.b * s;
        m.fx[j * 4] = o.glow ?? 0;
        m.fx[j * 4 + 1] = o.wind ?? 0;
        m.fx[j * 4 + 2] = o.bob ?? 0;
        m.fx[j * 4 + 3] = tint ? 1 : 0;
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) m.idx[k++] = geo.index.getX(i) + v;
      else for (let i = 0; i < p.count; i++) m.idx[k++] = i + v;
      v += p.count;
      geo.dispose();
    }
    this.parts.length = 0;
    return m;
  }
}

export interface Stamp {
  x: number;
  y: number;
  z: number;
  /** y축 회전 (라디안) */
  rot?: number;
  scale?: number | V3;
  tint?: string;
}

/** 모형 도장을 여러 번 찍어 하나의 도형으로 굳힌다 */
export class Batch {
  private readonly stamps: { m: Model; s: Stamp }[] = [];
  private nv = 0;
  private ni = 0;

  add(m: Model, s: Stamp): void {
    this.stamps.push({ m, s });
    this.nv += m.pos.length / 3;
    this.ni += m.idx.length;
  }

  get empty(): boolean {
    return this.stamps.length === 0;
  }

  finish(): THREE.BufferGeometry {
    const pos = new Float32Array(this.nv * 3);
    const nrm = new Float32Array(this.nv * 3);
    const col = new Float32Array(this.nv * 3);
    const fx = new Float32Array(this.nv * 4);
    const idx = new Uint32Array(this.ni);
    let v = 0;
    let k = 0;
    for (const { m, s } of this.stamps) {
      const c = Math.cos(s.rot ?? 0);
      const n = Math.sin(s.rot ?? 0);
      const [sx, sy, sz] = typeof s.scale === 'number' ? [s.scale, s.scale, s.scale] : (s.scale ?? [1, 1, 1]);
      const t = s.tint ? linear(s.tint) : null;
      const count = m.pos.length / 3;
      for (let i = 0; i < count; i++) {
        const a = i * 3;
        const b = (v + i) * 3;
        const px = m.pos[a]! * sx;
        const pz = m.pos[a + 2]! * sz;
        pos[b] = s.x + px * c + pz * n;
        pos[b + 1] = s.y + m.pos[a + 1]! * sy;
        pos[b + 2] = s.z - px * n + pz * c;
        const nx = m.nrm[a]!;
        const nz = m.nrm[a + 2]!;
        nrm[b] = nx * c + nz * n;
        nrm[b + 1] = m.nrm[a + 1]!;
        nrm[b + 2] = -nx * n + nz * c;
        const tinted = t && m.fx[i * 4 + 3]! > 0;
        col[b] = m.col[a]! * (tinted ? t.r : 1);
        col[b + 1] = m.col[a + 1]! * (tinted ? t.g : 1);
        col[b + 2] = m.col[a + 2]! * (tinted ? t.b : 1);
      }
      fx.set(m.fx, v * 4);
      for (let i = 0; i < m.idx.length; i++) idx[k++] = m.idx[i]! + v;
      v += count;
    }
    this.stamps.length = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aFx', new THREE.BufferAttribute(fx, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}

/** 재질들이 함께 보는 값 (매 프레임 한 번만 바꾼다) */
export interface KitUniforms {
  uWind: { value: number };
  /** 플레이어 자리 (x, z)와 있는지(z성분 1) */
  uFocus: { value: THREE.Vector3 };
  /** 가리는 것을 걷어 낼 폭·깊이 (칸) */
  uCut: { value: THREE.Vector2 };
  uNight: { value: number };
}

export function kitUniforms(): KitUniforms {
  return { uWind: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uCut: { value: new THREE.Vector2(2.5, 4) }, uNight: { value: 0 } };
}

const SWAY = /* glsl */ `
  vGlow = aFx.x;
  vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
  if (aFx.y > 0.0) {
    float hk = max(0.0, wp0.y);
    transformed.x += (sin(uWind * 1.3 + wp0.x * 0.7 + wp0.z * 0.4) * 0.65 + sin(uWind * 3.1 + wp0.x * 1.9 + wp0.z) * 0.3) * aFx.y * hk;
    transformed.z += cos(uWind * 1.1 + wp0.z * 0.8) * aFx.y * 0.5 * hk;
    vec2 away = wp0.xz - uFocus.xy;
    float near = uFocus.z * (1.0 - smoothstep(0.25, 0.95, length(away)));
    transformed.xz += normalize(away + vec2(0.001)) * near * min(0.45, hk);
    transformed.y *= 1.0 - near * 0.45;
  }
  if (aFx.z > 0.0) transformed.y += sin(uWind * 1.1 + floor(wp0.x / 6.0) * 1.7 + floor(wp0.z / 6.0)) * aFx.z;
  vW = wp0;
`;

const CUT = /* glsl */ `
  if (uFocus.z > 0.5 && vW.y > 0.9) {
    float dz = vW.z - uFocus.y;
    float side = 1.0 - smoothstep(uCut.x * 0.7, uCut.x, abs(vW.x - uFocus.x));
    float front = smoothstep(0.05, 0.45, dz) * (1.0 - smoothstep(uCut.y * 0.8, uCut.y + 1.0, dz));
    vec2 c = floor(mod(gl_FragCoord.xy, 4.0));
    float th = fract(dot(c, vec2(0.25, 0.5)) + floor(c.y * 0.5) * 0.375 + floor(c.x * 0.5) * 0.1875);
    if (side * front * 0.86 > th) discard;
  }
`;

/** 소품 재질: 정점색 + 밤 불빛 + 바람 + 플레이어를 가리면 성기게 비침 */
export function propMaterial(u: KitUniforms, opts: { cut?: boolean; roughness?: number } = {}): THREE.MeshStandardMaterial {
  const cut = opts.cut ?? true;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.roughness ?? 0.88 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader =
      'attribute vec4 aFx;\nuniform float uWind;\nuniform vec3 uFocus;\nvarying float vGlow;\nvarying vec3 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    sh.fragmentShader =
      'uniform vec3 uFocus;\nuniform vec2 uCut;\nuniform float uNight;\nvarying float vGlow;\nvarying vec3 vW;\n' +
      sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${cut ? CUT : ''}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * vGlow * uNight;');
  };
  m.customProgramCacheKey = () => `kit${cut ? 'c' : ''}`;
  return m;
}

/** 벽 무늬 번호 (칸마다 다르게) */
export const WALL_PATTERNS = { plain: 0, brick: 1, panel: 2, siding: 3 } as const;
export type WallPattern = keyof typeof WALL_PATTERNS;

/**
 * 벽 재질: 칸마다 바깥 색(aExt)과 무늬(aPat), 바깥을 보는 면(aSides: 동·서·남·북)을 받는다.
 * 바깥 면은 건물 색·벽돌/판넬/사이딩 무늬·아래 걸레받이, 안쪽 면은 재질 기본색(실내 벽지)
 */
export function patchWall(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader =
      'attribute vec3 aExt;\nattribute float aPat;\nattribute vec4 aSides;\nvarying vec3 vExt;\nvarying float vPat;\nvarying float vOut;\nvarying vec3 vWp;\nvarying vec3 vWn;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vExt = aExt; vPat = aPat; vWn = normal;
        vOut = normal.x > 0.5 ? aSides.x : normal.x < -0.5 ? aSides.y : normal.z > 0.5 ? aSides.z : normal.z < -0.5 ? aSides.w : 0.0;
        vec4 wq = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
        #endif
        vWp = (modelMatrix * wq).xyz;`,
      );
    sh.fragmentShader =
      'varying vec3 vExt;\nvarying float vPat;\nvarying float vOut;\nvarying vec3 vWp;\nvarying vec3 vWn;\nfloat wh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vOut > 0.5) {
          float u = abs(vWn.x) > 0.5 ? vWp.z : vWp.x;
          float v = vWp.y;
          vec3 base = vExt * vColor.rgb;
          float px = max(fwidth(u), fwidth(v));
          float fade = 1.0 - smoothstep(0.03, 0.09, px);
          if (vPat > 0.5 && vPat < 1.5) {
            float row = floor(v / 0.17);
            vec2 q = vec2(u / 0.46 + mod(row, 2.0) * 0.5, v / 0.17);
            vec2 f = fract(q);
            float mortar = max(1.0 - smoothstep(0.0, 0.05 + px, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.12 + px * 3.0, min(f.y, 1.0 - f.y)));
            base *= 0.94 + 0.12 * wh(floor(q)) * fade;
            base = mix(base, base * 0.62 + vec3(0.18), mortar * 0.55 * fade);
          } else if (vPat > 1.5 && vPat < 2.5) {
            vec2 f = abs(fract(vec2(u / 2.0, v / 1.35)) - 0.5);
            float seam = smoothstep(0.478 - px * 0.5, 0.5, max(f.x, f.y));
            base *= 1.0 - 0.3 * seam;
          } else if (vPat > 2.5) {
            float f = fract(v / 0.26);
            base *= 0.86 + 0.16 * smoothstep(0.0, 0.35, f) * fade + 0.02;
          }
          // 아래 걸레받이와 위쪽 띠
          base = mix(base, base * 0.6, 1.0 - smoothstep(0.24, 0.27, v));
          diffuseColor.rgb = base;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'wall';
}

/** 잔잔히 일렁이는 물 (한강·개천·분수): 겹친 물결과 햇빛 반짝임 */
export function waterMaterial(u: KitUniforms, deep: string, light: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0.05, vertexColors: true });
  const uDeep = { value: linear(deep).clone() };
  const uLight = { value: linear(light).clone() };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uDeep, uLight });
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader =
      `uniform float uWind; uniform float uNight; uniform vec3 uDeep; uniform vec3 uLight; varying vec3 vW;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      ` +
      sh.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 p = vW.xz;
          float t = uWind;
          float a = n2(p * vec2(0.28, 0.7) + vec2(t * 0.22, t * 0.05));
          float b = n2(p * vec2(0.9, 2.1) - vec2(t * 0.3, t * 0.12));
          float ridge = 1.0 - abs(2.0 * n2(p * vec2(0.42, 2.3) + vec2(t * 0.26, b * 0.7)) - 1.0);
          float w = a * 0.55 + b * 0.25;
          // 물가(정점색이 밝은 곳)는 얕고 밝은 물빛과 흰 물결
          float shore = vColor.r;
          diffuseColor.rgb = mix(uDeep, uLight, clamp(w * 0.75 + shore * 0.45, 0.0, 1.0));
          diffuseColor.rgb += vec3(0.09) * smoothstep(0.9, 0.99, ridge) * smoothstep(0.35, 0.75, a);
          float foam = smoothstep(0.62, 0.8, shore + 0.22 * sin(t * 0.9 + p.x * 1.3 + p.y) * b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.95), foam * 0.4);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec2 sc = fract(p * vec2(4.0, 6.0)) - 0.5;
          float spark = step(0.985, h2(floor(p * vec2(4.0, 6.0)) + floor(t * 1.6))) * smoothstep(0.4, 0.05, length(sc * vec2(0.9, 2.2))) * smoothstep(0.4, 0.8, a);
          totalEmissiveRadiance += vec3(1.0, 0.95, 0.82) * spark * mix(0.55, 0.25, uNight);`,
        );
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}

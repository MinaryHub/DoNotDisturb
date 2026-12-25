import { FONT } from '../font';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameConfig } from '../../core/config';
import { inRect, type Rect, type TileMap, type Vec2 } from '../../world/TileMap';
import type { RoofBuilding } from '../draw/ambient';
import { BUS_BODY, BUS_LENGTH, BUS_WIDTH } from '../draw/bus';
import type { Look } from '../draw/people';
import { cellHash, Dresser, findLanes, type DressTree } from '../../world/Dressing';
import { buildWorld } from '../../world/World';
import { Batch, kitUniforms, linear, ModelBuilder, patchWall, propMaterial, WALL_PATTERNS, waterMaterial, type Model, type WallPattern } from './kit';
import { FURNITURE, furnitureModel, type Face } from './furniture';
import { roofGeometry } from './roofs3d';
import { streetModel } from './streetModels';
import { Traffic } from './Traffic';

// 3D 시점: 위에서 비스듬히 내려다보는 Three.js 장면.
// 게임 판정(충돌·시야·길찾기)은 2D 타일 그대로이고, 이 장면은 그리기만 한다.
// 바닥은 2D 렌더러의 바닥 청크 그림을 텍스처로 쓰고, 벽은 높이만큼 세운 상자, 가구(furniture.ts)·거리 소품(streetModels.ts)·사람은 도형을 조합한다.
// 가로수·가게 앞·창문을 어디에 둘지는 world/Dressing.ts가 정하고, 청크마다 한 덩어리로 묶어 한 번에 그린다.
// 시야 콘·시선 선·소리 파동 같은 바닥 표시는 2D 렌더러가 그린 캔버스를 바닥 바로 위 평면에 덮는다.
// 넓은 도시(1100×450칸)는 한 번에 만들 수 없어 카메라 둘레의 16×16 청크만 만들고, 멀어진 청크는 버린다.
// 좌표: 월드 (x, y) → Three (x, 0, y). 높이는 Three y.

export interface Person3D {
  id: string;
  x: number;
  y: number;
  facing: number;
  look: Look;
  walking: boolean;
  walkPhase: number;
  height: number;
  kind: 'person' | 'cat';
  /** 0~1: 홍조 (얼굴이 붉어짐) */
  blush?: number;
  /** 0~1: 번아웃으로 주저앉음 */
  sink?: number;
  /** 폰을 들여다봄 */
  phone?: boolean;
  seated?: boolean;
  /** 내 사람: 노란 빛 */
  ally?: boolean;
  /** 이름 없는 행인 (그림자를 드리우지 않아 가볍게) */
  crowd?: boolean;
  /** 지쳐서 얼굴이 보이지 않음 */
  faceless?: boolean;
  /** 공유 자전거를 타고 있음 */
  bike?: boolean;
  running?: boolean;
  /** 0~1: 긴장 (어깨가 오르고 움츠린다) */
  tension?: number;
  /** 0~1: 지침 (고개가 처진다) */
  tired?: number;
  /** 0~1: 진땀 (떨린다) */
  tremble?: number;
  /** 0~1: 안전지대 (어깨가 풀린다) */
  relax?: number;
  /** 고개를 돌린 각도 (몸 기준, 라디안). 있으면 그쪽을 본다 (나를 알아챈 사람) */
  headTurn?: number;
  gesture?: 'none' | 'reach' | 'wave' | 'laugh';
  /** 0~1: 다가오는 사람이 심리적으로 살짝 커 보임 */
  looming?: number;
  /** 휴식 중 손에 든 물건 */
  breakKind?: 'drink' | 'eat' | 'book' | 'fidget' | null;
}

export interface Bus3D {
  key: string;
  x: number;
  y: number;
  dir: number;
  stopped: boolean;
}

export interface Label3D {
  x: number;
  y: number;
  text: string;
  color?: string;
}

export interface Frame3D {
  /** 카메라가 바라보는 바닥 점 */
  target: Vec2;
  /** 1 = 기본. 작을수록 멀어진다 (Danger 줌 아웃) */
  zoom: number;
  /** 0~1: 벽이 솟고 어두워지는 정도 */
  closeIn: number;
  people: Person3D[];
  /** 앞을 가리는 벽을 낮출 기준점 (플레이어) */
  focus: Vec2 | null;
  time: number;
  /** 0(낮) ~ 1(밤). 실내 층이면 0 */
  night: number;
  /** 플레이어가 실내에 있는지 (밤에도 불이 켜져 있다) */
  indoor: boolean;
  buses: Bus3D[];
  /** 목표 지점: 떠 있는 화살표 (지붕 아래면 지붕 위에) */
  beacons: Vec2[];
  dt: number;
  /** 하루 시각(분) — 태양 호 각도 계산 */
  minutes: number;
  raining: boolean;
  sanctuary: number;
  tired: number;
  danger: number;
  critical: number;
  migraine: number;
  distortion: number;
  chromatic: boolean;
  softGlow: boolean;
  flash: boolean;
  /** 선택적 색채로 온기를 남길 월드 좌표 (최대 4개) */
  selectivePoints?: Vec2[];
  /** 그날만 서는 노점 */
  stalls?: readonly { rect: Rect; color: string }[];
}

export interface Scene3DExtras {
  /** 이 층의 건물 지붕 (지상만) */
  roofs: readonly RoofBuilding[];
  labels: Label3D[];
  /** 가로등 자리 */
  lamps: Vec2[];
}

interface Tile3D {
  x: number;
  y: number;
  h: number;
  tall: boolean;
}

interface BlockGroup {
  mesh: THREE.InstancedMesh;
  /** 플레이어를 가리는 칸만 모아 반투명하게 그리는 짝 */
  ghost: THREE.InstancedMesh;
  tiles: Tile3D[];
}

interface WallGroup extends BlockGroup {
  /** 칸마다 [바깥 색 3, 무늬 1, 바깥 면 4] — 비쳐 보이는 짝에도 옮겨 적는다 */
  ext: Float32Array;
}

interface TreeGroup {
  trunk: THREE.InstancedMesh;
  canopy: THREE.InstancedMesh;
  /** 플레이어를 가리는 수관 (반투명) */
  ghost: THREE.InstancedMesh;
  tiles: DressTree[];
}

interface TileMat {
  mat: THREE.MeshStandardMaterial;
  /** 플레이어를 가릴 때 쓰는 반투명 짝 */
  ghost: THREE.MeshStandardMaterial;
  base: THREE.Color;
  tall: boolean;
  glass: boolean;
}

/** 가구 한 덩어리: 붙어 있는 같은 칸을 직사각형으로 묶어 둥근 상자 하나로 (침대·책상이 칸마다 쪼개져 보이지 않게) */
interface Piece {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  tall: boolean;
}

interface Chunk3D {
  cx: number;
  cy: number;
  floor: THREE.Mesh | null;
  blocks: WallGroup[];
  pieces: Piece[];
  trees: TreeGroup | null;
  /** 소품 한 덩어리 (가로등·화단·창문·가구…) */
  props: THREE.Mesh | null;
  water: THREE.Mesh | null;
}

interface Roof3D {
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  /** 플레이어를 가리는 정도 (부드럽게 바뀐다) */
  occl: number;
}

interface CrowdInstanced3D {
  blob: THREE.InstancedMesh;
  torso: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  hair: THREE.InstancedMesh;
  legL: THREE.InstancedMesh;
  legR: THREE.InstancedMesh;
  umbrella: THREE.InstancedMesh;
}

const OVERLAY_TILES = { w: 64, h: 40 };
/** 층 높이 배율을 받는 구조물 (벽·창·닫힌 문). 가구는 그대로 */
const STRUCTURE = new Set(['wall', 'window', 'doorClosed']);
const PERSON_TTL = 4;
const CROWD_CAP = 180;
const LAMP_POOL_SIZE = 6;
const UP = new THREE.Vector3(0, 1, 0);
const WARM_WHITE = new THREE.Color('#fff3e2');
const NIGHT_SKY = new THREE.Color('#9fb0e8');
/** 화면 품질 '낮음'에서 빼는 잔 장식 */
const FINE_DETAIL = new Set(['tuft', 'tuftTall', 'flowers', 'leafLitter', 'rock', 'bank', 'poster', 'pipe']);
/** 가구 칸 → 곁의 상호작용 종류 → 모형 */
const FURNITURE_ROLES: Record<string, Record<string, string>> = { desk: { piano: 'piano' }, counter: { sink: 'sinkCounter', drip: 'kitchen' } };
const BIKES = ['bikeRed', 'bikeBlue', 'bikeYellow', 'bikeGreen'];
/** city.json props → 모형. 맨홀은 바닥 그림 그대로 */
const PROP_MODELS: Record<string, { model: string; tint?: string }> = {
  lamp: { model: 'lamp' },
  bin: { model: 'bin' },
  bike: { model: 'bikeRed' },
  aircon: { model: 'aircon' },
  pot: { model: 'pot' },
  hydrant: { model: 'hydrant' },
  recycleGreen: { model: 'recycle', tint: '#6fae7f' },
  recycleBlue: { model: 'recycle', tint: '#6f97c4' },
  recycleYellow: { model: 'recycle', tint: '#e3bb5c' },
  catBowl: { model: 'catBowl' },
  busStop: { model: 'busStop' },
};
/** 3D 장면이 모형으로 세우는 소품 (바닥 그림에서는 뺀다) */
export const MODELED_PROPS: ReadonlySet<string> = new Set(Object.keys(PROP_MODELS));

const POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uTexel;
  uniform float uExposure;
  uniform float uSoftGlow;
  uniform float uGlowAmt;
  uniform float uLift;
  uniform vec3 uLiftColor;
  uniform float uChromatic;
  uniform float uMigraine;
  uniform float uDistortion;
  uniform float uDesat;
  uniform float uSanctuary;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uTime;
  uniform float uFlash;
  uniform int uSelectiveCount;
  uniform vec2 uSelectiveUv[4];
  varying vec2 vUv;

  vec3 acesFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 toSrgb(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    vec2 uv = vUv;
    vec3 col;
    if (uChromatic > 0.5 && uMigraine > 0.03) {
      float off = uMigraine * uDistortion * (0.002 + 0.004 * uMigraine) * (1.0 + 0.25 * sin(uTime * 5.0));
      vec2 dir = normalize(uv - 0.5 + vec2(0.0001));
      col.r = texture2D(uTex, clamp(uv + dir * off, 0.0, 1.0)).r;
      col.g = texture2D(uTex, uv).g;
      col.b = texture2D(uTex, clamp(uv - dir * off, 0.0, 1.0)).b;
    } else {
      col = texture2D(uTex, uv).rgb;
    }

    // 5-탭 부드러운 빛(할레이션)
    if (uSoftGlow > 0.5 && uGlowAmt > 0.001) {
      vec2 r = uTexel * 3.5;
      vec3 blur = (
        texture2D(uTex, clamp(uv + vec2(r.x, r.y), 0.0, 1.0)).rgb +
        texture2D(uTex, clamp(uv + vec2(-r.x, r.y), 0.0, 1.0)).rgb +
        texture2D(uTex, clamp(uv + vec2(r.x, -r.y), 0.0, 1.0)).rgb +
        texture2D(uTex, clamp(uv + vec2(-r.x, -r.y), 0.0, 1.0)).rgb +
        col
      ) * 0.2;
      col += max(blur - vec3(0.45), vec3(0.0)) * uGlowAmt * 0.9;
    }

    // ACES 톤 매핑 + sRGB 변환
    col = acesFilm(col * uExposure);
    col = toSrgb(col);

    // 선택적 색채: 채도가 빠져도 나·아군·고양이·조용한 곳은 색을 유지
    float keepColor = 0.0;
    for (int i = 0; i < 4; i++) {
      if (i >= uSelectiveCount) break;
      float d = distance(uv, uSelectiveUv[i]);
      keepColor = max(keepColor, smoothstep(0.22, 0.06, d));
    }
    float desat = uDesat * (1.0 - keepColor * 0.85);
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(luma), clamp(desat, 0.0, 0.85));

    // 안전지대 온기 앰버 톤
    if (uSanctuary > 0.01) {
      vec3 amber = vec3(luma * 1.12, luma * 0.96, luma * 0.74);
      col = mix(col, amber, uSanctuary * 0.34);
    }

    // 어두운 곳 들림(리프트)
    if (uLift > 0.001) {
      col = mix(col, max(col, uLiftColor), uLift);
    }

    // 가장자리 비네팅
    if (uVignette > 0.001) {
      float vd = distance(uv, vec2(0.5)) * 1.45;
      col *= 1.0 - smoothstep(0.58, 1.2, vd) * uVignette;
    }

    // 필름 결 (깜빡임 끄기 시 고정)
    if (uGrain > 0.001) {
      float tStep = uFlash > 0.5 ? floor(uTime * 12.0) : 0.0;
      float g = hash(uv * 512.0 + tStep * 17.3) - 0.5;
      col += g * uGrain * 0.14;
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export class Scene3D {
  readonly canvas: HTMLCanvasElement;
  /** 바닥 표시를 그릴 캔버스 (2D 렌더러가 매 프레임 채운다). overlayRect가 덮는 월드 영역 */
  readonly overlay: HTMLCanvasElement;
  overlayRect: Rect = [0, 0, OVERLAY_TILES.w, OVERLAY_TILES.h];
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly glow: THREE.PointLight;
  private readonly lampLights: THREE.PointLight[] = [];
  private lampCoords: Vec2[] = [];
  private lampPools: THREE.InstancedMesh | null = null;
  private readonly chunks = new Map<string, Chunk3D>();
  private readonly people = new Map<string, { g: THREE.Group; seen: number }>();
  private readonly crowd: CrowdInstanced3D;
  private readonly roofs = new Map<RoofBuilding, Roof3D>();
  private readonly styles = new Map<RoofBuilding, { color: string; pattern: WallPattern; roof: string }>();
  private readonly labels = new Map<Label3D, THREE.Sprite>();
  private readonly buses = new Map<string, THREE.Group>();
  private readonly beacons: THREE.Group[] = [];
  private readonly overlayTex: THREE.CanvasTexture;
  private readonly overlayMesh: THREE.Mesh;
  private readonly tmp = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly eul = new THREE.Euler();
  private readonly pos3 = new THREE.Vector3();
  private readonly scl3 = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly colTmp = new THREE.Color();
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndc = new THREE.Vector2();
  private rt: THREE.WebGLRenderTarget | null = null;
  private readonly postScene = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly postGeo = new THREE.PlaneGeometry(2, 2);
  private readonly postMat: THREE.ShaderMaterial;
  private postOk = true;
  private lastCalls = 0;
  private lastTriangles = 0;
  private lastRaining = false;
  private w = 1;
  private h = 1;
  private readonly lite: boolean;
  private readonly palette: Record<string, string>;
  private readonly outdoorSky: boolean;
  private readonly cfg3: NonNullable<GameConfig['presentation']['view3d']>;
  /** 공유 자원 (청크마다 만들지 않는다) */
  /** 벽·창·문: 모서리는 반듯하게 (이어진 벽에 홈이 생기지 않게), 바닥 쪽은 은은하게 어둡다 */
  private readonly box = shadeByHeight(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  private readonly floorGeo: THREE.PlaneGeometry;
  private readonly mats = new Map<string, TileMat>();
  /** 재질들이 함께 보는 값: 바람 시간·플레이어 자리·밤 */
  private readonly kit = kitUniforms();
  private readonly propMat: THREE.MeshStandardMaterial;
  /** 키 큰 가구: Danger에서 솟고 어두워지며, 플레이어를 가리면 비친다 */
  private readonly tallMat: THREE.MeshStandardMaterial;
  private readonly tallGhost: THREE.MeshStandardMaterial;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly dresser: Dresser;
  private readonly traffic: Traffic | null;
  private readonly stalls = new Map<string, THREE.Mesh>();
  private stallKey = '';
  /** 0 바깥 ~ 1 실내 */
  private inside = 0;
  private readonly lowSun: THREE.Color;
  private detail: 'low' | 'medium' | 'high' = 'high';
  private readonly trunkGeo: THREE.CylinderGeometry;
  private readonly canopyGeo: THREE.BufferGeometry;
  private readonly trunkMat: THREE.MeshStandardMaterial;
  private readonly canopyMat: THREE.MeshStandardMaterial;
  private readonly canopyGhost: THREE.MeshStandardMaterial;
  /** 벽 높이를 다시 계산해야 하는지 알아보는 열쇠 */
  private blockKey = '';
  private readonly wallScale: number;
  /** 지상 건물 벽 높이 = 지붕 높이 */
  readonly roofHeight: number;

  constructor(
    private readonly cfg: GameConfig,
    private readonly map: TileMap,
    readonly layer: { id: string; rect: Rect },
    private readonly floorChunk: (cx: number, cy: number) => HTMLCanvasElement | null,
    private readonly chunkSize: number,
    private readonly extras: Scene3DExtras,
  ) {
    this.cfg3 = cfg.presentation.view3d!;
    this.wallScale = this.cfg3.wallScale[layer.id] ?? 1;
    this.roofHeight = (cfg.presentation.view25d?.heights['wall'] ?? 1.35) * this.wallScale;
    this.canvas = document.createElement('canvas');
    // 휴대폰·태블릿: 해상도·그림자를 낮춰 가볍게
    this.lite = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !this.lite, alpha: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = this.cfg3.shadows;
    // 부드러운 그림자: 번지는 가장자리 (휴대폰은 가벼운 PCF)
    this.renderer.shadowMap.type = this.lite ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // 톤 매핑: 기본은 ACES, 후처리 셰이더를 쓸 때는 셰이더 안에서 직접 수행한다
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.cfg3.exposure;
    this.palette = this.cfg3.palette;
    // 하늘·안개: 지상은 멀수록 하늘색으로 옅어진다 (실내 층은 따뜻한 어둠)
    this.outdoorSky = layer.id === 'ground';
    this.scene.background = new THREE.Color(this.outdoorSky ? this.cfg3.sky.day : this.cfg3.sky.indoor);
    if (this.outdoorSky) this.scene.fog = new THREE.Fog(this.cfg3.sky.day, 30, 70);
    this.camera = new THREE.PerspectiveCamera(this.cfg3.fov, 1, 0.5, 400);

    // 빛: 하늘·바닥 반사 + 비스듬한 해 (그림자). 그늘이 너무 깊지 않게 하늘빛을 넉넉히, 해는 따뜻하고 약하게
    this.hemi = new THREE.HemisphereLight(this.cfg3.light.skyColor, this.cfg3.light.groundColor, 1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(this.cfg3.light.sunColor, 1);
    this.sun.castShadow = this.cfg3.shadows;
    this.sun.shadow.mapSize.setScalar(this.lite ? 1024 : 2048);
    this.sun.shadow.radius = this.cfg3.shadowSoftness;
    this.sun.shadow.blurSamples = 12;
    const sc = this.sun.shadow.camera;
    sc.left = -30;
    sc.right = 30;
    sc.top = 30;
    sc.bottom = -30;
    sc.far = 140;
    this.sun.shadow.bias = this.lite ? -0.0008 : -0.0004;
    this.scene.add(this.sun, this.sun.target);
    this.glow = new THREE.PointLight('#ffd9a0', 0, 7, 1.6);
    this.scene.add(this.glow);
    if (this.outdoorSky) {
      for (let i = 0; i < LAMP_POOL_SIZE; i++) {
        const pl = new THREE.PointLight('#ffcf8a', 0, 10, 1.8);
        this.scene.add(pl);
        this.lampLights.push(pl);
      }
    }

    this.floorGeo = new THREE.PlaneGeometry(chunkSize, chunkSize);
    const tr = this.cfg3.tree;
    this.trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, tr.trunk, 8).translate(0, tr.trunk / 2, 0);
    // 수관: 둥근 덩어리 셋을 겹쳐 몽글몽글하게
    const c = tr.canopy;
    this.canopyGeo = mergeGeometries([
      new THREE.IcosahedronGeometry(c * 0.8, 2),
      new THREE.IcosahedronGeometry(c * 0.62, 2).translate(c * 0.5, -c * 0.15, c * 0.2),
      new THREE.IcosahedronGeometry(c * 0.58, 2).translate(-c * 0.42, -c * 0.1, -c * 0.3),
      new THREE.IcosahedronGeometry(c * 0.5, 2).translate(c * 0.05, c * 0.38, -c * 0.1),
    ])!;
    // 수관 색은 나무마다 다르다 (가로수는 길마다 한 가지 빛깔)
    this.canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
    this.trunkMat = new THREE.MeshStandardMaterial({ color: this.colorOf('trunk', '#6b4f3a'), roughness: 0.95 });
    this.canopyGhost = this.ghostOf(this.canopyMat);
    // 바람: 수관이 느리게 일렁인다 (나무마다 박자가 다르게)
    this.windy(this.canopyMat, 0.05);
    this.windy(this.canopyGhost, 0.05);
    this.lowSun = new THREE.Color(this.cfg3.light.lowSunColor);
    this.propMat = propMaterial(this.kit);
    this.tallMat = propMaterial(this.kit, { cut: false });
    this.tallGhost = this.ghostOf(this.tallMat);
    this.tallGhost.onBeforeCompile = this.tallMat.onBeforeCompile;
    this.tallGhost.customProgramCacheKey = this.tallMat.customProgramCacheKey;
    this.waterMat = waterMaterial(this.kit, this.colorOf('waterDeep', '#5f9bb0'), this.colorOf('waterLight', '#a9d3d6'));
    this.kit.uCut.value.set(this.cfg3.cutawayWidth, this.cfg3.cutawayDepth);
    const world = buildWorld(cfg.world, cfg.tiles);
    this.dresser = new Dresser(world, cfg.dressing, layer.rect, this.roofHeight);
    this.traffic = this.outdoorSky ? new Traffic(this.scene, findLanes(cfg.world, map), cfg.dressing.traffic, this.kit, poolGlowTexture()) : null;
    this.buildLamps();
    this.crowd = this.buildCrowdInstanced();

    this.overlay = document.createElement('canvas');
    this.overlay.width = OVERLAY_TILES.w * 24;
    this.overlay.height = OVERLAY_TILES.h * 24;
    this.overlayTex = new THREE.CanvasTexture(this.overlay);
    this.overlayTex.colorSpace = THREE.SRGBColorSpace;
    this.overlayMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(OVERLAY_TILES.w, OVERLAY_TILES.h),
      // 바닥 표시는 2D와 같은 색 그대로 (톤 매핑을 거치지 않는다)
      new THREE.MeshBasicMaterial({ map: this.overlayTex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.overlayMesh.rotation.x = -Math.PI / 2;
    this.overlayMesh.renderOrder = 1;
    this.scene.add(this.overlayMesh);

    // 단일 패스 심리 후처리 셰이더
    const soft = cfg.presentation.soft;
    const liftCol = new THREE.Color(soft?.liftColor ?? '#28222a');
    this.postMat = new THREE.ShaderMaterial({
      vertexShader: POST_VERT,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uExposure: { value: this.cfg3.exposure },
        uSoftGlow: { value: 1 },
        uGlowAmt: { value: soft?.glow ?? 0.12 },
        uLift: { value: soft?.lift ?? 0.04 },
        uLiftColor: { value: liftCol },
        uChromatic: { value: 1 },
        uMigraine: { value: 0 },
        uDistortion: { value: 1 },
        uDesat: { value: 0 },
        uSanctuary: { value: 0 },
        uVignette: { value: cfg.presentation.particles.vignette },
        uGrain: { value: cfg.presentation.particles.grain },
        uTime: { value: 0 },
        uFlash: { value: 1 },
        uSelectiveCount: { value: 0 },
        uSelectiveUv: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
      },
    });
    this.postScene.add(new THREE.Mesh(this.postGeo, this.postMat));
  }

  get overlayScale(): number {
    return this.overlay.width / OVERLAY_TILES.w;
  }

  /** 디버그: 마지막 프레임의 그리기 호출 수, 삼각형 수, 올라 있는 청크 수 */
  stats(): { calls: number; triangles: number; chunks: number; cars: number } {
    return { calls: this.lastCalls, triangles: this.lastTriangles, chunks: this.chunks.size, cars: this.traffic?.count ?? 0 };
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    const pr = this.lite ? Math.min(dpr, 1.5) : dpr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    const rw = Math.max(1, Math.round(this.w * pr));
    const rh = Math.max(1, Math.round(this.h * pr));
    this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(rw, rh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      // 후처리를 거치면 화면의 계단 없애기가 듣지 않아 여기서 한다. 어두운 곳의 띠를 막으려 반정밀도
      type: THREE.HalfFloatType,
      samples: this.lite ? 2 : 4,
    });
    (this.postMat.uniforms['uTexel']!.value as THREE.Vector2).set(1 / rw, 1 / rh);
  }

  /** 화면 품질: 낮음은 그림자를 끄고, 보통은 그림자를 작게 */
  setQuality(q: 'low' | 'medium' | 'high'): void {
    if (this.detail !== q) {
      this.detail = q;
      // 장식의 양이 달라진다: 다음 프레임에 다시 만든다
      for (const k of [...this.chunks.keys()]) this.unload(k);
    }
    const on = this.cfg3.shadows && q !== 'low';
    this.sun.castShadow = on;
    const size = this.lite || q === 'medium' ? 1024 : 2048;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.setScalar(size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** 바닥 표시 캔버스가 덮을 영역을 카메라 주변으로 옮긴다 (2D 렌더러가 그리기 전에) */
  placeOverlay(target: Vec2): void {
    const x0 = Math.floor(target.x - OVERLAY_TILES.w / 2);
    const y0 = Math.floor(target.y - OVERLAY_TILES.h / 2 + 4);
    this.overlayRect = [x0, y0, OVERLAY_TILES.w, OVERLAY_TILES.h];
    this.overlayMesh.position.set(x0 + OVERLAY_TILES.w / 2, 0.02, y0 + OVERLAY_TILES.h / 2);
  }

  /** 월드 점(높이 h칸) → 화면 CSS px */
  project(x: number, y: number, h: number): Vec2 {
    this.v.set(x, h, y).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (-this.v.y * 0.5 + 0.5) * this.h };
  }

  /** 화면 CSS px → 바닥(y=0) 월드 좌표 */
  unprojectGround(screenX: number, screenY: number): Vec2 | null {
    this.ndc.set((screenX / this.w) * 2 - 1, -(screenY / this.h) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.v);
    if (!hit) return null;
    return { x: hit.x, y: hit.z };
  }

  render(f: Frame3D): void {
    const c = this.cfg3;
    const pitch = (c.pitchDeg * Math.PI) / 180;
    const dist = (c.distance * (1 + (c.dangerDistance - 1) * f.closeIn)) / Math.max(0.3, f.zoom);
    const t = f.target;
    this.camera.position.set(t.x, Math.sin(pitch) * dist, t.y + Math.cos(pitch) * dist);
    this.camera.lookAt(t.x, 0, t.y);
    this.camera.updateMatrixWorld();

    // 시각에 따른 태양 호 (06:00 동쪽 저각 → 12:30 정오 고각 → 19:00 서쪽 저각)
    const dayK = Math.max(0, Math.min(1, (f.minutes - 360) / 780));
    const sunAz = (dayK - 0.5) * Math.PI * 0.85;
    const sunEl = 0.42 + Math.sin(dayK * Math.PI) * 0.72;
    const sunR = 28;
    this.sun.position.set(t.x - Math.sin(sunAz) * Math.cos(sunEl) * sunR, Math.sin(sunEl) * sunR, t.y - Math.cos(sunAz) * Math.cos(sunEl) * sunR * 0.55 - 4);
    this.sun.target.position.set(t.x, 0, t.y);
    this.sun.target.updateMatrixWorld();

    // 비 오는 날 젖은 바닥 반사
    if (f.raining !== this.lastRaining) {
      this.lastRaining = f.raining;
      for (const ch of this.chunks.values()) {
        if (!ch.floor) continue;
        const fm = ch.floor.material as THREE.MeshStandardMaterial;
        fm.roughness = f.raining ? 0.36 : 0.95;
        fm.metalness = f.raining ? 0.14 : 0.0;
        fm.needsUpdate = true;
      }
    }

    this.light(f);
    this.kit.uWind.value = f.time;
    this.kit.uNight.value = this.outdoorSky ? 0.12 + f.night * 0.95 : 0.6;
    this.kit.uFocus.value.set(f.focus?.x ?? 0, f.focus?.y ?? 0, f.focus ? 1 : 0);
    if (this.outdoorSky) {
      const sky = this.cfg3.sky;
      const col = new THREE.Color(sky.day).lerp(new THREE.Color(sky.dusk), Math.min(1, f.night * 2)).lerp(new THREE.Color(sky.night), Math.max(0, f.night * 2 - 1));
      (this.scene.background as THREE.Color).copy(col);
      const fog = this.scene.fog as THREE.Fog;
      fog.color.copy(col);
      fog.near = dist * sky.fogNear;
      fog.far = dist * sky.fogFar;
    }

    const built = this.stream(t);
    this.updateBlocks(f, built);
    this.updateRoofs(f);
    this.updateLabels(t);
    this.updateBuses(f);
    this.updateStalls(f.stalls ?? []);
    this.traffic?.update({ dt: f.dt, time: f.time, night: f.night, target: t, view: 26 * (dist / c.distance), buses: f.buses, people: f.people });
    this.updateBeacons(f);
    this.updatePeople(f);
    this.overlayTex.needsUpdate = true;

    if (this.rt && this.postOk) {
      const u = this.postMat.uniforms;
      const fx = this.cfg.presentation.fx;
      u['uTex']!.value = this.rt.texture;
      u['uExposure']!.value = this.cfg3.exposure * (1 + f.migraine * 0.12 * f.distortion - f.critical * 0.1 + f.sanctuary * 0.04);
      u['uSoftGlow']!.value = f.softGlow ? 1 : 0;
      u['uChromatic']!.value = f.chromatic ? 1 : 0;
      u['uMigraine']!.value = f.migraine;
      u['uDistortion']!.value = f.distortion;
      u['uDesat']!.value = Math.min(0.85, f.tired * fx.tiredDesaturation + f.danger * 0.2 + f.critical * 0.25);
      u['uSanctuary']!.value = f.sanctuary;
      u['uTime']!.value = f.time;
      u['uFlash']!.value = f.flash ? 1 : 0;
      const pts = f.selectivePoints ?? [];
      const uvs = u['uSelectiveUv']!.value as THREE.Vector2[];
      const count = Math.min(4, pts.length);
      u['uSelectiveCount']!.value = count;
      for (let i = 0; i < count; i++) {
        const sp = this.project(pts[i]!.x, pts[i]!.y, 0.5);
        uvs[i]!.set(sp.x / this.w, 1 - sp.y / this.h);
      }
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.setRenderTarget(this.rt);
      this.renderer.render(this.scene, this.camera);
      const r = this.renderer.info.render;
      this.lastCalls = r.calls + 1;
      this.lastTriangles = r.triangles + 2;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.postScene, this.postCam);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    } else {
      this.renderer.render(this.scene, this.camera);
      const r = this.renderer.info.render;
      this.lastCalls = r.calls;
      this.lastTriangles = r.triangles;
    }
  }

  dispose(): void {
    for (const k of [...this.chunks.keys()]) this.unload(k);
    for (const r of this.roofs.values()) this.disposeObject(r.group);
    for (const s of this.labels.values()) this.disposeObject(s);
    for (const p of this.people.values()) this.disposeObject(p.g);
    for (const b of this.buses.values()) this.disposeObject(b);
    for (const b of this.beacons) this.disposeObject(b);
    if (this.lampPools) this.disposeObject(this.lampPools);
    this.traffic?.dispose();
    for (const m of this.stalls.values()) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    for (const m of Object.values(this.crowd)) this.disposeObject(m);
    this.rt?.dispose();
    this.postGeo.dispose();
    this.postMat.dispose();
    this.renderer.dispose();
  }

  // ───────────────────────── 빛 ─────────────────────────

  /** 밤: 해와 하늘빛이 줄고 창·가로등에 불이 켜진다. 가까운 가로등 6개에 실제 PointLight를 배치 */
  private light(f: Frame3D): void {
    const dim = this.cfg3.night.dim * f.night * (f.indoor ? 0.35 : 1);
    const L = this.cfg3.light;
    // 실내에 들어서면 빛이 부드러워진다 (문을 지날 때 툭 바뀌지 않게)
    this.inside += ((f.indoor || !this.outdoorSky ? 1 : 0) - this.inside) * Math.min(1, f.dt * 3);
    this.hemi.intensity = (L.sky + (L.indoorSky - L.sky) * this.inside) * (1 - dim);
    this.hemi.color.set(L.skyColor).lerp(WARM_WHITE, this.inside * 0.7).lerp(NIGHT_SKY, f.night * 0.7);
    const dayWarm = Math.abs(Math.max(0, Math.min(1, (f.minutes - 360) / 780)) - 0.5) * 2;
    this.sun.color.set(L.sunColor).lerp(this.lowSun, Math.min(1, dayWarm * dayWarm * 0.8));
    this.sun.intensity = (L.sun + (L.indoorSun - L.sun) * this.inside) * Math.max(0, 1 - dim * 1.3) * (f.raining && !f.indoor ? 0.45 : 1);
    this.glow.intensity = this.cfg3.night.playerLight * f.night * (f.indoor ? 0.3 : 1) * 4;
    if (f.focus) this.glow.position.set(f.focus.x, 1.3, f.focus.y);
    const win = this.mats.get('window');
    if (win) win.mat.emissive.set('#ffd99a').multiplyScalar(f.night * 0.55);
    if (this.lampPools) {
      this.lampPools.visible = f.night > 0.04;
      (this.lampPools.material as THREE.MeshBasicMaterial).opacity = f.night * 0.36;
    }
    if (this.lampLights.length) {
      if (f.night > 0.05 && this.lampCoords.length) {
        const nearest = this.lampCoords
          .map((p) => ({ p, d: (p.x - f.target.x) ** 2 + (p.y - f.target.y) ** 2 }))
          .filter((x) => x.d < 36 * 36)
          .sort((a, b) => a.d - b.d)
          .slice(0, this.lampLights.length);
        for (let i = 0; i < this.lampLights.length; i++) {
          const pl = this.lampLights[i]!;
          const item = nearest[i];
          if (item) {
            pl.position.set(item.p.x, 3.0, item.p.y - 0.6);
            pl.intensity = f.night * 6.5;
          } else {
            pl.intensity = 0;
          }
        }
      } else {
        for (const pl of this.lampLights) pl.intensity = 0;
      }
    }
  }

  private buildLamps(): void {
    const lamps = this.extras.lamps.filter((p) => inRect(this.layer.rect, p.x, p.y));
    this.lampCoords = lamps;
    if (!lamps.length) return;
    const poolGeo = new THREE.PlaneGeometry(6.4, 6.4).rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolGlowTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.lampPools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
    this.lampPools.renderOrder = 1;
    this.lampPools.visible = false;
    lamps.forEach((p, i) => {
      this.tmp.makeTranslation(p.x, 0.03, p.y - 0.6);
      this.lampPools!.setMatrixAt(i, this.tmp);
    });
    this.scene.add(this.lampPools);
  }

  private buildCrowdInstanced(): CrowdInstanced3D {
    const std = () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 });
    const make = (geo: THREE.BufferGeometry, m: THREE.Material) => {
      const im = new THREE.InstancedMesh(geo, m, CROWD_CAP);
      im.count = 0;
      im.frustumCulled = false;
      this.scene.add(im);
      return im;
    };
    const blob = make(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), blobMaterial());
    blob.renderOrder = 1;
    return {
      blob,
      torso: make(new THREE.CapsuleGeometry(0.16, 0.25, 4, 8), std()),
      head: make(new THREE.SphereGeometry(0.17, 10, 8), std()),
      hair: make(new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), std()),
      legL: make(new THREE.CapsuleGeometry(0.06, 0.42, 3, 6).translate(0, -0.21, 0), std()),
      legR: make(new THREE.CapsuleGeometry(0.06, 0.42, 3, 6).translate(0, -0.21, 0), std()),
      umbrella: make(new THREE.SphereGeometry(0.64, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.34), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide })),
    };
  }

  // ───────────────────────── 청크 (가까운 곳만 만든다) ─────────────────────────

  /** 카메라 둘레 청크를 만들고 먼 청크를 버린다. 새로 만든 게 있으면 true */
  private stream(t: Vec2): boolean {
    const S = this.chunkSize;
    const R = this.cfg3.streamRadius;
    const [lx, ly, lw, lh] = this.layer.rect;
    const cx0 = Math.max(Math.floor(lx / S), Math.floor((t.x - R) / S));
    const cx1 = Math.min(Math.floor((lx + lw - 1) / S), Math.floor((t.x + R) / S));
    const cy0 = Math.max(Math.floor(ly / S), Math.floor((t.y - R) / S));
    const cy1 = Math.min(Math.floor((ly + lh - 1) / S), Math.floor((t.y + R) / S));
    const distTo = (cx: number, cy: number) => {
      const dx = Math.max(cx * S - t.x, 0, t.x - (cx + 1) * S);
      const dy = Math.max(cy * S - t.y, 0, t.y - (cy + 1) * S);
      return Math.hypot(dx, dy);
    };
    const missing: { cx: number; cy: number; d: number }[] = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const d = distTo(cx, cy);
        if (d <= R && !this.chunks.has(`${cx},${cy}`)) missing.push({ cx, cy, d });
      }
    }
    // 처음에는 보이는 곳을 한꺼번에, 이후에는 프레임마다 조금씩 (가까운 것부터)
    missing.sort((a, b) => a.d - b.d);
    const first = this.chunks.size === 0;
    let budget = this.cfg3.buildPerFrame;
    for (const m of missing) {
      if (!(first && m.d < R * 0.6) && budget-- <= 0) break;
      this.load(m.cx, m.cy);
    }
    for (const [k, ch] of this.chunks) if (distTo(ch.cx, ch.cy) > R + S) this.unload(k);
    return missing.length > 0;
  }

  private load(cx: number, cy: number): void {
    const S = this.chunkSize;
    const ch: Chunk3D = { cx, cy, floor: null, blocks: [], pieces: [], trees: null, props: null, water: null };
    const img = this.floorChunk(cx, cy);
    if (img) {
      // 청크 캔버스는 LRU로 버려질 수 있어 (줄여서) 복사해 둔다
      const px = Math.min(img.width, S * this.cfg3.floorPx);
      const copy = document.createElement('canvas');
      copy.width = copy.height = px;
      copy.getContext('2d')!.drawImage(img, 0, 0, px, px);
      const tex = new THREE.CanvasTexture(copy);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const plane = new THREE.Mesh(
        this.floorGeo,
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: this.lastRaining ? 0.36 : 0.95,
          metalness: this.lastRaining ? 0.14 : 0.0,
          color: this.colorOf('floorTint', '#ffffff'),
        }),
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(cx * S + S / 2, 0, cy * S + S / 2);
      plane.receiveShadow = true;
      this.scene.add(plane);
      ch.floor = plane;
    }

    const heights = this.cfg.presentation.view25d?.heights ?? {};
    const byTile = new Map<string, Tile3D[]>();
    const water: Vec2[] = [];
    for (let y = cy * S; y < (cy + 1) * S; y++) {
      for (let x = cx * S; x < (cx + 1) * S; x++) {
        if (!inRect(this.layer.rect, x, y) || !this.map.inBounds(x, y)) continue;
        const d = this.map.def(x, y);
        if (d.id === 'water') water.push({ x, y });
        if (d.id === 'tree') continue;
        let h = heights[d.id] ?? 0;
        if (h <= 0) continue;
        if (STRUCTURE.has(d.id)) h *= this.wallScale;
        const list = byTile.get(d.id) ?? [];
        list.push({ x, y, h, tall: !!d.tall });
        byTile.set(d.id, list);
      }
    }
    const batch = new Batch();
    for (const [id, tiles] of byTile) {
      if (STRUCTURE.has(id)) ch.blocks.push(this.walls(id, tiles));
      else this.furnish(id, tiles, batch, ch.pieces);
    }
    this.worldProps(batch, cx, cy);
    const dress = this.dresser.chunk(cx, cy, S);
    for (const it of dress.items) {
      if (this.detail === 'low' && FINE_DETAIL.has(it.model)) continue;
      batch.add(streetModel(it.model), { x: it.x, y: it.h ?? 0, z: it.y, ...(it.rot ? { rot: it.rot } : {}), ...(it.scale ? { scale: it.scale } : {}), ...(it.tint ? { tint: it.tint } : {}) });
    }
    if (!batch.empty) {
      ch.props = new THREE.Mesh(batch.finish(), this.propMat);
      ch.props.castShadow = ch.props.receiveShadow = true;
      this.scene.add(ch.props);
    }
    if (water.length) ch.water = this.waterFor(water);
    if (dress.trees.length) ch.trees = this.treesFor(dress.trees);
    this.chunks.set(`${cx},${cy}`, ch);
  }

  /** 벽·창·닫힌 문: 칸마다 상자 하나. 건물마다 바깥 색과 무늬가 다르다 */
  private walls(id: string, tiles: Tile3D[]): WallGroup {
    const m = this.matFor(id);
    const n = tiles.length;
    const ext = new Float32Array(n * 8);
    tiles.forEach((t, i) => {
      const b = this.extras.roofs.find((r) => r.outer.some((o) => inRect(o, t.x, t.y)));
      const style = b ? this.styleOf(b) : null;
      const c = linear(style?.color ?? this.colorOf('stone', '#d8cfc2'));
      ext.set([c.r, c.g, c.b, WALL_PATTERNS[style?.pattern ?? 'panel']], i * 8);
      if (id !== 'window') ext.set([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => (this.outdoorSky && this.dresser.outdoor(t.x + dx!, t.y + dy!) ? 1 : 0)), i * 8 + 4);
    });
    const make = (mat: THREE.Material) => {
      const geo = this.box.clone();
      const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 8), 8);
      geo.setAttribute('aExt', new THREE.InterleavedBufferAttribute(buf, 3, 0));
      geo.setAttribute('aPat', new THREE.InterleavedBufferAttribute(buf, 1, 3));
      geo.setAttribute('aSides', new THREE.InterleavedBufferAttribute(buf, 4, 4));
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.userData['ext'] = buf;
      im.frustumCulled = false;
      this.scene.add(im);
      return im;
    };
    const mesh = make(m.mat);
    (mesh.userData['ext'] as THREE.InstancedInterleavedBuffer).array.set(ext);
    mesh.castShadow = !m.glass;
    mesh.receiveShadow = true;
    const ghost = make(m.ghost);
    ghost.count = 0;
    // 비쳐 보여도 그림자는 그대로 (빛이 갑자기 바뀌지 않게)
    ghost.castShadow = !m.glass;
    ghost.renderOrder = 2;
    return { mesh, ghost, tiles, ext };
  }

  /** 건물의 벽 색·무늬·지붕 색 (자리로 정해져 언제나 같다) */
  private styleOf(b: RoofBuilding): { color: string; pattern: WallPattern; roof: string } {
    let st = this.styles.get(b);
    if (!st) {
      const o = b.outer[0]!;
      const d = this.cfg.dressing;
      const w = d.walls[Math.floor(cellHash(o[0], o[1], d.seed + 5) * d.walls.length)]!;
      st = { color: w.color, pattern: w.pattern, roof: d.roofs[Math.floor(cellHash(o[0], o[1], d.seed + 6) * d.roofs.length)]! };
      this.styles.set(b, st);
    }
    return st;
  }

  /** 물: 칸을 한 장으로 잇고, 뭍에 닿은 꼭짓점은 밝게 (얕은 물) */
  private waterFor(tiles: Vec2[]): THREE.Mesh {
    const n = tiles.length;
    const pos = new Float32Array(n * 12);
    const col = new Float32Array(n * 12);
    const nrm = new Float32Array(n * 12);
    const idx = new Uint32Array(n * 6);
    const wet = (x: number, y: number) => this.map.inBounds(x, y) && this.map.def(x, y).id === 'water';
    tiles.forEach((t, i) => {
      [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([dx, dy], k) => {
        const x = t.x + dx!;
        const y = t.y + dy!;
        const j = (i * 4 + k) * 3;
        pos.set([x, 0.012, y], j);
        nrm[j + 1] = 1;
        const land = 4 - [wet(x - 1, y - 1), wet(x, y - 1), wet(x - 1, y), wet(x, y)].filter(Boolean).length;
        col.fill(Math.min(1, land / 2), j, j + 3);
      });
      idx.set([0, 2, 1, 1, 2, 3].map((v) => v + i * 4), i * 6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, this.waterMat);
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  /** 월드 데이터의 소품(city.json props): 가로등·정류장·자전거·화분·휴지통 */
  private worldProps(batch: Batch, cx: number, cy: number): void {
    const S = this.chunkSize;
    for (const p of this.cfg.world.props ?? []) {
      const [x, y] = p.at;
      if (Math.floor(x / S) !== cx || Math.floor(y / S) !== cy || !inRect(this.layer.rect, x, y)) continue;
      const def = PROP_MODELS[p.kind];
      if (!def) continue;
      const model = p.kind === 'bike' ? BIKES[Math.floor(x * 7 + y) % BIKES.length]! : def.model;
      // 2D의 회전은 화면 시계 방향, 3D는 반대
      const rot = p.kind === 'lamp' ? Math.PI : p.kind === 'busStop' ? (p.rot ? 0 : Math.PI) : -(p.rot ?? 0);
      batch.add(streetModel(model), { x, y: 0, z: y, rot, ...(def.tint ? { tint: def.tint } : {}) });
    }
  }

  /** 그날만 서는 노점 */
  private updateStalls(list: readonly { rect: Rect; color: string }[]): void {
    const key = list.map((s) => `${s.rect.join(',')}${s.color}`).join('|');
    if (key === this.stallKey) return;
    this.stallKey = key;
    for (const m of this.stalls.values()) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.stalls.clear();
    for (const s of list) {
      const [x, y, w, d] = s.rect;
      if (!inRect(this.layer.rect, x, y)) continue;
      const b = new Batch();
      b.add(stallModel(w, d, s.color), { x: x + w / 2, y: 0, z: y + d / 2 });
      const mesh = new THREE.Mesh(b.finish(), this.propMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.stalls.set(`${x},${y}`, mesh);
    }
  }

  /** 가구: 낮은 것은 소품 덩어리에, 키 큰 것은 따로 (솟고 비쳐 보여야 해서) */
  private furnish(id: string, tiles: Tile3D[], batch: Batch, pieces: Piece[]): void {
    const solid = FURNITURE.has(id);
    for (const r of this.rects(tiles)) {
      const cx = r.x + r.w / 2;
      const cz = r.y + r.d / 2;
      if (id === 'bench') {
        const long = r.w >= r.d;
        const n = Math.max(1, Math.round(Math.max(r.w, r.d) / 2));
        const len = Math.max(r.w, r.d) / n;
        for (let i = 0; i < n; i++) {
          const o = (i + 0.5) * len - Math.max(r.w, r.d) / 2;
          batch.add(streetModel('bench'), { x: long ? cx + o : cx, y: 0, z: long ? cz : cz + o, rot: long ? 0 : Math.PI / 2, scale: [Math.min(1.1, len / 1.75), 1, 1] });
        }
        continue;
      }
      if (!solid) continue;
      const open = [this.edgeOpen(r, 0, 1), this.edgeOpen(r, 1, 0), this.edgeOpen(r, 0, -1), this.edgeOpen(r, -1, 0)] as const;
      const face = this.faceOf(id, r, open);
      const { model, rot } = furnitureModel({ id: this.roleOf(id, r), w: r.w, d: r.d, h: r.h, seed: Math.imul(r.x, 7919) + Math.imul(r.y, 104729), face, open: open.map((o) => o >= 0.5) as [boolean, boolean, boolean, boolean], chairs: true });
      if (!r.tall) {
        batch.add(model, { x: cx, y: 0, z: cz, rot });
        continue;
      }
      const one = new Batch();
      one.add(model, { x: 0, y: 0, z: 0, rot });
      const mesh = new THREE.Mesh(one.finish(), this.tallMat);
      mesh.position.set(cx, 0, cz);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      pieces.push({ mesh, x: r.x, y: r.y, w: r.w, d: r.d, h: r.h, tall: r.tall });
    }
  }

  /** 쓰임이 정해진 가구: 건반이 놓인 책상, 세면대, 주방 (가까운 상호작용으로 안다) */
  private roleOf(id: string, r: { x: number; y: number; w: number; d: number }): string {
    const roles = FURNITURE_ROLES[id];
    if (!roles) return id;
    for (const it of this.cfg.world.interactables) {
      const role = roles[it.kind];
      if (role && it.at[0] > r.x - 0.6 && it.at[0] < r.x + r.w + 0.6 && it.at[1] > r.y - 1.2 && it.at[1] < r.y + r.d + 1.2) return role;
    }
    return id;
  }

  /** 가장자리 가운데 걸을 수 있는 칸의 비율 */
  private edgeOpen(r: { x: number; y: number; w: number; d: number }, dx: number, dy: number): number {
    let n = 0;
    let ok = 0;
    const along = dy !== 0 ? r.w : r.d;
    for (let i = 0; i < along; i++) {
      const x = dy !== 0 ? r.x + i : dx > 0 ? r.x + r.w : r.x - 1;
      const y = dy !== 0 ? (dy > 0 ? r.y + r.d : r.y - 1) : r.y + i;
      n++;
      if (this.map.walkable(x, y)) ok++;
    }
    return n ? ok / n : 0;
  }

  /** 사람이 쓰는 쪽: 긴 변 가운데 트인 쪽 (남쪽 먼저: 카메라가 앞면을 본다) */
  private faceOf(id: string, r: { w: number; d: number }, open: readonly number[]): Face {
    const long: Face[] = r.w >= r.d ? [0, 2] : [1, 3];
    const short: Face[] = r.w >= r.d ? [1, 3] : [0, 2];
    const square = r.w === r.d;
    const order: Face[] = square ? [0, 1, 3, 2] : id === 'bookshelf' || id === 'vending' || id === 'washer' || id === 'appliance' || id === 'sofa' ? [...long, ...short] : long;
    let best = order[0]!;
    for (const f of order) if (open[f]! > open[best]! + 0.05) best = f;
    return best;
  }

  /** 붙어 있는 같은 높이의 칸을 직사각형으로 묶는다 (가로로 늘린 뒤 아래로) */
  private rects(tiles: Tile3D[]): { x: number; y: number; w: number; d: number; h: number; tall: boolean }[] {
    const at = new Map<string, Tile3D>();
    for (const t of tiles) at.set(`${t.x},${t.y}`, t);
    const used = new Set<string>();
    const out: { x: number; y: number; w: number; d: number; h: number; tall: boolean }[] = [];
    const sorted = [...tiles].sort((a, b) => a.y - b.y || a.x - b.x);
    const same = (x: number, y: number, h: number) => {
      const k = `${x},${y}`;
      const t = at.get(k);
      return !!t && t.h === h && !used.has(k);
    };
    for (const t of sorted) {
      if (used.has(`${t.x},${t.y}`)) continue;
      let w = 1;
      while (same(t.x + w, t.y, t.h)) w++;
      let d = 1;
      while ([...Array(w).keys()].every((i) => same(t.x + i, t.y + d, t.h))) d++;
      for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) used.add(`${t.x + i},${t.y + j}`);
      out.push({ x: t.x, y: t.y, w, d, h: t.h, tall: t.tall });
    }
    return out;
  }

  private unload(key: string): void {
    const ch = this.chunks.get(key);
    if (!ch) return;
    for (const m of [...ch.pieces.map((p) => p.mesh), ch.props, ch.water]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
    }
    if (ch.floor) {
      const m = ch.floor.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
      this.scene.remove(ch.floor);
    }
    // 공유 도형·재질은 남기고 인스턴스 버퍼만 버린다 (벽 상자는 청크마다 따로다)
    for (const b of ch.blocks) {
      for (const m of [b.mesh, b.ghost]) {
        this.dropInstanced(m);
        m.geometry.dispose();
      }
    }
    if (ch.trees) {
      this.dropInstanced(ch.trees.trunk);
      this.dropInstanced(ch.trees.canopy);
      this.dropInstanced(ch.trees.ghost);
    }
    this.chunks.delete(key);
  }

  private dropInstanced(m: THREE.InstancedMesh): void {
    this.scene.remove(m);
    m.dispose();
  }

  private matFor(id: string): TileMat {
    let m = this.mats.get(id);
    if (m) return m;
    const def = this.cfg.tiles.find((t) => t.id === id)!;
    const glass = id === 'window';
    const mat = new THREE.MeshStandardMaterial({
      color: this.colorOf(id, glass ? '#a9cbd8' : def.color),
      roughness: glass ? 0.2 : 0.9,
      transparent: glass,
      opacity: glass ? 0.5 : 1,
      vertexColors: true,
    });
    const ghost = this.ghostOf(mat);
    if (STRUCTURE.has(id)) for (const x of [mat, ghost]) patchWall(x);
    m = { mat, ghost, base: mat.color.clone(), tall: !!def.tall && !glass, glass };
    this.mats.set(id, m);
    return m;
  }

  /**
   * 바람에 일렁이는 재질: 정점을 높이에 비례해 좌우로 흔든다. 인스턴스마다 자리(위치)로 박자를 달리해 함께 흔들리지 않는다.
   * amp는 칸 단위 최대 흔들림 (그림자는 흔들리지 않는다: 가볍게)
   */
  private windy(m: THREE.MeshStandardMaterial, amp: number): void {
    const u = this.kit.uWind;
    m.onBeforeCompile = (sh) => {
      sh.uniforms['uWind'] = u;
      sh.vertexShader =
        'uniform float uWind;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 wp = vec3(0.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix[3].xyz;
          #endif
          float hk = max(0.0, position.y + 0.6);
          transformed.x += (sin(uWind * 1.25 + wp.x * 0.6 + wp.z * 0.35) * 0.65 + sin(uWind * 2.9 + wp.x * 1.7 + wp.z) * 0.25) * ${amp.toFixed(3)} * hk;
          transformed.z += cos(uWind * 1.05 + wp.z * 0.7 + wp.x * 0.2) * ${(amp * 0.6).toFixed(3)} * hk;`,
        );
    };
    m.customProgramCacheKey = () => `wind${amp}`;
  }

  /** 3D 전용 부드러운 색 (presentation.json view3d.palette), 없으면 기본색 */
  private colorOf(key: string, fallback: string): string {
    return this.palette[key] ?? fallback;
  }

  /** 가리는 것을 비쳐 보이게 그릴 재질: 같은 색, 반투명, 뒤를 가리지 않음 */
  private ghostOf(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const g = mat.clone();
    g.transparent = true;
    g.opacity = Math.min(mat.opacity, this.cfg3.occluderAlpha);
    g.depthWrite = false;
    return g;
  }

  /** 나무: 줄기 + 둥근 수관. 칸마다 조금씩 크기·색이 다르다 */
  private treesFor(tiles: DressTree[]): TreeGroup {
    const trunk = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, tiles.length);
    const canopy = new THREE.InstancedMesh(this.canopyGeo, this.canopyMat, tiles.length);
    tiles.forEach((t, i) => canopy.setColorAt(i, linear(t.tint)));
    trunk.castShadow = canopy.castShadow = true;
    canopy.receiveShadow = true;
    const ghost = new THREE.InstancedMesh(this.canopyGeo, this.canopyGhost, tiles.length);
    tiles.forEach((t, i) => ghost.setColorAt(i, linear(t.tint)));
    ghost.count = 0;
    ghost.castShadow = true;
    ghost.renderOrder = 2;
    this.scene.add(trunk, canopy, ghost);
    return { trunk, canopy, ghost, tiles };
  }

  /** 벽 높이: Danger 이하에서 솟는다. 플레이어 앞(카메라 쪽)을 가리는 벽·가구·수관은 높이 그대로 반투명하게 */
  private updateBlocks(f: Frame3D, built: boolean): void {
    const grow = 1 + (this.cfg3.dangerGrow ?? 0) * f.closeIn * (1 + 0.05 * Math.sin(f.time * 2));
    const p = f.focus;
    const key = `${grow.toFixed(3)}|${p ? `${Math.round(p.x * 4)},${Math.round(p.y * 4)}` : '-'}|${this.chunks.size}`;
    // 솟은 벽은 어두워진다 (짓눌리는 느낌). 비쳐 보이는 짝도 같은 색
    for (const m of this.mats.values()) {
      if (m.tall) m.mat.color.copy(m.base).multiplyScalar(1 - 0.4 * f.closeIn);
      m.ghost.color.copy(m.mat.color);
    }
    this.tallMat.color.setScalar(1 - 0.4 * f.closeIn);
    this.tallGhost.color.copy(this.tallMat.color);
    if (key === this.blockKey && !built) return;
    this.blockKey = key;
    const c = this.cfg3;
    const inFront = (x: number, y: number, depth: number) => !!p && y + 1 > p.y && y < p.y + depth && Math.abs(x + 0.5 - p.x) < c.cutawayWidth;
    const tr = c.tree;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const ch of this.chunks.values()) {
      for (const b of ch.blocks) {
        let n = 0;
        b.tiles.forEach((t, i) => {
          const h = t.tall ? t.h * grow : t.h;
          this.tmp.makeScale(1, h, 1).setPosition(t.x + 0.5, 0, t.y + 0.5);
          // 사람 키를 넘는 것만 가린다고 본다 (낮은 책상·침대는 그대로)
          if (h > 0.8 && inFront(t.x, t.y, c.cutawayDepth + Math.max(0, h - 1.35) * 0.7)) {
            (b.ghost.userData['ext'] as THREE.InstancedInterleavedBuffer).array.set(b.ext.subarray(i * 8, i * 8 + 8), n * 8);
            b.ghost.setMatrixAt(n++, this.tmp);
            b.mesh.setMatrixAt(i, hidden);
          } else b.mesh.setMatrixAt(i, this.tmp);
        });
        b.ghost.count = n;
        if (n) (b.ghost.userData['ext'] as THREE.InstancedInterleavedBuffer).needsUpdate = true;
        b.mesh.instanceMatrix.needsUpdate = true;
        b.ghost.instanceMatrix.needsUpdate = true;
      }
      for (const pc of ch.pieces) {
        const h = pc.tall ? pc.h * grow : pc.h;
        pc.mesh.scale.y = pc.tall ? grow : 1;
        const hidesMe = !!p && h > 0.8 && pc.y + pc.d > p.y && pc.y < p.y + c.cutawayDepth + Math.max(0, h - 1.35) * 0.7 && pc.x + pc.w > p.x - c.cutawayWidth && pc.x < p.x + c.cutawayWidth;
        pc.mesh.material = hidesMe ? this.tallGhost : this.tallMat;
        pc.mesh.renderOrder = hidesMe ? 2 : 0;
      }
      if (ch.trees) {
        const { trunk, canopy, ghost, tiles } = ch.trees;
        let n = 0;
        tiles.forEach((t, i) => {
          const s = t.scale;
          this.q.setFromAxisAngle(UP, (t.x * 1.7 + t.y * 2.3) % 6.28);
          this.tmp.makeScale(1, s, 1).setPosition(t.x, 0, t.y);
          trunk.setMatrixAt(i, this.tmp);
          this.tmp.compose(this.pos3.set(t.x, tr.trunk * s + tr.canopy * 0.55 * s, t.y), this.q, this.scl3.set(s, s * 0.88, s));
          // 플레이어를 가리는 수관은 비쳐 보이게 (밑을 지나도 내가 보인다)
          if (inFront(t.x - 0.5, t.y - 0.5, (tr.trunk + tr.canopy * 2) * 0.75)) {
            ghost.setColorAt(n, linear(t.tint));
            ghost.setMatrixAt(n++, this.tmp);
            canopy.setMatrixAt(i, hidden);
          } else canopy.setMatrixAt(i, this.tmp);
        });
        ghost.count = n;
        if (ghost.instanceColor) ghost.instanceColor.needsUpdate = true;
        trunk.instanceMatrix.needsUpdate = true;
        canopy.instanceMatrix.needsUpdate = true;
        ghost.instanceMatrix.needsUpdate = true;
      }
    }
  }

  // ───────────────────────── 지붕 ─────────────────────────

  /** 바깥에선 건물 안이 보이지 않게 지붕을 덮는다. 들어서면 걷히고, 플레이어를 가리면 비친다 */
  private updateRoofs(f: Frame3D): void {
    if (!this.extras.roofs.length) return;
    const t = f.target;
    const R = this.cfg3.streamRadius;
    const grow = 1 + (this.cfg3.dangerGrow ?? 0) * f.closeIn;
    const H = this.roofHeight;
    const p = f.focus;
    const reach = H * 0.8 + 1.5;
    const k = Math.min(1, f.dt * 5);
    for (const b of this.extras.roofs) {
      const near = b.outer.some((r) => r[0] - R < t.x && r[0] + r[2] + R > t.x && r[1] - R < t.y && r[1] + r[3] + R > t.y);
      let roof = this.roofs.get(b);
      if (!near) {
        if (roof) {
          this.disposeObject(roof.group);
          this.roofs.delete(b);
        }
        continue;
      }
      if (!roof) roof = this.makeRoof(b);
      const occludes = !!p && b.outer.some((r) => p.x > r[0] - 0.5 && p.x < r[0] + r[2] + 0.5 && r[1] > p.y - 1 && r[1] < p.y + reach);
      roof.occl += ((occludes ? 1 : 0) - roof.occl) * k;
      const a = b.alpha * (1 - roof.occl * (1 - this.cfg3.roof.occludedAlpha));
      roof.group.visible = a > 0.02;
      roof.mat.opacity = a;
      roof.mat.transparent = a < 0.98;
      roof.mat.depthWrite = a >= 0.98;
      roof.group.traverse((ch) => {
        if ((ch as THREE.Mesh).isMesh) ch.castShadow = a > 0.9;
      });
      roof.group.position.y = H * (grow - 1);
    }
  }

  private makeRoof(b: RoofBuilding): Roof3D {
    const st = this.styleOf(b);
    const group = new THREE.Group();
    // 옥탑·물탱크가 간판 뒤로 가지 않게, 간판 둘레는 비워 둔다
    const signs = this.extras.labels.filter((l) => b.outer.some((r) => inRect(r, l.x, l.y)));
    const free = (x: number, y: number) => signs.every((l) => Math.abs(l.x - x) > 3 || Math.abs(l.y - y) > 2);
    const mat = propMaterial(this.kit, { cut: false });
    const mesh = new THREE.Mesh(roofGeometry(b.outer, st.roof, this.cfg.dressing, this.cfg3.roof.thickness, free), mat);
    mesh.position.y = this.roofHeight;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    this.scene.add(group);
    const roof: Roof3D = { group, mat, occl: 0 };
    this.roofs.set(b, roof);
    return roof;
  }

  /** 간판: 지붕 위(건물 안이면) 또는 눈높이에 세운 판. 늘 카메라를 본다 */
  private updateLabels(t: Vec2): void {
    const R = this.cfg3.streamRadius;
    for (const l of this.extras.labels) {
      const near = Math.abs(l.x - t.x) < R && Math.abs(l.y - t.y) < R;
      let s = this.labels.get(l);
      if (!near) {
        if (s) {
          this.disposeObject(s);
          this.labels.delete(l);
        }
        continue;
      }
      if (s) continue;
      s = makeLabel(l);
      const onRoof = this.extras.roofs.some((b) => b.outer.some((r) => inRect(r, l.x, l.y)));
      s.position.set(l.x, onRoof ? this.roofHeight + 0.7 : 2.3, l.y);
      this.scene.add(s);
      this.labels.set(l, s);
    }
  }

  // ───────────────────────── 버스·목표 표식 ─────────────────────────

  private updateBuses(f: Frame3D): void {
    const seen = new Set<string>();
    for (const b of f.buses) {
      seen.add(b.key);
      let g = this.buses.get(b.key);
      if (!g) {
        g = makeBus(this.colorOf('bus', BUS_BODY));
        this.buses.set(b.key, g);
        this.scene.add(g);
      }
      // 바퀴는 달린 만큼 굴러가고, 차체는 달릴 때 살짝 흔들리며 설 때 앞으로 꾸벅
      const st = g.userData as { lastX?: number; spin?: number; dip?: number };
      const moved = st.lastX === undefined ? 0 : Math.abs(b.x - st.lastX);
      st.lastX = b.x;
      st.spin = (st.spin ?? 0) - moved / 0.45;
      st.dip = (st.dip ?? 0) + ((b.stopped ? 1 : 0) - (st.dip ?? 0)) * Math.min(1, f.dt * 3);
      for (const w of g.children) if (w.name === 'wheel') w.rotation.z = st.spin;
      const chassis = g.getObjectByName('chassis');
      if (chassis) {
        chassis.position.y = moved > 0.001 ? Math.sin(f.time * 7 + b.x * 0.3) * 0.02 : 0;
        chassis.rotation.z = -0.02 * Math.sin(Math.min(1, st.dip) * Math.PI);
      }
      g.position.set(b.x, 0, b.y);
      g.rotation.y = b.dir === -1 ? Math.PI : 0;
      const brake = g.getObjectByName('brake');
      if (brake) brake.visible = b.stopped;
      const glass = g.getObjectByName('glass') as THREE.Mesh | undefined;
      if (glass) (glass.material as THREE.MeshStandardMaterial).emissive.set('#ffe7a8').multiplyScalar(f.night * 0.6);
    }
    for (const [k, g] of this.buses) {
      if (seen.has(k)) continue;
      this.disposeObject(g);
      this.buses.delete(k);
    }
  }

  private updateBeacons(f: Frame3D): void {
    while (this.beacons.length < f.beacons.length) {
      const g = makeBeacon();
      this.beacons.push(g);
      this.scene.add(g);
    }
    const grow = 1 + (this.cfg3.dangerGrow ?? 0) * f.closeIn;
    this.beacons.forEach((g, i) => {
      const b = f.beacons[i];
      g.visible = !!b;
      if (!b) return;
      const covered = this.extras.roofs.some((r) => r.alpha > 0.5 && r.outer.some((o) => inRect(o, b.x, b.y)));
      const base = covered ? this.roofHeight * grow + 0.9 : 2.4;
      g.position.set(b.x, base + Math.abs(Math.sin(f.time * 3)) * 0.3, b.y);
      g.rotation.y = f.time * 1.2;
      g.scale.setScalar(1 + Math.sin(f.time * 4) * 0.07);
    });
  }

  // ───────────────────────── 사람 ─────────────────────────

  private updatePeople(f: Frame3D): void {
    const cr = this.crowd;
    let cCount = 0;
    let uCount = 0;
    for (const p of f.people) {
      if (p.crowd && p.kind === 'person') {
        if (cCount >= CROWD_CAP) continue;
        const i = cCount++;
        const H = p.height;
        const bob = Math.abs(Math.sin(p.walkPhase)) * 0.03;
        const swing = Math.sin(p.walkPhase) * 0.36;
        const yaw = -p.facing;
        const cs = Math.cos(p.facing);
        const sn = Math.sin(p.facing);

        // 발밑 그림자
        this.q.setFromEuler(this.eul.set(0, yaw, 0));
        this.tmp.compose(this.pos3.set(p.x, 0.015, p.y), this.q, this.scl3.set(1, 1, 1));
        cr.blob.setMatrixAt(i, this.tmp);

        // 몸통
        const W = 0.32 * p.look.build;
        this.tmp.compose(this.pos3.set(p.x, H * 0.64 + bob, p.y), this.q, this.scl3.set(0.78, H / 1.55, W / 0.32));
        cr.torso.setMatrixAt(i, this.tmp);
        cr.torso.setColorAt(i, this.colTmp.set(p.look.top));

        // 머리
        this.tmp.compose(this.pos3.set(p.x, H * 0.91 + bob, p.y), this.q, this.scl3.set(1, 1, 1));
        cr.head.setMatrixAt(i, this.tmp);
        cr.head.setColorAt(i, this.colTmp.set(p.look.skin));

        // 머리카락
        this.q.setFromEuler(this.eul.set(0, yaw, 0.38));
        this.tmp.compose(this.pos3.set(p.x - cs * 0.025, H * 0.92 + bob, p.y - sn * 0.025), this.q, this.scl3.set(1, 1, 1));
        cr.hair.setMatrixAt(i, this.tmp);
        cr.hair.setColorAt(i, this.colTmp.set(p.look.hairStyle === 'cap' ? p.look.accent : p.look.hair));

        // 양다리
        const sideX = -sn * 0.085;
        const sideZ = cs * 0.085;
        this.q.setFromEuler(this.eul.set(0, yaw, swing));
        this.tmp.compose(this.pos3.set(p.x + sideX, H * 0.43 + bob, p.y + sideZ), this.q, this.scl3.set(1, H / 1.55, 1));
        cr.legL.setMatrixAt(i, this.tmp);
        cr.legL.setColorAt(i, this.colTmp.set(p.look.bottom));
        this.q.setFromEuler(this.eul.set(0, yaw, -swing));
        this.tmp.compose(this.pos3.set(p.x - sideX, H * 0.43 + bob, p.y - sideZ), this.q, this.scl3.set(1, H / 1.55, 1));
        cr.legR.setMatrixAt(i, this.tmp);
        cr.legR.setColorAt(i, this.colTmp.set(p.look.bottom));

        // 우산
        if (p.look.accessory === 'umbrella') {
          const ui = uCount++;
          this.q.setFromEuler(this.eul.set(0, yaw, 0));
          this.tmp.compose(this.pos3.set(p.x + cs * 0.04, H * 1.0 + bob, p.y + sn * 0.04), this.q, this.scl3.set(1, 1, 1));
          cr.umbrella.setMatrixAt(ui, this.tmp);
          cr.umbrella.setColorAt(ui, this.colTmp.set(p.look.accent));
        }
        continue;
      }

      let e = this.people.get(p.id);
      if (!e) {
        e = { g: p.kind === 'cat' ? makeCat(p.look.top) : makePerson(p.look, p.height, true), seen: f.time };
        this.people.set(p.id, e);
        this.scene.add(e.g);
      }
      e.seen = f.time;
      const g = e.g;
      g.visible = true;
      g.position.set(p.x, 0, p.y);
      // 모형의 정면은 +x. 월드 방향 (cos f, sin f) → Three (x, z)
      g.rotation.y = -p.facing;
      const sink = p.sink ?? 0;
      const loom = 1 + 0.07 * (p.looming ?? 0);
      g.scale.set((1 + sink * 0.3) * loom, (1 - sink * 0.45) * loom, (1 + sink * 0.3) * loom);
      if (p.kind === 'person') posePerson(g, p, f.time);
      else poseCat(g, p, f.time);
    }
    cr.blob.count = cCount;
    cr.torso.count = cCount;
    cr.head.count = cCount;
    cr.hair.count = cCount;
    cr.legL.count = cCount;
    cr.legR.count = cCount;
    cr.umbrella.count = uCount;
    for (const im of [cr.blob, cr.torso, cr.head, cr.hair, cr.legL, cr.legR, cr.umbrella]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    // 안 보이는 사람은 숨기고, 한동안 안 보이면 버린다
    for (const [id, e] of this.people) {
      if (e.seen === f.time) continue;
      e.g.visible = false;
      if (f.time - e.seen > PERSON_TTL) {
        this.disposeObject(e.g);
        this.people.delete(id);
      }
    }
  }

  private disposeObject(o: THREE.Object3D): void {
    this.scene.remove(o);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of mats) {
        (x as THREE.MeshBasicMaterial).map?.dispose();
        x.dispose();
      }
    });
  }
}

let lampPoolTex: THREE.CanvasTexture | null = null;
function poolGlowTexture(): THREE.CanvasTexture {
  if (!lampPoolTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255, 204, 128, 1)');
    grad.addColorStop(0.45, 'rgba(255, 186, 98, 0.45)');
    grad.addColorStop(1, 'rgba(255, 170, 80, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    lampPoolTex = new THREE.CanvasTexture(c);
  }
  return lampPoolTex;
}

/** 그날만 서는 노점: 줄무늬 천막 아래 물건이 놓인 좌판 */
function stallModel(w: number, d: number, color: string): Model {
  const b = new ModelBuilder();
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) {
    b.cyl('#e9e3d6', 0.035, 0.035, 2.05, [x, 0, -d / 2 + 0.15], 6);
    b.cyl('#e9e3d6', 0.035, 0.035, 1.75, [x, 0, d / 2 - 0.1], 6);
  }
  b.box('#c9a27e', [w - 0.2, 0.62, 0.62], [0, 0, d / 2 - 0.42]);
  b.soft('#f3ece0', [w - 0.1, 0.06, 0.74], [0, 0.62, d / 2 - 0.42], 0.02);
  const goods = ['#e2694f', '#f2c14e', '#9fce86', '#7fb0dd', '#f7f2e8'];
  for (let i = 0; i < w * 3 - 1; i++) b.soft(goods[(i * 7) % 5]!, [0.22, 0.14 + (i % 3) * 0.04, 0.2], [-w / 2 + 0.36 + i * 0.32, 0.68, d / 2 - 0.55 + (i % 2) * 0.24], 0.04);
  const n = Math.max(4, Math.round(w * 2));
  const deep = d + 0.35;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    b.box(i % 2 ? '#fbf5e6' : color, [w / n, 0.05, deep], [x, 1.92, 0.05], { rot: [0.15, 0, 0], flat: true });
    b.box(i % 2 ? '#fbf5e6' : color, [w / n, 0.2, 0.03], [x, 1.62, deep / 2 + 0.05], { flat: true });
  }
  b.ball('#fff2cf', 0.09, [0, 1.62, d / 2 - 0.4], { glow: 3, flat: true });
  return b.build();
}

// ───────────────────────── 사람 모형 (도형 조합) ─────────────────────────
// 부드러운 감성: 둥근 캡슐 팔다리·몸통, 조금 큰 머리, 볼의 옅은 분홍, 발밑의 번진 그림자

function mat(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
}

/** 아래로 갈수록 어두운 정점색: 바닥에 닿는 곳의 은은한 그늘 (윗면은 그대로 밝게) */
function shadeByHeight(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = Math.min(1, Math.max(0, pos.getY(i)));
    const up = nrm ? nrm.getY(i) : 0;
    const k = up > 0.6 ? 1 : 0.74 + 0.26 * Math.pow(y, 0.6);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

let blobTexture: THREE.CanvasTexture | null = null;
/** 발밑의 번진 그림자 (해 그림자와 별개로 늘 깔려 사람이 바닥에 붙어 보인다) */
function blobMaterial(): THREE.MeshBasicMaterial {
  if (!blobTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, 'rgba(60, 40, 50, 0.42)');
    grad.addColorStop(0.6, 'rgba(60, 40, 50, 0.16)');
    grad.addColorStop(1, 'rgba(60, 40, 50, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    blobTexture = new THREE.CanvasTexture(c);
  }
  return new THREE.MeshBasicMaterial({ map: blobTexture, transparent: true, depthWrite: false });
}

function addBlob(g: THREE.Group, size: number): void {
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(size, size), blobMaterial());
  blob.name = 'blob';
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.015;
  blob.renderOrder = 1;
  g.add(blob);
}

interface PersonParts {
  top: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial | null;
  skin: THREE.Color;
  cheek: THREE.MeshStandardMaterial;
  look: string;
  /** 엉덩이 높이 (몸통이 매달린 곳) */
  hipY: number;
  shoulderY: number;
  /** 움직임의 부드러운 상태 (갑자기 멈추거나 돌지 않게 매 프레임 조금씩 따라간다) */
  anim: PersonAnim;
}

interface PersonAnim {
  last: number;
  seed: number;
  walk: number;
  run: number;
  tension: number;
  tired: number;
  relax: number;
  headYaw: number;
  lookTarget: number;
  lookTimer: number;
  blink: number;
  blinkTimer: number;
  phone: number;
}

/**
 * 사람 모형: 엉덩이에 매달린 다리(허벅지 → 무릎 → 정강이·신발), 엉덩이를 축으로 기우는 몸(몸통·목 → 머리, 어깨 → 위팔 → 팔꿈치 → 아래팔·손).
 * 정면은 +x. 모든 관절은 z축으로 앞뒤로 접힌다
 */
function makePerson(look: Look, height: number, shadow: boolean): THREE.Group {
  const H = height;
  const g = new THREE.Group();
  const top = mat(look.top);
  const skinMat = mat(look.skin);
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, name = '') => {
    const o = new THREE.Mesh(geo, m);
    o.name = name;
    o.castShadow = shadow;
    parent.add(o);
    return o;
  };
  const group = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const o = new THREE.Group();
    o.name = name;
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const W = 0.34 * look.build;
  const hipY = H * 0.47;
  const kneeDrop = H * 0.23;
  // 다리: 허벅지 → 무릎 → 정강이와 둥근 신발
  const bottom = mat(look.bottom);
  const shoes = mat(look.shoes);
  for (const side of [-1, 1]) {
    const leg = group(side < 0 ? 'legL' : 'legR', g, 0, hipY, side * 0.085);
    mesh(new THREE.CapsuleGeometry(0.068, kneeDrop - 0.1, 4, 10).translate(0, -kneeDrop / 2, 0), bottom, leg);
    const knee = group(side < 0 ? 'kneeL' : 'kneeR', leg, 0, -kneeDrop, 0);
    const shin = hipY - kneeDrop - 0.05;
    mesh(new THREE.CapsuleGeometry(0.06, shin - 0.1, 4, 10).translate(0, -shin / 2, 0), bottom, knee);
    mesh(new THREE.SphereGeometry(0.075, 12, 8).scale(1.45, 0.62, 1).translate(0.035, -shin - 0.012, 0), shoes, knee);
  }
  // 몸: 엉덩이를 축으로 기울고 비튼다
  const body = group('body', g, 0, hipY, 0);
  const torso = mesh(new THREE.CapsuleGeometry(0.16, H * 0.17, 6, 14), top, body, 'torso');
  torso.position.set(0, H * 0.66 - hipY, 0);
  torso.scale.set(0.78, 1, W / 0.32);
  const shoulderY = H * 0.79 - hipY;
  const upper = H * 0.155;
  const fore = H * 0.15;
  for (const side of [-1, 1]) {
    const arm = group(side < 0 ? 'armL' : 'armR', body, 0, shoulderY, side * (W / 2 + 0.035));
    mesh(new THREE.CapsuleGeometry(0.05, upper - 0.06, 4, 10).translate(0, -upper / 2, 0), top, arm);
    const elbow = group(side < 0 ? 'elbowL' : 'elbowR', arm, 0, -upper, 0);
    mesh(new THREE.CapsuleGeometry(0.045, fore - 0.06, 4, 10).translate(0, -fore / 2, 0), top, elbow);
    mesh(new THREE.SphereGeometry(0.052, 10, 8).translate(0, -fore - 0.02, 0), skinMat, elbow);
  }
  // 목 → 머리: 조금 크고 둥글게
  const neck = group('neck', body, 0, H * 0.84 - hipY, 0);
  const head = mesh(new THREE.SphereGeometry(0.178, 22, 16), mat(look.skin), neck, 'head');
  head.position.set(0.01, H * 0.065, 0);
  let hairMat: THREE.MeshStandardMaterial | null = null;
  if (look.hairStyle !== 'bald') {
    hairMat = mat(look.hairStyle === 'cap' ? look.accent : look.hair);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.186, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hair.rotation.z = 0.38;
    hair.position.x = -0.025;
    head.add(hair);
    if (look.hairStyle === 'long' || look.hairStyle === 'ponytail' || look.hairStyle === 'bun') {
      const back = new THREE.Mesh(new THREE.SphereGeometry(look.hairStyle === 'bun' ? 0.08 : 0.11, 12, 10).scale(1, look.hairStyle === 'long' ? 1.6 : 1, 1), hairMat);
      back.name = 'hairBack';
      back.position.set(-0.14, look.hairStyle === 'bun' ? 0.12 : -0.04, 0);
      head.add(back);
    }
  }
  // 눈 (정면 +x 쪽, 깜빡인다)과 볼의 옅은 분홍 (긴장하면 짙어진다)
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 6), mat('#3a3038'));
    eye.name = 'eye';
    eye.position.set(0.165, 0.02, side * 0.06);
    head.add(eye);
  }
  const cheekMat = new THREE.MeshStandardMaterial({ color: '#f2918a', roughness: 1, transparent: true, opacity: 0.28, depthWrite: false });
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8).scale(0.35, 0.65, 1), cheekMat);
    cheek.position.set(0.158, -0.04, side * 0.095);
    head.add(cheek);
  }
  // 폰: 가슴 앞 (두 손으로 든다)
  const phone = mesh(new THREE.BoxGeometry(0.03, 0.14, 0.09), mat('#2a2d36'), body, 'phone');
  phone.position.set(0.24, H * 0.62 - hipY, 0);
  phone.rotation.z = 0.5;
  (phone.material as THREE.MeshStandardMaterial).emissive.set('#6a9fd8');
  phone.visible = false;
  // 휴식 소품: 컵(음료·간식)과 펼친 책
  const breakCup = group('breakCup', body, 0.24, H * 0.63 - hipY, 0.06);
  mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.12, 10), mat('#f5efe6'), breakCup);
  mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 10).translate(0, 0.055, 0), mat('#7a4f32'), breakCup);
  breakCup.visible = false;
  const breakBook = group('breakBook', body, 0.26, H * 0.62 - hipY, 0);
  breakBook.rotation.z = 0.5;
  const bk = mesh(new THREE.BoxGeometry(0.025, 0.18, 0.28), mat('#6f8ea8'), breakBook);
  mesh(new THREE.BoxGeometry(0.028, 0.16, 0.24), mat('#fbf5e6'), bk);
  breakBook.visible = false;
  // 고유 장신구: 목도리·서류 가방·헤드폰
  if (look.accessory === 'scarf') {
    const scarfMat = mat(look.accent);
    const ring = mesh(new THREE.TorusGeometry(0.14, 0.048, 8, 16).rotateX(Math.PI / 2), scarfMat, body, 'scarf');
    ring.position.set(0, H * 0.81 - hipY, 0);
    const tail = mesh(new THREE.BoxGeometry(0.08, 0.26, 0.09), scarfMat, body);
    tail.position.set(0.14, H * 0.68 - hipY, 0.08);
    tail.rotation.z = 0.2;
  } else if (look.accessory === 'briefcase') {
    const armR = g.getObjectByName('armR');
    const elbowR = armR?.getObjectByName('elbowR');
    if (elbowR) {
      const bcMat = mat(look.accent);
      const caseBox = mesh(new RoundedBoxGeometry(0.28, 0.2, 0.07, 2, 0.02), bcMat, elbowR, 'briefcase');
      caseBox.position.set(0, -fore - 0.12, 0);
      mesh(new THREE.BoxGeometry(0.1, 0.03, 0.025), mat('#3a3028'), caseBox).position.set(0, 0.11, 0);
    }
  } else if (look.accessory === 'headphones') {
    const hpMat = mat(look.accent);
    const band = mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 18, Math.PI).rotateY(Math.PI / 2), hpMat, head, 'headphones');
    band.position.set(-0.01, 0.02, 0);
    for (const side of [-1, 1]) {
      const cup = mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12).rotateX(Math.PI / 2), hpMat, head);
      cup.position.set(-0.01, 0.0, side * 0.19);
    }
  }
  // 우산 (비 오는 날 바깥): 오른손 위
  const umbrella = group('umbrella', body, 0, 0, 0);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.66, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), new THREE.MeshStandardMaterial({ color: look.accent, roughness: 0.8, side: THREE.DoubleSide }));
  canopy.name = 'umbrellaTop';
  canopy.position.set(0.05, H * 1.0 - hipY, 0);
  canopy.castShadow = shadow;
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, H * 0.42, 4), mat('#4a4a4a'));
  stick.position.set(0.12, H * 0.92 - hipY, 0.12);
  umbrella.add(canopy, stick);
  umbrella.visible = false;
  // 공유 자전거 (앞이 +x): 두 바퀴와 틀
  const bike = group('bike', g, 0, 0, 0);
  const wheelGeo = new THREE.TorusGeometry(0.3, 0.04, 8, 20);
  for (const x of [-0.5, 0.5]) {
    const w = mesh(wheelGeo, mat('#3a3c42'), bike, 'bikeWheel');
    w.position.set(x, 0.3, 0);
  }
  const frame = mesh(new THREE.CapsuleGeometry(0.03, 0.95, 4, 8).rotateZ(Math.PI / 2), mat('#8fcc84'), bike);
  frame.position.set(0, 0.55, 0);
  frame.rotation.z = 0.12;
  const bar = mesh(new THREE.CapsuleGeometry(0.022, 0.45, 4, 8).rotateX(Math.PI / 2), mat('#4a4a4a'), bike);
  bar.position.set(0.45, 0.85, 0);
  bike.visible = false;
  const aura = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32), new THREE.MeshBasicMaterial({ color: '#ffd978', transparent: true, opacity: 0.22, depthWrite: false }));
  aura.name = 'aura';
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.03;
  aura.visible = false;
  g.add(aura);
  addBlob(g, 0.95);
  const seed = Math.random() * 100;
  const parts: PersonParts = {
    top,
    hair: hairMat,
    skin: new THREE.Color(look.skin),
    cheek: cheekMat,
    look: lookKey(look),
    hipY,
    shoulderY,
    anim: { last: -1, seed, walk: 0, run: 0, tension: 0, tired: 0, relax: 0, headYaw: 0, lookTarget: 0, lookTimer: 1 + Math.random() * 3, blink: 0, blinkTimer: 1 + Math.random() * 3, phone: 0 },
  };
  g.userData['parts'] = parts;
  return g;
}

function lookKey(l: Look): string {
  return `${l.top}|${l.skin}|${l.hair}|${l.accent}`;
}

const BLUSH = new THREE.Color('#ee7a6c');
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * Math.min(1, rate * dt);

/**
 * 사람의 움직임 (매 프레임). 걷기·달리기는 서서히 섞이고(갑자기 멈추지 않게), 서 있으면 숨쉬고 체중을 옮기고 두리번거리고 깜빡인다.
 * 마음이 몸에 드러난다: 긴장하면 어깨가 오르고 움츠리며 보폭이 줄고, 지치면 고개가 처지고, 집에선 어깨가 풀린다. 진땀이면 떨린다
 */
function posePerson(g: THREE.Group, p: Person3D, time: number): void {
  const parts = g.userData['parts'] as PersonParts;
  const a = parts.anim;
  const dt = a.last < 0 ? 1 / 60 : Math.min(0.1, Math.max(0, time - a.last));
  a.last = time;
  // 행인은 지칠수록 회색 덩어리로: 색이 바뀌면 재질 색만 갈아 끼운다
  const key = lookKey(p.look);
  if (key !== parts.look) {
    parts.look = key;
    parts.top.color.set(p.look.top);
    parts.skin.set(p.look.skin);
    parts.hair?.color.set(p.look.hairStyle === 'cap' ? p.look.accent : p.look.hair);
    ((g.getObjectByName('umbrellaTop') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.set(p.look.accent);
  }
  a.walk = approach(a.walk, p.walking ? 1 : 0, 7, dt);
  a.run = approach(a.run, p.running ? 1 : 0, 5, dt);
  a.tension = approach(a.tension, p.tension ?? 0, 2.5, dt);
  a.tired = approach(a.tired, p.tired ?? 0, 1.5, dt);
  a.relax = approach(a.relax, p.relax ?? 0, 1.5, dt);
  a.phone = approach(a.phone, p.phone ? 1 : 0, 8, dt);
  const T = a.tension;
  const idle = 1 - a.walk;
  const t = time + a.seed;
  const phi = p.walkPhase;
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const bike = !!p.bike;
  const umbrella = p.look.accessory === 'umbrella';

  // 다리: 허벅지가 흔들리고, 앞으로 나오는 다리의 무릎이 접힌다. 긴장하면 보폭이 줄어든다
  const stride = (0.48 + a.run * 0.38) * a.walk * (1 - T * 0.3) * (1 - a.tired * 0.2);
  const kneeAmt = (0.55 + a.run * 0.6) * a.walk;
  const legL = g.getObjectByName('legL')!;
  const legR = g.getObjectByName('legR')!;
  const kneeL = g.getObjectByName('kneeL')!;
  const kneeR = g.getObjectByName('kneeR')!;
  if (p.seated) {
    legL.rotation.z = legR.rotation.z = 1.45;
    kneeL.rotation.z = kneeR.rotation.z = -1.45;
  } else if (bike) {
    legL.rotation.z = 0.75 + s * 0.35;
    legR.rotation.z = 0.75 - s * 0.35;
    kneeL.rotation.z = -1.0 - Math.max(0, c) * 0.5;
    kneeR.rotation.z = -1.0 - Math.max(0, -c) * 0.5;
  } else {
    legL.rotation.z = stride * s;
    legR.rotation.z = -stride * s;
    kneeL.rotation.z = -(0.06 * a.walk + kneeAmt * Math.max(0, c));
    kneeR.rotation.z = -(0.06 * a.walk + kneeAmt * Math.max(0, -c));
    // 서 있을 때 한쪽 무릎을 살짝 풀고 체중을 옮긴다
    const shift = Math.sin(t * 0.45) * idle;
    kneeL.rotation.z -= Math.max(0, shift) * 0.12;
    kneeR.rotation.z -= Math.max(0, -shift) * 0.12;
  }

  // 몸: 걸음마다 오르내리고, 엉덩이와 어깨가 엇갈려 비틀리고, 달리면 앞으로 기운다
  const body = g.getObjectByName('body')!;
  body.rotation.y = a.walk * 0.12 * s;
  body.rotation.x = a.walk * 0.035 * c + idle * Math.sin(t * 0.45) * 0.03;
  body.rotation.z = -(a.run * a.walk * 0.24 + T * 0.13 + a.tired * 0.09) + a.relax * 0.04 - a.phone * 0.06;
  const tremble = (p.tremble ?? 0) > 0.3 ? (p.tremble! - 0.3) * 0.012 : 0;
  body.position.z = tremble ? (Math.random() - 0.5) * tremble : 0;
  // 숨: 긴장하면 빠르고 얕게, 집에서는 느리고 깊게
  const torso = g.getObjectByName('torso')!;
  const breathRate = 2.0 + T * 2.2 - a.relax * 0.7;
  torso.scale.y = 1 + Math.sin(t * breathRate) * (0.014 + a.relax * 0.008);

  // 팔: 다리와 반대로 흔들고 팔꿈치는 살짝 접는다. 긴장하면 어깨가 오르고 팔이 몸에 붙는다
  const armL = g.getObjectByName('armL')!;
  const armR = g.getObjectByName('armR')!;
  const elbowL = g.getObjectByName('elbowL')!;
  const elbowR = g.getObjectByName('elbowR')!;
  const lift = T * 0.04 - a.relax * 0.015;
  armL.position.y = armR.position.y = parts.shoulderY + lift;
  const swing = stride * 0.95;
  const idleArm = idle * Math.sin(t * 1.1) * 0.03;
  let aL = -swing * s + idleArm;
  let aR = swing * s - idleArm;
  let eL = 0.12 + a.walk * (0.15 + a.run * 1.0) + T * 0.15;
  let eR = eL;
  const spread = 0.08 - T * 0.06;
  armL.rotation.x = spread;
  armR.rotation.x = -spread;
  if (a.phone > 0.01) {
    // 폰: 두 손을 가슴 앞으로
    aL = aL * (1 - a.phone) + 0.55 * a.phone;
    aR = aR * (1 - a.phone) + 0.55 * a.phone;
    eL = eL * (1 - a.phone) + 1.35 * a.phone;
    eR = eR * (1 - a.phone) + 1.35 * a.phone;
    armL.rotation.x = spread * (1 - a.phone) - 0.25 * a.phone;
    armR.rotation.x = -spread * (1 - a.phone) + 0.25 * a.phone;
  }
  if (umbrella) {
    aR = 0.9;
    eR = 1.25;
  }
  if (bike) {
    aL = aR = 0.85;
    eL = eR = 0.5;
  }
  if (p.gesture === 'reach') {
    // 전단지·시식: 손을 내민다
    aR = 1.35 + Math.sin(t * 3) * 0.05;
    eR = 0.12;
  } else if (p.gesture === 'wave') {
    aR = 2.6;
    armR.rotation.x = -0.35;
    eR = 0.5 + Math.sin(t * 9) * 0.35;
  } else if (p.gesture === 'laugh') {
    body.rotation.z += Math.abs(Math.sin(t * 11)) * 0.05;
  }
  const cupObj = g.getObjectByName('breakCup');
  const bookObj = g.getObjectByName('breakBook');
  const showCup = a.phone <= 0.5 && (p.breakKind === 'drink' || p.breakKind === 'eat');
  const showBook = a.phone <= 0.5 && p.breakKind === 'book';
  if (showCup || showBook) {
    aL = showBook ? 0.5 : aL;
    aR = 0.6;
    eL = showBook ? 1.2 : eL;
    eR = 1.25;
  }
  armL.rotation.z = aL;
  armR.rotation.z = aR;
  elbowL.rotation.z = eL;
  elbowR.rotation.z = eR;
  g.getObjectByName('phone')!.visible = a.phone > 0.5;
  if (cupObj) cupObj.visible = showCup;
  if (bookObj) bookObj.visible = showBook;
  g.getObjectByName('umbrella')!.visible = umbrella;
  g.getObjectByName('bike')!.visible = bike;

  // 머리: 말을 걸려는 사람은 나를 보고, 한가하면 가끔 두리번거린다. 긴장·지침·폰은 고개를 숙이게 한다
  a.lookTimer -= dt;
  if (a.lookTimer <= 0) {
    a.lookTimer = 2.5 + Math.random() * 4.5;
    a.lookTarget = (Math.random() - 0.5) * (a.walk > 0.5 ? 0.5 : 1.2) * (1 - T * 0.6);
  }
  const yawTarget = p.headTurn !== undefined ? -Math.max(-1.1, Math.min(1.1, p.headTurn)) : a.lookTarget;
  a.headYaw = approach(a.headYaw, yawTarget, p.headTurn !== undefined ? 5 : 2.2, dt);
  const neck = g.getObjectByName('neck')!;
  neck.rotation.y = a.headYaw;
  neck.rotation.z = -(a.phone * 0.5 + T * 0.14 + a.tired * 0.18) + a.walk * 0.03 * Math.sin(phi * 2) + a.relax * 0.04;
  neck.rotation.x = idle * Math.sin(t * 0.5) * 0.04;
  // 깜빡임
  a.blinkTimer -= dt;
  if (a.blinkTimer <= 0) {
    a.blink = 0.13;
    a.blinkTimer = 2 + Math.random() * 4 - T * 1.2;
  }
  a.blink -= dt;
  const head = g.getObjectByName('head') as THREE.Mesh;
  for (const ch of head.children) {
    if (ch.name === 'eye') {
      ch.visible = !p.faceless;
      ch.scale.y = a.blink > 0 ? 0.15 : 1;
    } else if (ch.name === 'hairBack') ch.rotation.z = -a.walk * 0.08 * Math.sin(phi * 2) - a.run * 0.2;
  }
  // 홍조: 얼굴이 붉어지고 볼의 분홍이 짙어진다
  const blush = p.blush ?? 0;
  (head.material as THREE.MeshStandardMaterial).color.copy(parts.skin).lerp(BLUSH, Math.min(0.5, blush * 0.5));
  parts.cheek.opacity = 0.28 + Math.min(0.6, blush * 0.6);
  g.getObjectByName('aura')!.visible = !!p.ally;
  // 걸음마다 통통 (두 발이니 한 걸음에 두 번)
  const bob = a.walk * (0.03 + a.run * 0.035) * Math.abs(s);
  g.position.y = p.seated ? -0.25 : bike ? 0.12 : bob;
  g.getObjectByName('bike')!.position.y = bike ? -0.12 : 0;
}

function makeCat(color: string): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.28, 6, 12).rotateZ(Math.PI / 2).translate(0, 0.17, 0), m);
  body.name = 'catBody';
  const headG = new THREE.Group();
  headG.name = 'catHead';
  headG.position.set(0.24, 0.28, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), m);
  headG.add(head);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.08, 8), m);
    ear.name = 'catEar';
    ear.position.set(0, 0.11, side * 0.055);
    headG.add(ear);
  }
  const tail = new THREE.Group();
  tail.name = 'catTail';
  tail.position.set(-0.2, 0.2, 0);
  const tailMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.3, 4, 8).translate(0, 0.17, 0), m);
  tail.add(tailMesh);
  tail.rotation.z = 0.8;
  for (const part of [body, head, tailMesh]) part.castShadow = true;
  g.add(body, headG, tail);
  addBlob(g, 0.7);
  g.userData['cat'] = { seed: Math.random() * 100 };
  return g;
}

/** 고양이: 꼬리가 느리게 살랑이고, 숨쉬고, 귀가 가끔 쫑긋, 걸으면 통통 */
function poseCat(g: THREE.Group, p: Person3D, time: number): void {
  const seed = (g.userData['cat'] as { seed: number }).seed;
  const t = time + seed;
  g.getObjectByName('catTail')!.rotation.x = Math.sin(t * 1.6) * 0.45;
  g.getObjectByName('catBody')!.scale.y = 1 + Math.sin(t * 2.4) * 0.025;
  const head = g.getObjectByName('catHead')!;
  head.rotation.y = Math.sin(t * 0.4) * 0.35;
  head.rotation.z = p.walking ? Math.sin(p.walkPhase * 2) * 0.05 : 0;
  const twitch = Math.sin(t * 0.9) > 0.97 ? 0.4 : 0;
  head.children.forEach((ch) => {
    if (ch.name === 'catEar') ch.rotation.x = twitch * Math.sign(ch.position.z);
  });
  g.position.y = p.walking ? Math.abs(Math.sin(p.walkPhase)) * 0.02 : 0;
}

// ───────────────────────── 버스·표식·간판 ─────────────────────────

/** 마을버스: 둥근 차체, 흰 띠, 창 띠, 바퀴. 앞이 +x */
function makeBus(bodyColor: string): THREE.Group {
  const g = new THREE.Group();
  const L = BUS_LENGTH;
  const W = BUS_WIDTH;
  const body = new THREE.Mesh(new RoundedBoxGeometry(L, 2.3, W, 3, 0.35).translate(0, 0.35 + 1.15, 0), mat(bodyColor));
  body.castShadow = body.receiveShadow = true;
  const stripe = new THREE.Mesh(new RoundedBoxGeometry(L + 0.02, 0.18, W + 0.02, 2, 0.08).translate(0, 1.05, 0), mat('#fbf6ee'));
  const glassMat = new THREE.MeshStandardMaterial({ color: '#4a5a6c', roughness: 0.25, metalness: 0.05 });
  const glass = new THREE.Mesh(new RoundedBoxGeometry(L - 0.7, 0.8, W + 0.03, 2, 0.12).translate(-0.1, 1.75, 0), glassMat);
  glass.name = 'glass';
  const front = new THREE.Mesh(new RoundedBoxGeometry(0.06, 1.2, W - 0.3, 2, 0.02).translate(L / 2 + 0.01, 1.6, 0), glassMat);
  const top = new THREE.Mesh(new RoundedBoxGeometry(2.2, 0.25, 1.4, 2, 0.1).translate(-1.5, 2.77, 0), mat('#f0ece4'));
  const brake = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.25, W - 0.4).translate(-L / 2 - 0.02, 0.85, 0), new THREE.MeshStandardMaterial({ color: '#f07a70', emissive: '#f07a70', emissiveIntensity: 1 }));
  brake.name = 'brake';
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  chassis.add(body, stripe, glass, front, top, brake);
  g.add(chassis);
  // 바퀴: 바퀴살 무늬가 있어야 굴러가는 게 보인다
  const wheel = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 16).rotateX(Math.PI / 2);
  const hub = new THREE.BoxGeometry(0.62, 0.1, 0.32);
  for (const x of [-L / 2 + 1.8, L / 2 - 1.8]) {
    for (const z of [-W / 2, W / 2]) {
      const w = new THREE.Group();
      w.name = 'wheel';
      w.add(new THREE.Mesh(wheel, mat('#3a3c42')), new THREE.Mesh(hub, mat('#8a8c92')));
      w.position.set(x, 0.45, z);
      g.add(w);
    }
  }
  return g;
}

/** 목표 표식: 아래를 가리키는 금빛 화살표 (어두운 테두리) */
function makeBeacon(): THREE.Group {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 4).rotateX(Math.PI), new THREE.MeshStandardMaterial({ color: '#ffcf4a', emissive: '#ffb020', emissiveIntensity: 0.55, roughness: 0.4 }));
  const rim = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.68, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#19161e', side: THREE.BackSide }));
  g.add(cone, rim);
  return g;
}

function makeLabel(l: Label3D): THREE.Sprite {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = `600 44px ${FONT}`;
  g.font = font;
  const w = Math.ceil(g.measureText(l.text).width) + 40;
  c.width = w;
  c.height = 72;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = l.color ?? 'rgba(40,38,44,0.82)';
  g.beginPath();
  g.roundRect(2, 2, w - 4, 68, l.color ? 12 : 30);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = l.color ? '#fffaf0' : '#f3ead8';
  g.fillText(l.text, w / 2, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, toneMapped: false }));
  const hgt = 0.85;
  s.scale.set((hgt * w) / 72, hgt, 1);
  return s;
}

import { t } from '../core/config';
import type { GameConfig } from '../core/config';
import type { GameSession } from '../gameplay/GameSession';
import type { Npc } from '../npc/Npc';
import { inRect, type Rect, type TileMap, type Vec2 } from '../world/TileMap';
import { Camera2D } from './Camera2D';
import { parseTime } from '../sim/DayCycle';
import { drawProp } from './draw/props';
import { drawBus } from './draw/bus';
import { isSolid, paintCrosswalk, paintDeco, paintFloor, paintFloorLight, paintTactile, type TileNeighbors } from './draw/tiles';
import { Pigeons, Roofs, drawCloudShadows, timeTint } from './draw/ambient';
import { Particles } from './draw/particles';
import { Canopies } from './draw/trees';
import { drawPerson, drawUmbrella, hashOf, hslHex, lookFor, shade, type Accessory, type Look } from './draw/people';
import { drawBlock, drawCatStanding, drawStanding, type Drawable } from './draw/view25d';
import type { PresentationState } from './PresentationState';
import type { Bus3D, Person3D as Person3DInput, Scene3D, Scene3DExtras } from './three/Scene3D';
import type { Quality, Settings } from './Settings';

// 2D 탑다운 렌더러. 그래픽의 세밀함 대신, 플레이어의 심리 상태가 화면 전체를 어떻게 바꾸는지에 집중한다.
//   월드 → 오프스크린 캔버스 → (채도·블러·앰버·색수차·늘림) 합성 → 심리 오버레이(비네팅·터널·홍조·암전)

const PLAYER_LOOK_BASE = (top: string, skin: string): Look => ({ skin, hair: '#3a2c25', hairStyle: 'short', top, accessory: 'none', accent: '#4b5563', pattern: 'hoodie', shoes: '#f4f1ea', bottom: '#3d4f6b', build: 1 });

const UMBRELLAS = ['#3b6fb6', '#2f3e46', '#c0392b', '#f2c94c', '#5b7d63', '#e8e2d6', '#6c5b7b'];

const CHUNK = 16;
const STRUCTURE_TILES = new Set(['wall', 'window', 'doorClosed', 'void', 'water']);
/** 3D 바닥에서 장식을 빼는 칸: 나무·풀·물은 모형이 대신한다 */
const FLOOR_ONLY_SKIP = new Set(['tree', 'grass', 'bush', 'water']);
const CHUNK_PX = 48;
const MAX_CHUNKS = 48;
/** 화면 품질별 해상도 배율 상한 */
const DPR_CAP: Record<Quality, number> = { low: 0.75, medium: 1, high: 2 };

/** 청크 사이에 비치는 가는 선을 없애기 위한 겹침 (칸) */
const SEAM = 0.04;

interface SoundRing {
  x: number;
  y: number;
  age: number;
  life: number;
  radius: number;
  color: string;
}

export class Renderer {
  readonly camera = new Camera2D();
  /** 타이틀 장면: 구역·상호작용·시야 콘 같은 게임 표시 없이 도시만 그린다 (zoom 1보다 작으면 멀리서) */
  cinematic: { hero: boolean; zoom: number } | null = null;
  /** 화면 품질: 해상도 상한과 그림자 (설정) */
  private quality: Quality = 'high';
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: HTMLCanvasElement;
  /** 월드를 그리는 캔버스 (3D 시점에서는 잠깐 바닥 표시 캔버스로 바뀐다) */
  private wctx: CanvasRenderingContext2D;
  /** 밤 조명: 어둠을 칠하고 불빛 자리를 지워 낸 뒤 월드 위에 덮는다 */
  private readonly light: HTMLCanvasElement;
  /** 부드러운 빛을 만들 작은 캔버스 */
  private glowCanvas: HTMLCanvasElement | null = null;
  private readonly lctx: CanvasRenderingContext2D;
  private readonly chunks = new Map<string, HTMLCanvasElement>();
  private dpr = 1;
  private rings: SoundRing[] = [];
  private ringTimer = 0;
  private stretchAxis = 0;
  private firstFrame = true;
  private readonly looks = new Map<string, Look>();
  /** 지금 그리는 층 (플레이어가 있는 층만 보인다) */
  private layer: { id: string; rect: Rect } | null = null;
  private readonly roofs: Roofs;
  private readonly pigeons: Pigeons;
  /** 바깥에 있는 정도 (시간대 빛깔을 실내에서는 약하게) */
  private outdoorness = 1;
  private readonly particles: Particles;
  private readonly canopies = new Canopies();
  /** 보이는 방향: 몸이 확 돌지 않고 부드럽게 돈다 (id → 라디안) */
  private readonly facings = new Map<string, number>();
  private frameDt = 0;
  /** 이번 프레임 화면 안의 나무 칸 (중심) */
  private trees: { x: number; y: number }[] = [];
  /** 한숨·놀람 입자를 한 번만 내기 위한 직전 상태 */
  private lastMode = '';
  private lastTrauma = 0;
  /** 필름 결: 미리 만든 잡음 타일 */
  private grain: HTMLCanvasElement | null = null;
  /** 이번 프레임이 2.5D 시점인지 (시제품: 지정한 층만) */
  private v25 = false;
  /** 2.5D에서 시선 선을 눈높이에서 긋기 위한 높이 (칸) */
  private eyeLift = 0;
  /** 3D 시점 시제품: 층마다 한 번 만든 장면 (Three.js는 처음 필요할 때 불러온다) */
  private scene3d: Scene3D | null = null;
  private readonly scenes3d = new Map<string, Scene3D>();
  private three3d: typeof import('./three/Scene3D') | null = null;
  private scene3dLoading = false;
  private v3d = false;
  private zoom3d = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cfg: GameConfig,
    private readonly map: TileMap,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.world = document.createElement('canvas');
    this.wctx = this.world.getContext('2d')!;
    this.light = document.createElement('canvas');
    this.lctx = this.light.getContext('2d')!;
    const ground = cfg.world.layers.find((l) => l.id === 'ground') ?? cfg.world.layers[0]!;
    this.roofs = new Roofs(cfg.world, ground.rect, cfg.presentation.ambient);
    this.pigeons = new Pigeons(cfg.presentation.ambient);
    this.roofs.facadeHeight = cfg.presentation.particles.facadeHeight;
    this.roofs.isDoor = (x, y) => {
      const id = map.def(x, y).id;
      return id === 'door' || id === 'doorClosed';
    };
    this.particles = new Particles(cfg.presentation.particles);
  }

  /** 다른 하루·타이틀로 넘어갈 때: 카메라를 미끄러뜨리지 않고 바로 옮긴다 */
  cut(): void {
    this.firstFrame = true;
    this.rings = [];
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    for (const sc of this.scenes3d.values()) sc.setQuality(q);
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(DPR_CAP[this.quality], window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const c of [this.canvas, this.world, this.light]) {
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * this.dpr);
    }
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.camera.viewW = w;
    this.camera.viewH = h;
    for (const sc of this.scenes3d.values()) sc.resize(w, h, this.dpr);
  }

  /** 화면 CSS 좌표를 바닥 월드 좌표로 바꾼다 (3D 시점에선 지면 평면과 교차) */
  screenToWorld(screenX: number, screenY: number): Vec2 | null {
    if (this.v3d && this.scene3d) return this.scene3d.unprojectGround(screenX, screenY);
    return this.camera.toWorld(screenX, screenY);
  }

  render(dt: number, s: GameSession, ps: PresentationState, st: Settings): void {
    const cam = this.camera;
    const pc = this.cfg.presentation;
    const dist = st.distortion;
    const p = s.player;

    // 카메라: 플레이어 (외시경이면 복도). Danger 이하에서는 세상이 멀어진다(줌 아웃)
    const target = s.viewTarget ?? p.pos;
    this.layer = this.cfg.world.layers.find((l) => inRect(l.rect, target.x, target.y)) ?? this.cfg.world.layers[0]!;
    const v25 = pc.view25d;
    const want3d = !!pc.view3d && st.view3d && pc.view3d.layers.includes(this.layer.id);
    this.v3d = want3d && this.ensureScene3d();
    // 3D 장면을 불러오는 동안은 2.5D로 그린다
    this.v25 = !this.v3d && !!v25 && (st.view25d || want3d) && v25.layers.includes(this.layer.id);
    this.eyeLift = this.v25 ? v25!.personHeight * 0.85 : 0;
    cam.headLift = this.v25 ? v25!.personHeight * 0.7 : 0;
    cam.projector = null;
    if (this.v3d) {
      // 서 있는 사람의 머리 높이를 바닥에서 앞뒤 거리로 바꿔 이름표·독백을 머리 위에 (기울어진 카메라)
      const pitch = (pc.view3d!.pitchDeg * Math.PI) / 180;
      cam.headLift = ((pc.view3d!.personHeight + 0.35) * Math.cos(pitch)) / Math.sin(pitch) - 0.9;
      this.eyeLift = 0;
    }
    cam.follow(target, dt, pc.camera.followLerp, this.firstFrame || !!this.cinematic || s.mode.kind === 'travel');
    this.firstFrame = false;
    const peep = s.mode.kind === 'peephole' ? -0.35 : 0;
    const zoom = (this.cinematic?.zoom ?? 1) + peep - pc.camera.dangerZoomOut * (ps.danger * 0.7 + ps.critical * 0.3) * dist + ps.phone * 0.12 + ps.sanctuary * 0.05;
    // 휴대폰처럼 작은 화면은 칸을 줄여 주변이 충분히 보이게
    const small = Math.min(1, Math.max(0.55, Math.min(cam.viewW / 1280, cam.viewH / 720)));
    cam.scale = pc.camera.tilePx * small * Math.min(1.3, Math.max(0.6, zoom)) * (1 + ps.beat * pc.camera.heartbeatPulse * (ps.stress + ps.critical) * dist);
    // 작은 화면은 2D처럼 더 멀리서 (휴대폰 가로 화면에서 주변이 충분히 보이게)
    this.zoom3d = Math.min(1.3, Math.max(0.6, zoom)) * small;
    if (this.v3d) {
      const scene = this.scene3d!;
      cam.projector = (x, y, h) => scene.project(x, y, h);
    }
    const shake = st.shake ? ps.trauma * ps.trauma * pc.camera.shakePx : 0;
    cam.shakeX = (Math.random() * 2 - 1) * shake + (st.shake ? Math.sin(ps.time * 40) * ps.sweat * 0.6 : 0);
    cam.shakeY = (Math.random() * 2 - 1) * shake;

    this.drawWorld(s, ps, st, dt);
    this.composite(s, ps, st);
    this.overlays(s, ps, st);
  }

  // ───────────────────────── 월드 ─────────────────────────

  private drawWorld(s: GameSession, ps: PresentationState, st: Settings, dt: number): void {
    if (this.v3d) {
      this.drawWorld3d(s, ps, st, dt);
      return;
    }
    const ctx = this.wctx;
    this.frameDt = dt;
    const cam = this.camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.cfg.tiles[0]!.color;
    ctx.fillRect(0, 0, this.world.width, this.world.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    ctx.translate(cam.viewW / 2 + cam.shakeX, cam.viewH / 2 + cam.shakeY);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);

    const v = cam.visibleTiles();
    const cx0 = Math.floor(v.x0 / CHUNK);
    const cy0 = Math.floor(v.y0 / CHUNK);
    const cx1 = Math.floor(v.x1 / CHUNK);
    const cy1 = Math.floor(v.y1 / CHUNK);
    ctx.imageSmoothingEnabled = true;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const chunk = this.v25 ? this.chunk(cx, cy, true) : this.chunk(cx, cy);
        if (chunk) ctx.drawImage(chunk, cx * CHUNK, cy * CHUNK, CHUNK + SEAM, CHUNK + SEAM);
      }
    }

    // Danger: 벽이 조여 온다 (천장이 낮아지는 감각의 2D 번역)
    const closeIn = this.cfg.presentation.fx.wallCloseIn * (ps.danger + ps.critical * 0.6) * st.distortion;
    if (closeIn > 0.01 && !this.v25) {
      ctx.fillStyle = `rgba(30, 30, 38, ${Math.min(0.85, 0.35 + closeIn)})`;
      const pulse = closeIn * (1 + 0.15 * Math.sin(ps.time * 2));
      for (let y = Math.max(0, v.y0); y <= Math.min(this.map.height - 1, v.y1); y++) {
        for (let x = Math.max(0, v.x0); x <= Math.min(this.map.width - 1, v.x1); x++) {
          const d = this.map.def(x, y);
          if (!d.tall || d.id === 'window' || !inRect(this.layer!.rect, x, y)) continue;
          ctx.fillRect(x - pulse, y - pulse, 1 + pulse * 2, 1 + pulse * 2);
        }
      }
    }

    // 밤 어둠은 바닥·소품까지만 덮는다. 시야 콘·표식·간판·사람은 그 위에 그려 밤에도 잘 보이게
    const onGround = this.layer!.id === 'ground';
    const viewRect: Rect = [v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0];
    this.drawStalls(s);
    const night = this.nightLevel(s);
    this.drawCeilingLights(viewRect, night);
    this.drawProps(night, ps.time);
    if (onGround) this.drawBuses(s, night);
    const rainHere = s.raining && onGround;
    if (rainHere) this.drawPuddles(ps.time);
    if (night > 0.01 && onGround) this.drawNight(s, night);
    if (!this.cinematic) {
      this.drawZones(s, ps);
      this.drawInteractHints(s, ps);
      this.drawQuietSpots(s, ps.time);
      this.drawViewCones(s, ps);
    }
    const others = s.crowd.agents.filter((a) => a.active).map((a) => a.pos);
    this.pigeons.update(dt, s.player.pos, s.player.running, others);
    if (onGround) this.pigeons.draw(ctx, viewRect, ps.time, false);
    this.collectTrees();
    this.canopies.drawShadows(ctx, this.trees, ps.time);
    if (this.v25) this.drawSorted25(s, ps, st, closeIn, v);
    else {
      this.drawCrowd(s, ps);
      for (const n of s.activeNpcs()) if (this.visible(n.pos)) this.drawNpc(s, n, ps);
      this.drawPlayer(s, ps, st);
    }
    this.updateParticles(s, ps, dt, viewRect, night, rainHere);
    this.particles.draw(ctx, ps.time);
    // 밤에는 수관도 어둡게 (단계별 색으로 미리 그린 그림을 쓴다)
    this.canopies.draw(ctx, this.trees, shade(this.treeColor, -Math.round(night * 6) / 10), ps.time, s.player.pos);
    this.drawItemBreak(s, ps);
    // 지붕: 바깥에서는 건물 안이 보이지 않는다. 들어서는 순간 그 건물만 걷힌다
    this.roofs.update(dt, s.player.pos);
    if (onGround) {
      this.roofs.draw(ctx, viewRect, night);
      if (!this.cinematic) this.drawCoveredMarkers(s, ps);
    }
    this.drawTimeTint(s, dt, viewRect);
    this.drawLabels(s);
    this.drawGaze(s, ps);
    if (onGround) {
      this.pigeons.draw(ctx, viewRect, ps.time, true);
      drawCloudShadows(ctx, viewRect, { w: this.map.width, h: this.map.height }, ps.time, s.raining ? 0 : this.cfg.presentation.ambient.cloudAlpha * (1 - night), this.cfg.presentation.ambient.cloudSpeed);
    }
    if (rainHere) this.drawRain(ps.time);
    this.updateRings(s, ps, st, dt);
    ctx.restore();
  }

  /** 실내 천장 조명: 방마다 일정 간격의 따뜻한 빛 웅덩이. 밤일수록 또렷하다 */
  private drawCeilingLights(view: Rect, night: number): void {
    const ctx = this.wctx;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const a = 0.22 + night * 0.25;
    for (const ar of this.cfg.world.areas) {
      if (ar.kind === 'outdoor') continue;
      const [rx, ry, rw, rh] = ar.rect;
      if (rx > view[0] + view[2] || ry > view[1] + view[3] || rx + rw < view[0] || ry + rh < view[1]) continue;
      if (!this.visible({ x: rx + 0.5, y: ry + 0.5 }) || this.roofs.covers({ x: rx + rw / 2, y: ry + rh / 2 })) continue;
      const nx = Math.max(1, Math.round(rw / 5));
      const ny = Math.max(1, Math.round(rh / 5));
      const rad = Math.min(3.2, Math.max(rw / nx, rh / ny) * 0.75);
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          const x = rx + (i + 0.5) * (rw / nx);
          const y = ry + (j + 0.5) * (rh / ny);
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
          g.addColorStop(0, `rgba(255, 236, 200, ${a})`);
          g.addColorStop(1, 'rgba(255, 236, 200, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
      }
    }
    ctx.restore();
  }

  /** 사람을 충돌 반지름보다 조금 크게 그려 생김새가 보이게 */
  private get peopleScale(): number {
    return this.cfg.presentation.people.visualScale;
  }

  private get treeColor(): string {
    return this.cfg.tiles.find((t) => t.id === 'tree')?.color ?? '#4f7a4b';
  }

  private collectTrees(): void {
    this.trees = [];
    const v = this.camera.visibleTiles(2);
    for (let y = Math.max(0, v.y0); y <= Math.min(this.map.height - 1, v.y1); y++) {
      for (let x = Math.max(0, v.x0); x <= Math.min(this.map.width - 1, v.x1); x++) {
        if (this.map.def(x, y).id === 'tree' && this.visible({ x, y })) this.trees.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
  }

  private updateParticles(s: GameSession, ps: PresentationState, dt: number, view: Rect, night: number, raining: boolean): void {
    const p = s.player;
    // 대화가 끝나면 한숨, 기습이면 머리 둘레로 놀람 선
    if (this.lastMode === 'dialogue' && s.mode.kind !== 'dialogue') this.particles.sigh(p.pos, p.facing);
    this.lastMode = s.mode.kind;
    if (ps.trauma > 0.6 && ps.trauma - this.lastTrauma > 0.3) this.particles.startle(p.pos);
    this.lastTrauma = ps.trauma;
    const map = this.map;
    this.particles.update(dt, {
      view,
      player: { pos: p.pos, facing: p.facing, running: p.running, moving: p.moving },
      runners: s.activeNpcs().filter((n) => n.state === 'approach' && this.visible(n.pos)).map((n) => n.pos),
      night,
      raining,
      sanctuary: ps.sanctuary,
      tileAt: (x, y) => (map.inBounds(x, y) ? map.def(x, y).id : 'void'),
      outdoorAt: (x, y) => this.outdoorAt({ x, y }),
      inLayer: (x, y) => this.visible({ x, y }) && !this.roofs.covers({ x, y }),
    });
  }

  /** 지붕 아래 목표 지점: 지붕 위에 표식만 올려 둔다 */
  private drawCoveredMarkers(s: GameSession, ps: PresentationState): void {
    const markers = new Set(s.objectives.visible().map((o) => o.def.marker).filter((m): m is string => !!m));
    for (const it of this.cfg.world.interactables) {
      if (!markers.has(it.id)) continue;
      const p = { x: it.at[0], y: it.at[1] };
      if (this.roofs.covers(p)) this.drawBeacon(p.x, p.y, ps.time);
    }
  }

  /** 시간대 빛깔 (아침 푸르스름, 노을빛). 실내에서는 약하게 */
  private drawTimeTint(s: GameSession, dt: number, view: Rect): void {
    const target = this.layer!.id === 'ground' && this.outdoorAt(s.player.pos) ? 1 : 0.35;
    this.outdoorness += (target - this.outdoorness) * Math.min(1, dt * 3);
    const c = timeTint(this.cfg.presentation.ambient, s.clock.minutes);
    const a = c.a * this.outdoorness;
    if (a < 0.005) return;
    const ctx = this.wctx;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(${c.r.toFixed(0)}, ${c.g.toFixed(0)}, ${c.b.toFixed(0)}, ${(a * 2.2).toFixed(3)})`;
    ctx.fillRect(view[0], view[1], view[2], view[3]);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(${c.r.toFixed(0)}, ${c.g.toFixed(0)}, ${c.b.toFixed(0)}, ${(a * 0.35).toFixed(3)})`;
    ctx.fillRect(view[0], view[1], view[2], view[3]);
    ctx.restore();
  }

  /** 0(낮) ~ 1(밤) */
  private nightLevel(s: GameSession): number {
    const n = this.cfg.presentation.night;
    const a = parseTime(n.duskStart);
    const b = parseTime(n.duskEnd);
    const dusk = Math.min(1, Math.max(0, (s.clock.minutes - a) / (b - a)));
    return Math.max(dusk, s.raining ? n.rainOvercast : 0);
  }

  private outdoorAt(p: Vec2): boolean {
    return this.map.areaAt(p.x, p.y)?.kind === 'outdoor';
  }

  /** 비 오는 날 물웅덩이: 바깥 바닥 몇 칸에 고인 물과 퍼지는 파문 */
  private drawPuddles(time: number): void {
    const ctx = this.wctx;
    const v = this.camera.visibleTiles(1);
    for (let y = Math.max(0, v.y0); y <= Math.min(this.map.height - 1, v.y1); y++) {
      for (let x = Math.max(0, v.x0); x <= Math.min(this.map.width - 1, v.x1); x++) {
        let h = Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 0;
        if (h % 17 !== 0) continue;
        const d = this.map.def(x, y);
        if (!d.walk || d.id === 'door' || !this.outdoorAt({ x: x + 0.5, y: y + 0.5 }) || !this.visible({ x, y })) continue;
        h >>>= 5;
        const px = x + 0.3 + (h % 5) * 0.1;
        const py = y + 0.3 + ((h >> 3) % 5) * 0.1;
        ctx.fillStyle = 'rgba(150, 175, 205, 0.32)';
        ctx.beginPath();
        ctx.ellipse(px, py, 0.42, 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let i = 0; i < 2; i++) {
          const k = (time * 0.9 + (h % 10) / 10 + i * 0.5) % 1;
          ctx.strokeStyle = `rgba(230, 240, 255, ${(1 - k) * 0.5})`;
          ctx.lineWidth = 0.025;
          ctx.beginPath();
          ctx.ellipse(px + ((i * 0.2) % 0.3) - 0.1, py, 0.05 + k * 0.25, 0.03 + k * 0.15, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  /** 빗줄기: 화면 공간에 그리고, 실내 영역은 지워 낸다 */
  private drawRain(time: number, clipIndoor = true): void {
    const cam = this.camera;
    const l = this.lctx;
    const W = this.light.width;
    const H = this.light.height;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, W, H);
    l.strokeStyle = 'rgba(205, 220, 245, 0.42)';
    l.lineWidth = this.dpr;
    l.beginPath();
    const len = 16 * this.dpr;
    for (let i = 0; i < 260; i++) {
      const a = ((i * 2654435761) >>> 0) / 4294967296;
      const b = ((i * 40503 + 7) % 997) / 997;
      const speed = 900 + b * 500;
      const x = (a * W + time * 120 * this.dpr) % W;
      const y = (b * H + time * speed * this.dpr) % H;
      l.moveTo(x, y);
      l.lineTo(x - len * 0.25, y + len);
    }
    l.stroke();
    if (clipIndoor) {
      l.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      l.translate(cam.viewW / 2 + cam.shakeX, cam.viewH / 2 + cam.shakeY);
      l.scale(cam.scale, cam.scale);
      l.translate(-cam.x, -cam.y);
      l.globalCompositeOperation = 'destination-out';
      l.fillStyle = '#000';
      for (const a of this.cfg.world.areas) if (a.kind !== 'outdoor') l.fillRect(a.rect[0], a.rect[1], a.rect[2], a.rect[3]);
    }
    const ctx = this.wctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.light, 0, 0);
    ctx.restore();
  }

  /** 찾은 조용한 곳: 낮은 햇살 줄기, 밤은 반딧불과 나뭇잎 그늘 (아직 못 찾은 곳은 보이지 않는다) */
  private drawQuietSpots(s: GameSession, time: number): void {
    const ctx = this.wctx;
    const night = this.nightLevel(s);
    for (const q of this.cfg.quietSpots.spots) {
      if (!s.quietFound.has(q.id)) continue;
      const [x, y] = q.at;
      if (Math.abs(x - this.camera.x) > 40 || Math.abs(y - this.camera.y) > 28) continue;
      const r = q.radius * 0.9;
      const pulse = 0.25 + 0.1 * Math.sin(time * 1.5 + x);
      const g = ctx.createRadialGradient(x, y, 0.1, x, y, r);
      if (night > 0.45) {
        g.addColorStop(0, `rgba(180, 230, 150, ${0.18 + night * 0.08})`);
        g.addColorStop(1, 'rgba(120, 190, 110, 0)');
      } else {
        g.addColorStop(0, `rgba(255, 240, 180, ${0.24 + pulse * 0.25})`);
        g.addColorStop(1, 'rgba(255, 235, 165, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (night <= 0.45) {
        // 비스듬히 내려오는 햇살 줄기
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = -1; i <= 1; i++) {
          const sx = x + i * 0.42;
          const a = (0.07 + 0.03 * Math.sin(time * 1.1 + x + i)) * (1 - night);
          ctx.fillStyle = `rgba(255, 244, 198, ${a})`;
          ctx.beginPath();
          ctx.moveTo(sx - 0.55, y - 1.35);
          ctx.lineTo(sx - 0.25, y - 1.35);
          ctx.lineTo(sx + 0.22, y + 0.45);
          ctx.lineTo(sx - 0.08, y + 0.45);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else {
        // 밤의 작은 반딧불 세 마리
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const ang = time * 0.7 + i * 2.1 + x;
          const fx = x + Math.cos(ang) * r * 0.52;
          const fy = y + Math.sin(ang * 1.3) * r * 0.38;
          const fa = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(time * 3.1 + i * 1.9 + y));
          ctx.fillStyle = `rgba(218, 255, 158, ${fa})`;
          ctx.beginPath();
          ctx.arc(fx, fy, 0.09, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.strokeStyle = `rgba(127, 191, 106, ${pulse})`;
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.arc(x, y, q.radius * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(127, 191, 106, ${pulse + 0.22})`;
      ctx.beginPath();
      ctx.ellipse(x, y, 0.22, 0.12, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** 대로를 달리는 마을버스 (시간표 그대로). 타고 있으면 내 자리를 창가에 표시 */
  private drawBuses(s: GameSession, night: number): void {
    const route = s.cfg.world.bus;
    if (!route) return;
    const label = t(this.cfg.text, route.routeKey);
    const m = s.mode;
    for (const b of s.busesOnRoad()) {
      if (Math.abs(b.x - this.camera.x) > 50 || Math.abs(b.y - this.camera.y) > 30) continue;
      const ride = m.kind === 'bus' && m.phase === 'riding' && m.dir === b.dir && m.depart === b.depart;
      drawBus(this.wctx, b, label, night, ride);
    }
  }

  private drawProps(night: number, time: number): void {
    const ctx = this.wctx;
    for (const p of this.cfg.world.props ?? []) {
      const [x, y] = p.at;
      if (Math.abs(x - this.camera.x) > 40 || Math.abs(y - this.camera.y) > 28 || !this.visible({ x, y })) continue;
      // 3D에서는 모형으로 서 있다 (맨홀만 바닥 그림)
      if (this.v3d && this.three3d?.MODELED_PROPS.has(p.kind)) continue;
      drawProp(ctx, p.kind, x, y, p.rot ?? 0, night, time);
    }
  }

  private drawNight(s: GameSession, night: number): void {
    const cam = this.camera;
    const n = this.cfg.presentation.night;
    const l = this.lctx;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, this.light.width, this.light.height);
    l.fillStyle = `rgba(12, 16, 42, ${night * n.darkness})`;
    l.fillRect(0, 0, this.light.width, this.light.height);
    l.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    l.translate(cam.viewW / 2 + cam.shakeX, cam.viewH / 2 + cam.shakeY);
    l.scale(cam.scale, cam.scale);
    l.translate(-cam.x, -cam.y);
    l.globalCompositeOperation = 'destination-out';
    // 불 켜진 실내
    l.fillStyle = 'rgba(0,0,0,0.88)';
    for (const a of this.cfg.world.areas) if (a.kind !== 'outdoor') l.fillRect(a.rect[0], a.rect[1], a.rect[2], a.rect[3]);
    const hole = (x: number, y: number, r: number, a: number) => {
      const g = l.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      l.fillStyle = g;
      l.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const lamps = (this.cfg.world.props ?? []).filter((p) => p.kind === 'lamp' && Math.abs(p.at[0] - cam.x) < 45 && Math.abs(p.at[1] - cam.y) < 32);
    for (const p of lamps) hole(p.at[0], p.at[1] - 0.6, n.lampRadius, 0.95);
    // 창문 불빛이 바깥으로 새어 나온다
    const v = cam.visibleTiles(2);
    for (let y = Math.max(0, v.y0); y <= Math.min(this.map.height - 1, v.y1); y++) {
      for (let x = Math.max(0, v.x0); x <= Math.min(this.map.width - 1, v.x1); x++) {
        if (this.map.def(x, y).id === 'window') hole(x + 0.5, y + 0.5, 1.8, 0.55);
      }
    }
    hole(s.player.pos.x, s.player.pos.y, 2.4, 0.5);
    const ctx = this.wctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.light, 0, 0);
    ctx.restore();
    // 가로등의 따뜻한 빛 번짐
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of lamps) {
      const g = ctx.createRadialGradient(p.at[0], p.at[1] - 0.6, 0, p.at[0], p.at[1] - 0.6, n.lampRadius * 0.6);
      g.addColorStop(0, `rgba(255, 190, 110, ${0.22 * night})`);
      g.addColorStop(1, 'rgba(255, 190, 110, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.at[0] - n.lampRadius, p.at[1] - 0.6 - n.lampRadius, n.lampRadius * 2, n.lampRadius * 2);
    }
    ctx.restore();
  }

  private visible(p: Vec2): boolean {
    return !this.layer || inRect(this.layer.rect, p.x, p.y);
  }

  /** floorOnly: 2.5D에서 세워 그릴 칸의 장식은 빼고 바닥만 */
  private chunk(cx: number, cy: number, floorOnly = false): HTMLCanvasElement | null {
    if (cx < 0 || cy < 0 || cx * CHUNK >= this.map.width || cy * CHUNK >= this.map.height) return null;
    const layer = this.layer!;
    const key = `${floorOnly ? '25d:' : ''}${layer.id}:${cx},${cy}`;
    let c = this.chunks.get(key);
    if (c) {
      // LRU: 최근 사용으로 이동
      this.chunks.delete(key);
      this.chunks.set(key, c);
      return c;
    }
    c = document.createElement('canvas');
    c.width = c.height = CHUNK * CHUNK_PX;
    const g = c.getContext('2d')!;
    g.scale(CHUNK_PX, CHUNK_PX);
    // 바닥을 다 깐 뒤에 장식을 올린다 (나무 그림자처럼 칸 밖으로 번지는 것이 이웃 바닥에 덮이지 않게)
    for (const pass of ['floor', 'deco'] as const) {
      for (let y = 0; y < CHUNK; y++) {
        for (let x = 0; x < CHUNK; x++) {
          const tx = cx * CHUNK + x;
          const ty = cy * CHUNK + y;
          if (inRect(layer.rect, tx, ty)) {
            if (floorOnly && pass === 'deco' && (this.height25(tx, ty) > 0 || FLOOR_ONLY_SKIP.has(this.map.def(tx, ty).id))) continue;
            this.paintTile(g, tx, ty, x, y, pass, !floorOnly);
          }
          else if (pass === 'floor') {
            g.fillStyle = this.cfg.tiles[0]!.color;
            g.fillRect(x, y, 1.02, 1.02);
          }
        }
      }
    }
    this.chunks.set(key, c);
    if (this.chunks.size > MAX_CHUNKS) this.chunks.delete(this.chunks.keys().next().value!);
    return c;
  }

  /** 이 횡단보도가 가로로 뻗은 찻길을 건너는지 (옆으로 계속 가면 찻길) */
  private crossesX(tx: number, ty: number): boolean {
    for (let i = 1; i < 12; i++) {
      const id = this.map.def(tx - i, ty).id;
      if (id !== 'crosswalk') return id === 'road';
    }
    return false;
  }

  private paintTile(g: CanvasRenderingContext2D, tx: number, ty: number, x: number, y: number, pass: 'floor' | 'deco', chairs = true): void {
    const m = this.map;
    const d = m.def(tx, ty);
    const n: TileNeighbors = { up: m.def(tx, ty - 1), down: m.def(tx, ty + 1), left: m.def(tx - 1, ty), right: m.def(tx + 1, ty), upLeft: m.def(tx - 1, ty - 1), upRight: m.def(tx + 1, ty - 1) };
    if (pass === 'deco') {
      if (d.deco) paintDeco(g, d, n, x, y, tx, ty);
      return;
    }
    // 3D: 가구 모형 밑으로 보이는 곳은 둘레 바닥을 잇는다 (칸막이·의자 다리 사이)
    const under = !chairs && !d.walk && !STRUCTURE_TILES.has(d.id) ? [n.up, n.down, n.left, n.right].find((t) => t.walk) : undefined;
    paintFloor(g, under ?? d, n, x, y, tx, ty);
    if (d.id === 'crosswalk') paintCrosswalk(g, x, y, this.crossesX(tx, ty));
    else if (d.id === 'sidewalk' && [n.up, n.down, n.left, n.right].some((t) => t.id === 'crosswalk')) paintTactile(g, x, y);
    if (isSolid(d) && !under) {
      // 위쪽은 밝게, 아래쪽은 어둡게 → 살짝 서 있는 느낌
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(x, y, 1, 0.18);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(x, y + 0.82, 1, 0.18);
    }
    const area = m.areaAt(tx + 0.5, ty + 0.5);
    paintFloorLight(g, d, n, x, y, tx, ty, !!area && area.kind !== 'outdoor', chairs);
    if (d.id === 'road' && ty % 6 === 2 && tx % 4 < 2) {
      g.fillStyle = 'rgba(240,230,190,0.5)';
      g.fillRect(x, y + 0.45, 1, 0.08);
    }
  }

  /** 그날만 서는 노점: 줄무늬 천막 + 앞쪽 좌판 */
  private drawStalls(s: GameSession): void {
    const ctx = this.wctx;
    for (const st of s.day.stalls ?? []) {
      const [x, y, w, h] = st.rect;
      if (Math.abs(x - this.camera.x) > 45 || Math.abs(y - this.camera.y) > 35 || !this.visible({ x, y })) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x + 0.15, y + 0.25, w, h);
      // 좌판 (천막 아래로 살짝 보이는 앞단)
      ctx.fillStyle = '#c9a27e';
      ctx.fillRect(x + 0.1, y + h - 0.35, w - 0.2, 0.35);
      for (let i = 0; i < w * 2 - 1; i++) {
        ctx.fillStyle = ['#e05a5a', '#f2c94c', '#9fd38a', '#6fb3ff', '#f7f2e8'][(i * 7 + x) % 5]!;
        ctx.fillRect(x + 0.25 + i * 0.5, y + h - 0.28, 0.3, 0.2);
      }
      // 천막: 흰 줄과 색 줄이 번갈아
      const stripes = Math.max(2, Math.round(w * 2));
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 ? '#fbf5e6' : st.color;
        ctx.fillRect(x + (i * w) / stripes, y, w / stripes + 0.01, h - 0.4);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, y + h - 0.55, w, 0.15);
    }
  }

  private drawLabels(s: GameSession): void {
    const ctx = this.wctx;
    ctx.save();
    ctx.font = '600 0.55px system-ui, "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of this.cfg.world.labels) {
      const [x, y] = l.at;
      if (Math.abs(x - this.camera.x) > 40 || Math.abs(y - this.camera.y) > 30 || !this.visible({ x, y })) continue;
      const text = t(this.cfg.text, l.textKey);
      const w = ctx.measureText(text).width + 0.5;
      if (l.color) {
        // 가게 간판: 색 바탕 + 아랫단 그림자 + 테두리
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        roundRect(ctx, x - w / 2 - 0.15, y - 0.36, w + 0.3, 0.86, 0.12);
        ctx.fill();
        ctx.fillStyle = l.color;
        roundRect(ctx, x - w / 2 - 0.15, y - 0.44, w + 0.3, 0.86, 0.12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 0.04;
        ctx.stroke();
        ctx.fillStyle = '#fffaf0';
        ctx.fillText(text, x, y - 0.01);
        continue;
      }
      ctx.fillStyle = 'rgba(40,38,44,0.75)';
      roundRect(ctx, x - w / 2, y - 0.38, w, 0.76, 0.2);
      ctx.fill();
      ctx.fillStyle = '#f3ead8';
      ctx.fillText(text, x, y + 0.02);
    }
    void s;
    ctx.restore();
  }

  private drawInteractHints(s: GameSession, ps: PresentationState): void {
    const ctx = this.wctx;
    const p = s.player.pos;
    const range = this.cfg.presentation.fx.markerRange;
    const markers = new Set(s.objectives.visible().map((o) => o.def.marker).filter((m): m is string => !!m));
    for (const it of this.cfg.world.interactables) {
      const [x, y] = it.at;
      // 넓은 도시: 먼 것부터 거른다 (보이는지 따지는 건 그다음)
      if (Math.abs(x - this.camera.x) > 45 || Math.abs(y - this.camera.y) > 30) continue;
      if (!this.visible({ x, y })) continue;
      const d = Math.hypot(x - p.x, y - p.y);
      if (markers.has(it.id)) {
        this.drawBeacon(x, y, ps.time);
        continue;
      }
      if (d > range) continue;
      // 일반 상호작용: 어두운 테두리 + 밝은 고리. 가까울수록 진하다
      const a = 0.35 + Math.max(0, 1 - d / range) * 0.6;
      ctx.lineWidth = 0.1;
      ctx.strokeStyle = `rgba(25, 22, 30, ${a * 0.6})`;
      ctx.beginPath();
      ctx.arc(x, y, 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = `rgba(255, 250, 230, ${a})`;
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 250, 230, ${a})`;
      ctx.beginPath();
      ctx.arc(x, y, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const portal of this.cfg.world.portals) {
      const [x, y] = portal.at;
      if (Math.hypot(x - p.x, y - p.y) > range + 2 || !this.visible({ x, y })) continue;
      const k = 0.4 + 0.06 * Math.sin(ps.time * 3);
      ctx.lineWidth = 0.12;
      ctx.strokeStyle = 'rgba(25, 22, 30, 0.45)';
      ctx.beginPath();
      ctx.arc(x, y, k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 0.06;
      ctx.strokeStyle = 'rgba(160, 210, 255, 0.9)';
      ctx.stroke();
    }
  }

  /** 목표 지점: 퍼지는 고리 + 위에서 통통 튀는 화살표 (어두운 테두리로 밝은 바닥에서도 보이게) */
  private drawBeacon(x: number, y: number, time: number): void {
    const ctx = this.wctx;
    for (let i = 0; i < 2; i++) {
      const k = (time * 0.8 + i * 0.5) % 1;
      ctx.strokeStyle = `rgba(255, 200, 60, ${(1 - k) * 0.85})`;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.arc(x, y, 0.3 + k * 0.9, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(25, 22, 30, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y, 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffcf4a';
    ctx.beginPath();
    ctx.arc(x, y, 0.18, 0, Math.PI * 2);
    ctx.fill();
    // 3D에서는 떠 있는 화살표를 장면이 따로 세운다
    if (this.v3d) return;
    const by = y - 1.05 - Math.abs(Math.sin(time * 3)) * 0.3;
    ctx.beginPath();
    ctx.moveTo(x - 0.32, by - 0.32);
    ctx.lineTo(x + 0.32, by - 0.32);
    ctx.lineTo(x, by + 0.12);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = 'rgba(25, 22, 30, 0.7)';
    ctx.stroke();
    ctx.fillStyle = '#ffcf4a';
    ctx.fill();
  }

  /** NPC 시야: 벽에 가려지는 만큼 잘라 그린다. 평소 노랑 → 알아챔 주황 → 추적 빨강 */
  private drawViewCones(s: GameSession, ps: PresentationState): void {
    const ctx = this.wctx;
    const fx = this.cfg.presentation.fx;
    const p = s.player.pos;
    for (const n of s.activeNpcs()) {
      const prof = n.profile;
      if (!prof.approaches || n.state === 'dialogue' || n.state === 'seated') continue;
      if (Math.hypot(n.pos.x - p.x, n.pos.y - p.y) > prof.viewDistance + 8 || !this.visible(n.pos)) continue;
      const half = (prof.viewHalfAngleDeg * Math.PI) / 180;
      const r = prof.viewDistance;
      const poly = this.sightPolygon(n.pos, n.facing, half, r);
      const heat = n.pursuing ? 1 : Math.min(1, n.notice);
      const rgb = heat >= 1 ? '235, 70, 60' : heat > 0.15 ? '245, 140, 50' : '250, 200, 70';
      const seen = n.percept.inView;
      const a = fx.viewConeAlpha * (0.7 + heat * 0.6) * (seen ? 1 + 0.25 * Math.sin(ps.time * 8) : 1);
      const g = ctx.createRadialGradient(n.pos.x, n.pos.y, 0.3, n.pos.x, n.pos.y, r);
      g.addColorStop(0, `rgba(${rgb}, ${Math.min(0.6, a)})`);
      g.addColorStop(0.7, `rgba(${rgb}, ${Math.min(0.6, a * 0.75)})`);
      g.addColorStop(1, `rgba(${rgb}, ${Math.min(0.6, a * 0.45)})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(n.pos.x, n.pos.y);
      for (const q of poly) ctx.lineTo(q.x, q.y);
      ctx.closePath();
      ctx.fill();
      // 테두리: 어두운 바탕선 + 색 점선 → 밝은 바닥에서도 보인다
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(30, 20, 20, ${fx.viewConeEdgeAlpha * 0.45})`;
      ctx.lineWidth = 0.09;
      ctx.stroke();
      ctx.strokeStyle = `rgba(${rgb}, ${fx.viewConeEdgeAlpha})`;
      ctx.lineWidth = 0.05;
      ctx.setLineDash([0.25, 0.15]);
      ctx.lineDashOffset = -ps.time * (0.4 + heat);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** 시선 레이를 부채꼴로 쏘아 벽(sight 타일)에서 멈춘 끝점들 */
  private sightPolygon(o: Vec2, facing: number, half: number, range: number): Vec2[] {
    const rays = Math.max(12, Math.round((half * 2 * range) / 0.6));
    const pts: Vec2[] = [];
    for (let i = 0; i <= rays; i++) {
      const ang = facing - half + (i / rays) * half * 2;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      let d = 0;
      while (d < range) {
        const nd = Math.min(range, d + 0.2);
        if (this.map.blocksSight(Math.floor(o.x + dx * nd), Math.floor(o.y + dy * nd))) break;
        d = nd;
      }
      pts.push({ x: o.x + dx * d, y: o.y + dy * d });
    }
    return pts;
  }

  /** 은신 지점(파랑)·세이프 존(초록): 가까이 가면 테두리와 이름표 */
  private drawZones(s: GameSession, ps: PresentationState): void {
    const ctx = this.wctx;
    const range = this.cfg.presentation.fx.zoneRange;
    const p = s.player.pos;
    const draw = (rect: Rect, rgb: string, label: string, active: boolean) => {
      const [x, y, w, h] = rect;
      const d = Math.hypot(x + w / 2 - p.x, y + h / 2 - p.y);
      if (d > range || !this.visible({ x: x + w / 2, y: y + h / 2 })) return;
      const near = Math.max(0, 1 - d / range);
      ctx.fillStyle = `rgba(${rgb}, ${active ? 0.28 : 0.1 + near * 0.12})`;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = `rgba(${rgb}, ${0.45 + near * 0.45})`;
      ctx.lineWidth = 0.07;
      ctx.setLineDash([0.3, 0.2]);
      ctx.lineDashOffset = -ps.time * 0.3;
      ctx.strokeRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
      ctx.setLineDash([]);
      if (near > 0.3) {
        ctx.font = '700 0.42px system-ui, "Malgun Gothic", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(label).width + 0.3;
        ctx.fillStyle = `rgba(20, 24, 32, ${0.7 * near})`;
        roundRect(ctx, x + w / 2 - tw / 2, y - 0.5, tw, 0.5, 0.15);
        ctx.fill();
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, near * 1.4)})`;
        ctx.fillText(label, x + w / 2, y - 0.24);
      }
    };
    const hideLabel = t(this.cfg.text, 'hud.hideSpot');
    const safeLabel = t(this.cfg.text, 'hud.safe');
    for (const h of this.cfg.world.hides) draw(h.rect, '110, 170, 255', hideLabel, s.player.hidden && inRect(h.rect, p.x, p.y));
    for (const sf of this.cfg.world.safes) draw(sf.rect, '120, 210, 140', safeLabel, s.player.lockedSafe !== null && inRect(sf.rect, p.x, p.y));
  }

  private drawCrowd(s: GameSession, ps: PresentationState): void {
    const ctx = this.wctx;
    const v = this.camera.visibleTiles(3);
    for (const a of s.crowd.agents) {
      if (!a.active || a.pos.x < v.x0 || a.pos.x > v.x1 || a.pos.y < v.y0 || a.pos.y > v.y1 || !this.visible(a.pos)) continue;
      const r = a.large ? 0.42 : 0.3;
      const bob = Math.sin(a.phase) * 0.03;
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.beginPath();
      ctx.ellipse(a.pos.x, a.pos.y + 0.18, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      const look = this.crowdLook(s, ps, a);
      const facing = this.turned(`c${a.id}`, Math.atan2(a.dir.y, a.dir.x));
      drawPerson(ctx, a.pos.x, a.pos.y, look, { r: r * this.peopleScale, facing, walkPhase: a.phase, walking: true, bob, faceless: ps.danger > 0.3, time: ps.time, seed: a.id, headTurn: Math.sin(ps.time * 0.5 + a.id) * 0.25 });
    }
  }

  /** 행인 생김새: 피곤할수록 얼굴 없는 회색 덩어리처럼 보인다. 비 오는 날 바깥 행인은 대부분 우산을 쓴다 */
  private crowdLook(s: GameSession, ps: PresentationState, a: GameSession['crowd']['agents'][number]): Look {
    const grey = Math.min(1, ps.tired * 0.6 + ps.danger * 0.4);
    const sat = Math.round(30 * (1 - grey));
    let base = lookFor(`crowd${a.id}`, '#000000');
    if (s.raining && a.id % 5 !== 0 && this.outdoorAt(a.pos)) base = { ...base, accessory: 'umbrella', accent: UMBRELLAS[a.id % UMBRELLAS.length]! };
    return grey > 0.5
      ? { ...base, top: hslHex(a.hue, sat, 52 - ps.danger * 12), skin: hslHex(a.hue, 6, 70 - ps.danger * 10), hair: hslHex(a.hue, 6, 34), accessory: base.accessory === 'umbrella' ? 'umbrella' : 'none' }
      : { ...base, top: hslHex(a.hue, sat, 52 - ps.danger * 12) };
  }

  private drawNpc(s: GameSession, n: Npc, ps: PresentationState): void {
    const ctx = this.wctx;
    const { x, y } = n.pos;
    const r = n.radius;
    if (n.type === 'pet') {
      this.drawCat(n, ps);
      return;
    }
    if (n.type === 'ally') {
      // 내 사람: 노란 오라
      const g = ctx.createRadialGradient(x, y, 0.2, x, y, 2.4);
      g.addColorStop(0, `rgba(255, 214, 90, ${0.35 + 0.08 * Math.sin(ps.time * 2)})`);
      g.addColorStop(1, 'rgba(255, 214, 90, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const walking = n.speed > 0.1;
    const phase = ps.time * 9 + (hashOf(n.id) % 100);
    const bob = walking ? Math.sin(phase * 2) * 0.03 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y + 0.2, r * 1.05, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    const fx = Math.cos(n.facing);
    const fy = Math.sin(n.facing);
    // 손 내밀기(전단지·시식)·손 흔들기
    const reach = n.gesture === 'reach' ? 0.45 : n.gesture === 'wave' ? 0.25 + 0.1 * Math.sin(ps.time * 10) : 0;
    let look = this.lookOf(n);
    if (s.raining && this.outdoorAt(n.pos)) look = { ...look, accessory: 'umbrella', accent: UMBRELLAS[hashOf(n.id) % UMBRELLAS.length]! };
    const seed = hashOf(n.id) % 100;
    const facing = this.turned(n.id, n.facing);
    // 고개: 알아챘으면 나를 향해, 한가하면 가끔 두리번
    const toMe = Math.atan2(s.player.pos.y - y, s.player.pos.x - x) - facing;
    const wrapped = Math.atan2(Math.sin(toMe), Math.cos(toMe));
    const headTurn = n.notice > 0.3 && n.state !== 'dialogue' ? Math.max(-1.1, Math.min(1.1, wrapped)) : walking ? 0 : Math.sin(ps.time * 0.35 + seed) * 0.6 * Math.max(0, Math.sin(ps.time * 0.13 + seed * 0.7));
    // 다가오는 사람은 심리적으로 살짝 커 보인다
    const loom = n.profile.approaches && n.type !== 'ally' && n.state !== 'dialogue' ? 1 + 0.07 * Math.min(1, n.notice) : 1;
    // 눈인사 지나치기 타이밍: 금빛 고리
    if (s.justPassTargetId === n.id) {
      const k = 0.5 + 0.5 * Math.sin(ps.time * 10);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 214, 90, ${0.65 + 0.35 * k})`;
      ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.1 + k * 0.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    drawPerson(ctx, x, y, look, {
      r: r * this.peopleScale * loom,
      facing,
      walkPhase: phase,
      walking,
      running: n.speed > 2.4,
      bob,
      reach,
      time: ps.time,
      seed,
      headTurn,
      talk: n.state === 'dialogue' ? 1 : 0,
      laugh: n.gesture === 'laugh' ? 1 : 0,
      seated: n.state === 'seated',
    });
    if (n.gesture === 'reach') {
      const hx = x - fy * r * 0.98 + fx * (reach + r * 0.28 + 0.12);
      const hy = y + fx * r * 0.98 + fy * (reach + r * 0.28 + 0.12) + bob;
      ctx.fillStyle = '#fffbe8';
      ctx.fillRect(hx - 0.12, hy - 0.16, 0.24, 0.32);
    }
    // 알아챔 표시 (물음표 → 느낌표). 수치 대신 모양으로
    if (n.notice > 0.15 && n.type !== 'ally' && n.state !== 'dialogue' && n.state !== 'seated') {
      const full = n.pursuing;
      ctx.save();
      ctx.font = `700 ${full ? 0.62 : 0.5}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillStyle = full ? '#ff8a6a' : `rgba(255, 240, 210, ${0.4 + n.notice * 0.6})`;
      ctx.fillText(full ? '!' : '?', x, y - r - 0.35 + bob);
      ctx.restore();
    }
    if (s.justPassTargetId === n.id) {
      ctx.save();
      ctx.font = '700 0.42px system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe285';
      ctx.fillText('[G] ✨', x, y - r - 0.95 + Math.sin(ps.time * 8) * 0.06);
      ctx.restore();
    } else if ((n.state === 'notice' || n.state === 'approach') && n.type !== 'ally' && n.notice > 0.35) {
      const wKey = `npc.whisper.${(hashOf(n.id) % 3) + 1}`;
      const wx = x + Math.sin(ps.time * 1.4 + seed) * 0.16;
      const wy = y - r - 0.85 - ((ps.time * 0.35 + seed) % 0.4);
      ctx.save();
      ctx.font = '600 0.34px system-ui, "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(255, 224, 196, ${Math.min(0.7, (n.notice - 0.3) * 0.9)})`;
      ctx.fillText(t(this.cfg.text, wKey), wx, wy);
      ctx.restore();
    }
    void s;
  }

  /** 실제 방향을 따라 부드럽게 도는 '보이는 방향' */
  private turned(id: string, target: number): number {
    const prev = this.facings.get(id);
    const next = prev === undefined ? target : lerpAngle(prev, target, Math.min(1, this.frameDt * 12));
    this.facings.set(id, next);
    return next;
  }

  private lookOf(n: Npc): Look {
    let look = this.looks.get(n.id);
    if (!look) {
      const named: Accessory[] = ['none', 'none', 'bag', 'glasses', 'phone', 'backpack'];
      look = lookFor(n.id, n.profile.color, n.profile.look, named);
      this.looks.set(n.id, look);
    }
    return look;
  }

  private drawCat(n: Npc, ps: PresentationState): void {
    const ctx = this.wctx;
    const { x, y } = n.pos;
    const fx = Math.cos(n.facing);
    const fy = Math.sin(n.facing);
    ctx.fillStyle = n.profile.color;
    ctx.beginPath();
    ctx.ellipse(x, y, 0.3, 0.2, n.facing, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + fx * 0.27, y + fy * 0.27, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = n.profile.color;
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.moveTo(x - fx * 0.28, y - fy * 0.28);
    ctx.quadraticCurveTo(x - fx * 0.5 + Math.sin(ps.time * 3) * 0.15, y - fy * 0.5, x - fx * 0.55, y - fy * 0.55 - 0.15);
    ctx.stroke();
  }

  /** 혼자만의 틈: 플레이어를 감싸는 따뜻한 진행 고리. 누가 보고 있으면 회색으로 멈춘다 */
  private drawItemBreak(s: GameSession, ps: PresentationState): void {
    const b = s.itemBreak;
    if (!b) return;
    const ctx = this.wctx;
    const { x, y } = s.player.pos;
    const k = Math.min(1, b.time / b.dur);
    const r = 0.62 + (b.paused ? 0 : Math.sin(ps.time * 2) * 0.02);
    ctx.lineWidth = 0.07;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = b.paused ? 'rgba(170,170,180,0.7)' : 'rgba(255, 196, 120, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'butt';
    if (!b.paused) {
      const g = ctx.createRadialGradient(x, y, 0.2, x, y, 1.1);
      g.addColorStop(0, 'rgba(255, 200, 130, 0.12)');
      g.addColorStop(1, 'rgba(255, 200, 130, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    }
  }

  private drawPlayer(s: GameSession, ps: PresentationState, st: Settings): void {
    const ctx = this.wctx;
    const p = s.player;
    if (s.mode.kind === 'travel' || s.mode.kind === 'metro' || (s.mode.kind === 'bus' && s.mode.phase === 'riding')) return;
    const { x, y } = p.pos;
    const r = this.cfg.player.radius;
    // 번아웃: 주저앉는다
    const sink = ps.burnoutTime >= 0 ? Math.min(1, ps.burnoutTime / 1.5) : 0;
    const bob = p.moving ? Math.sin(p.walkPhase) * 0.035 : 0;
    // 개인 공간 버블
    ctx.strokeStyle = `rgba(255,255,255,${0.08 + ps.stress * 0.12})`;
    ctx.lineWidth = 0.04;
    ctx.setLineDash([0.12, 0.12]);
    ctx.beginPath();
    ctx.arc(x, y, this.cfg.balance.personalSpace.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // 군중 방패(슬립스트림): 등 뒤의 청록색 보호 호
    if (s.slipstreaming) {
      ctx.strokeStyle = 'rgba(110, 225, 210, 0.72)';
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.95, p.facing + Math.PI * 0.55, p.facing + Math.PI * 1.45);
      ctx.stroke();
    }
    // 환경 위장: 옅은 점선 고리
    if (s.blending) {
      ctx.strokeStyle = 'rgba(220, 232, 245, 0.6)';
      ctx.lineWidth = 0.06;
      ctx.setLineDash([0.16, 0.12]);
      ctx.beginPath();
      ctx.arc(x, y, r * 1.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // 비 오는 날 걸을 때 발밑 물결 파문
    if (s.raining && p.moving && this.outdoorAt(p.pos)) {
      const k = (ps.time * 2.2) % 1;
      ctx.strokeStyle = `rgba(210, 230, 255, ${(1 - k) * 0.5})`;
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.ellipse(x, y + 0.14, r * (0.6 + k * 1.4), r * (0.35 + k * 0.8), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(x, y + 0.2, r * 1.1 * (1 + sink * 0.4), r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    const scale = 1 - sink * 0.25;
    ctx.save();
    ctx.translate(x, y + bob + sink * 0.12);
    // 흐물흐물: 옆으로 퍼지며 꺼지고, 잠깐 출렁인다
    const wobble = sink * (1 - sink * 0.6) * 0.08 * Math.sin(ps.burnoutTime * 9);
    ctx.scale(scale * (1 + sink * 0.35 + wobble), scale * (1 - sink * 0.35 - wobble));
    // 홍조만큼 얼굴이 붉어진다. 긴장하면 움츠리고, 진땀이 나면 떨린다
    const fl = ps.flush;
    const skin = `#${[240 + fl * 10, 218 - fl * 70, 196 - fl * 70].map((v) => Math.round(Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
    const hoodie = s.player.hidden ? '#567a8f' : '#6c8fb2';
    // 공유 자전거: 몸 아래에 자전거 (진행 방향으로)
    if (s.player.biking) {
      ctx.save();
      ctx.scale(1.9, 1.9);
      drawProp(ctx, 'bike', 0, 0, p.facing, 0, ps.time);
      ctx.restore();
    }
    drawPerson(ctx, 0, 0, PLAYER_LOOK_BASE(hoodie, skin), {
      r: r * this.peopleScale,
      facing: this.turned('player', p.facing),
      walkPhase: p.walkPhase,
      walking: p.moving && ps.cover < 0.3,
      running: p.running && p.moving,
      time: ps.time,
      seed: 7,
      blush: fl,
      eyesClosed: ps.eyes > 0.5,
      mask: p.mask,
      earphones: p.earphones,
      coverFace: ps.cover > 0.3,
      phoneHold: s.fakeCallLeft > 0 ? 1 : ps.phone,
      hunch: Math.min(1, ps.stress * 0.9 + ps.danger * 0.4),
      tremble: st.shake ? ps.sweat : 0,
      faceless: false,
      breakKind: s.breakKind,
    });
    // 통화하는 척: 귀 옆에서 퍼지는 얇은 전파 호
    if (s.fakeCallLeft > 0) {
      for (let i = 0; i < 2; i++) {
        const k = (ps.time * 1.8 + i * 0.5) % 1;
        ctx.strokeStyle = `rgba(140, 210, 255, ${(1 - k) * 0.75})`;
        ctx.lineWidth = 0.045;
        ctx.beginPath();
        ctx.arc(r * 0.3, -r * 0.45, 0.2 + k * 0.5, -Math.PI * 0.7, Math.PI * 0.1);
        ctx.stroke();
      }
    }
    // 우산 (내 표정이 보이도록 반투명)
    if (s.raining && p.inventory.gear.includes('umbrella') && this.outdoorAt(p.pos)) drawUmbrella(ctx, 0, 0, r, p.facing, '#3b6fb6', 0.78);
    // 진땀
    if (ps.sweat > 0.3) {
      ctx.fillStyle = 'rgba(170, 215, 255, 0.85)';
      const k = (ps.time * 1.5) % 1;
      ctx.beginPath();
      ctx.arc(r * 0.7, -r * 0.5 + k * 0.4, 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ───────────────────────── 3D 시제품 ─────────────────────────

  /** 3D 장면이 그려질 준비가 됐는지 (2D·2.5D면 늘 참). 타이틀을 밝히기 전에 기다린다 */
  get ready(): boolean {
    return !this.scene3dLoading || this.three3d !== null;
  }

  /** 디버그: 3D 장면의 그리기 호출·청크 수 (2D면 null) */
  stats3d(): { calls: number; triangles: number; chunks: number; cars: number; layer: string } | null {
    return this.v3d && this.scene3d ? { ...this.scene3d.stats(), layer: this.scene3d.layer.id } : null;
  }

  /** 3D 장면이 준비됐는지. 처음이면 Three.js를 불러오기 시작한다 (그동안 false). 장면은 층마다 하나씩 두고 다시 쓴다 */
  private ensureScene3d(): boolean {
    const layer = this.layer!;
    const mod = this.three3d;
    if (!mod) {
      if (!this.scene3dLoading) {
        this.scene3dLoading = true;
        void import('./three/Scene3D').then((m) => {
          this.three3d = m;
        });
      }
      return false;
    }
    let scene = this.scenes3d.get(layer.id);
    if (!scene) {
      // 바닥 청크는 그 층 기준으로 (청크를 만드는 사이 다른 층으로 갔을 수도 있다)
      const floor = (cx: number, cy: number) => {
        const prev = this.layer;
        this.layer = layer;
        const c = this.chunk(cx, cy, true);
        this.layer = prev;
        return c;
      };
      const inLayer = (x: number, y: number) => inRect(layer.rect, x, y);
      const extras: Scene3DExtras = {
        roofs: layer.id === 'ground' ? this.roofs.list() : [],
        labels: this.cfg.world.labels.filter((l) => inLayer(l.at[0], l.at[1])).map((l) => ({ x: l.at[0], y: l.at[1], text: t(this.cfg.text, l.textKey), color: l.color })),
        lamps: (this.cfg.world.props ?? []).filter((p) => p.kind === 'lamp' && inLayer(p.at[0], p.at[1])).map((p) => ({ x: p.at[0], y: p.at[1] })),
      };
      scene = new mod.Scene3D(this.cfg, this.map, layer, floor, CHUNK, extras);
      scene.setQuality(this.quality);
      scene.resize(this.camera.viewW, this.camera.viewH, this.dpr);
      this.scenes3d.set(layer.id, scene);
    }
    this.scene3d = scene;
    return true;
  }

  private drawWorld3d(s: GameSession, ps: PresentationState, st: Settings, dt: number): void {
    const scene = this.scene3d!;
    const cam = this.camera;
    this.frameDt = dt;
    const cfg = this.cfg.presentation;
    const closeIn = Math.min(1, cfg.fx.wallCloseIn * (ps.danger + ps.critical * 0.6) * st.distortion * 2.5);

    const onGround = this.layer!.id === 'ground';
    const night = onGround ? this.nightLevel(s) : 0;
    const rainHere = s.raining && onGround;
    this.roofs.update(dt, s.player.pos);

    // 바닥 표시(구역·상호작용·목표·시야 콘·시선 선·소리 파동·개인 공간·좌판·소품·입자)를 2D 그대로 그려 바닥에 덮는다
    scene.placeOverlay({ x: cam.x, y: cam.y });
    const o = scene.overlay.getContext('2d')!;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, scene.overlay.width, scene.overlay.height);
    const k = scene.overlayScale;
    const [ox, oy, ow, oh] = scene.overlayRect;
    o.setTransform(k, 0, 0, k, -ox * k, -oy * k);
    const worldCtx = this.wctx;
    this.wctx = o;
    try {
      this.drawProps(night, ps.time);
      if (rainHere) this.drawPuddles(ps.time);
      const p = s.player.pos;
      if (!this.cinematic) {
        this.drawZones(s, ps);
        this.drawInteractHints(s, ps);
        this.drawQuietSpots(s, ps.time);
        this.drawViewCones(s, ps);
        this.drawGaze(s, ps);
        this.updateRings(s, ps, st, dt);
      }
      o.strokeStyle = `rgba(255,255,255,${0.12 + ps.stress * 0.15})`;
      o.lineWidth = 0.05;
      o.setLineDash([0.14, 0.12]);
      o.beginPath();
      if (!this.cinematic) o.arc(p.x, p.y, this.cfg.balance.personalSpace.radius, 0, Math.PI * 2);
      o.stroke();
      o.setLineDash([]);
      const view: Rect = [ox, oy, ow, oh];
      const others = s.crowd.agents.filter((a) => a.active).map((a) => a.pos);
      this.pigeons.update(dt, s.player.pos, s.player.running, others);
      if (onGround) this.pigeons.draw(o, view, ps.time, false);
      this.updateParticles(s, ps, dt, view, night, rainHere);
      this.particles.draw(o, ps.time);
      this.drawItemBreak(s, ps);
    } finally {
      this.wctx = worldCtx;
    }

    // 사람들 (행인 포함)
    const H = cfg.view3d!.personHeight;
    const people: Person3DInput[] = [];
    for (const n of s.activeNpcs()) {
      if (!this.visible(n.pos) || Math.abs(n.pos.x - cam.x) > 40 || Math.abs(n.pos.y - cam.y) > 30) continue;
      let look = n.type === 'pet' ? { ...this.lookOf(n), top: n.profile.color } : this.lookOf(n);
      if (s.raining && n.type !== 'pet' && this.outdoorAt(n.pos)) look = { ...look, accessory: 'umbrella', accent: UMBRELLAS[hashOf(n.id) % UMBRELLAS.length]! };
      people.push({
        id: n.id,
        x: n.pos.x,
        y: n.pos.y,
        facing: this.turned(n.id, n.facing),
        look,
        walking: n.speed > 0.1,
        walkPhase: ps.time * 9 + (hashOf(n.id) % 100),
        height: H * (0.94 + (hashOf(n.id) % 10) * 0.012),
        kind: n.type === 'pet' ? 'cat' : 'person',
        seated: n.state === 'seated',
        ally: n.type === 'ally',
        running: n.speed > 2.6,
        looming: n.profile.approaches && n.type !== 'ally' && n.state !== 'dialogue' ? Math.min(1, n.notice) : 0,
        // 나를 알아챈 사람은 고개를 나에게 (대화 중엔 몸이 이미 나를 본다)
        headTurn: n.notice > 0.3 && n.state !== 'dialogue' ? headToward(n.pos, n.facing, s.player.pos) : undefined,
        gesture: n.state === 'dialogue' && n.gesture === 'none' ? 'laugh' : n.gesture,
      });
    }
    for (const a of s.crowd.agents) {
      if (!a.active || !this.visible(a.pos) || Math.abs(a.pos.x - cam.x) > 34 || Math.abs(a.pos.y - cam.y) > 26) continue;
      people.push({
        id: `c${a.id}`,
        x: a.pos.x,
        y: a.pos.y,
        facing: this.turned(`c${a.id}`, Math.atan2(a.dir.y, a.dir.x)),
        look: this.crowdLook(s, ps, a),
        walking: true,
        walkPhase: a.phase,
        height: H * (a.large ? 1.08 : 0.92 + (a.id % 10) * 0.014),
        kind: 'person',
        crowd: true,
        faceless: ps.danger > 0.3,
      });
    }
    const pl = s.player;
    const m = s.mode;
    const hidePlayer = (this.cinematic && !this.cinematic.hero) || m.kind === 'travel' || m.kind === 'metro' || (m.kind === 'bus' && m.phase === 'riding');
    if (!hidePlayer) {
      let look = PLAYER_LOOK_BASE(pl.hidden ? '#567a8f' : '#6c8fb2', '#f0dac4');
      if (s.raining && this.outdoorAt(pl.pos) && !pl.biking) look = { ...look, accessory: 'umbrella', accent: '#3b6fb6' };
      people.push({
        id: 'player',
        x: pl.pos.x,
        y: pl.pos.y,
        facing: this.turned('player', pl.facing),
        look,
        walking: pl.moving && ps.cover < 0.3,
        walkPhase: pl.walkPhase,
        height: H,
        kind: 'person',
        blush: ps.flush,
        sink: ps.burnoutTime >= 0 ? Math.min(1, ps.burnoutTime / 1.5) : 0,
        phone: ps.phone > 0.4 || s.fakeCallLeft > 0,
        bike: pl.biking,
        running: pl.running,
        tension: Math.min(1, ps.stress),
        tired: Math.min(1, ps.tired * 0.6 + ps.danger * 0.6 + ps.critical * 0.4),
        tremble: ps.sweat,
        relax: ps.sanctuary,
        breakKind: s.breakKind,
      });
    }
    const buses: Bus3D[] = onGround
      ? s.busesOnRoad().filter((b) => Math.abs(b.x - cam.x) < 50 && Math.abs(b.y - cam.y) < 35).map((b) => ({ key: `${b.dir}:${b.depart}`, x: b.x, y: b.y, dir: b.dir, stopped: b.stopped }))
      : [];
    const markers = new Set(s.objectives.visible().map((ob) => ob.def.marker).filter((id): id is string => !!id));
    const beacons = this.cfg.world.interactables
      .filter((it) => !this.cinematic && markers.has(it.id) && this.visible({ x: it.at[0], y: it.at[1] }) && Math.abs(it.at[0] - cam.x) < 45 && Math.abs(it.at[1] - cam.y) < 32)
      .map((it) => ({ x: it.at[0], y: it.at[1] }));
    const indoor = !onGround || !this.outdoorAt(pl.pos);
    // 선택적 색채(Selective Color): 내 안식처가 되는 사람·고양이·조용한 곳은 색을 남긴다
    const selectivePoints: Vec2[] = [];
    if (!hidePlayer) selectivePoints.push({ x: pl.pos.x, y: pl.pos.y });
    let nearAlly: Vec2 | null = null;
    let nearAllyD = 20;
    for (const n of s.activeNpcs()) {
      if ((n.type !== 'ally' && n.type !== 'pet') || !this.visible(n.pos)) continue;
      const d = Math.hypot(n.pos.x - pl.pos.x, n.pos.y - pl.pos.y);
      if (d < nearAllyD) {
        nearAllyD = d;
        nearAlly = { x: n.pos.x, y: n.pos.y };
      }
    }
    if (nearAlly) selectivePoints.push(nearAlly);
    let nearSpot: Vec2 | null = null;
    let nearSpotD = 20;
    for (const q of this.cfg.quietSpots.spots) {
      if (!s.quietFound.has(q.id)) continue;
      const d = Math.hypot(q.at[0] - pl.pos.x, q.at[1] - pl.pos.y);
      if (d < nearSpotD) {
        nearSpotD = d;
        nearSpot = { x: q.at[0], y: q.at[1] };
      }
    }
    if (nearSpot) selectivePoints.push(nearSpot);
    scene.render({
      target: { x: cam.x, y: cam.y },
      zoom: this.zoom3d,
      closeIn,
      people,
      focus: hidePlayer ? null : pl.pos,
      time: ps.time,
      night,
      indoor,
      buses,
      beacons,
      dt,
      minutes: s.clock.minutes,
      raining: rainHere,
      sanctuary: ps.sanctuary,
      tired: ps.tired,
      danger: ps.danger,
      critical: ps.critical,
      migraine: ps.migraine,
      distortion: st.distortion,
      chromatic: st.chromatic,
      softGlow: st.softGlow,
      flash: st.flash,
      selectivePoints,
      stalls: s.day.stalls ?? [],
    });

    // 3D 장면을 월드 캔버스로 (흔들림만 더한다). 이후 합성·심리 오버레이는 2D와 같다
    const ctx = this.wctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.cfg.tiles[0]!.color;
    ctx.fillRect(0, 0, this.world.width, this.world.height);
    ctx.drawImage(scene.canvas, cam.shakeX * this.dpr, cam.shakeY * this.dpr, this.world.width, this.world.height);
    // 시간대 빛깔·빗줄기는 화면 공간에 (실내에 들어서면 비는 그친다)
    this.drawTimeTint(s, dt, [0, 0, this.world.width, this.world.height]);
    if (rainHere && !indoor) this.drawRain(ps.time, false);
  }

  // ───────────────────────── 2.5D 시제품 ─────────────────────────

  /** 이 칸을 세워 그릴 높이 (칸). 0이면 바닥 */
  private height25(tx: number, ty: number): number {
    const v = this.cfg.presentation.view25d;
    if (!v) return 0;
    return v.heights[this.map.def(tx, ty).id] ?? 0;
  }

  /**
   * 벽·가구와 사람을 '바닥에 닿는 아래쪽 y' 순서로 그린다 (앞에 있는 것이 뒤를 가린다).
   * 사람을 가리는 벽은 반투명하게. Danger 이하에서는 벽이 높아지고 어두워진다 (천장이 낮아지는 감각 대신 벽이 솟는다)
   */
  private drawSorted25(s: GameSession, ps: PresentationState, st: Settings, closeIn: number, v: { x0: number; y0: number; x1: number; y1: number }): void {
    const ctx = this.wctx;
    const cfg = this.cfg.presentation.view25d!;
    const m = this.map;
    const grow = 1 + cfg.dangerGrow * Math.min(1, closeIn * 2.5) * (1 + 0.06 * Math.sin(ps.time * 2));
    const dim = Math.min(1, closeIn * 2.5);
    const H = cfg.personHeight;
    const people: Vec2[] = [s.player.pos, ...s.activeNpcs().filter((n) => this.visible(n.pos)).map((n) => n.pos)];
    const heightOf = (tx: number, ty: number) => {
      const h = this.height25(tx, ty);
      return h > 0 && m.def(tx, ty).tall ? h * grow : h;
    };
    const items: Drawable[] = [];
    // 아래쪽 칸의 벽도 위로 솟아 화면에 들어오므로 아래로 몇 줄 더 본다
    for (let ty = Math.max(0, v.y0); ty <= Math.min(m.height - 1, v.y1 + 3); ty++) {
      for (let tx = Math.max(0, v.x0); tx <= Math.min(m.width - 1, v.x1); tx++) {
        if (!inRect(this.layer!.rect, tx, ty)) continue;
        const h = heightOf(tx, ty);
        if (h <= 0) continue;
        const d = m.def(tx, ty);
        const hBelow = inRect(this.layer!.rect, tx, ty + 1) ? heightOf(tx, ty + 1) : 0;
        const covers = people.some((p) => ty + 1 > p.y && tx < p.x + 0.35 && tx + 1 > p.x - 0.35 && ty - h < p.y && ty + 1 > p.y - H);
        const n = { up: m.def(tx, ty - 1), down: m.def(tx, ty + 1), left: m.def(tx - 1, ty), right: m.def(tx + 1, ty), upLeft: m.def(tx - 1, ty - 1), upRight: m.def(tx + 1, ty - 1) };
        items.push({ base: ty + 1, draw: () => drawBlock(ctx, d, n, tx, ty, h, hBelow, covers ? cfg.fadeAlpha : 1, d.tall ? dim : 0) });
      }
    }
    for (const n of s.activeNpcs()) if (this.visible(n.pos)) items.push({ base: n.pos.y, draw: () => this.drawNpc25(s, n, ps, H) });
    const hidePlayer = s.mode.kind === 'travel' || s.mode.kind === 'metro' || (s.mode.kind === 'bus' && s.mode.phase === 'riding');
    if (!hidePlayer) items.push({ base: s.player.pos.y + 0.001, draw: () => this.drawPlayer25(s, ps, st, H) });
    items.sort((a, b) => a.base - b.base);
    for (const it of items) it.draw();
  }

  private drawNpc25(s: GameSession, n: Npc, ps: PresentationState, H: number): void {
    const ctx = this.wctx;
    const { x, y } = n.pos;
    if (n.type === 'pet') {
      drawCatStanding(ctx, x, y, this.turned(n.id, n.facing), n.profile.color, ps.time);
      return;
    }
    if (n.type === 'ally') {
      const g = ctx.createRadialGradient(x, y - H * 0.5, 0.2, x, y - H * 0.5, 2.2);
      g.addColorStop(0, `rgba(255, 214, 90, ${0.3 + 0.08 * Math.sin(ps.time * 2)})`);
      g.addColorStop(1, 'rgba(255, 214, 90, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 2.2, y - H * 0.5 - 2.2, 4.4, 4.4);
    }
    const walking = n.speed > 0.1;
    const seed = hashOf(n.id) % 100;
    const facing = this.turned(n.id, n.facing);
    const toMe = Math.atan2(s.player.pos.y - y, s.player.pos.x - x) - facing;
    const wrapped = Math.atan2(Math.sin(toMe), Math.cos(toMe));
    drawStanding(ctx, x, y, this.lookOf(n), {
      height: H * (0.94 + (seed % 10) * 0.012),
      facing,
      walkPhase: ps.time * 9 + seed,
      walking,
      running: n.speed > 2.4,
      time: ps.time,
      seed,
      reach: n.gesture === 'reach' ? 0.3 : 0,
      talk: n.state === 'dialogue' ? 1 : 0,
      seated: n.state === 'seated',
      headTurn: n.notice > 0.3 && n.state !== 'dialogue' ? wrapped : 0,
    });
    if (n.notice > 0.15 && n.type !== 'ally' && n.state !== 'dialogue' && n.state !== 'seated') {
      const full = n.pursuing;
      ctx.save();
      ctx.font = `700 ${full ? 0.62 : 0.5}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillStyle = full ? '#ff8a6a' : `rgba(255, 240, 210, ${0.4 + n.notice * 0.6})`;
      ctx.fillText(full ? '!' : '?', x, y - H - 0.25);
      ctx.restore();
    }
  }

  private drawPlayer25(s: GameSession, ps: PresentationState, st: Settings, H: number): void {
    const ctx = this.wctx;
    const p = s.player;
    const { x, y } = p.pos;
    // 개인 공간 버블 (바닥)
    ctx.strokeStyle = `rgba(255,255,255,${0.08 + ps.stress * 0.12})`;
    ctx.lineWidth = 0.04;
    ctx.setLineDash([0.12, 0.12]);
    ctx.beginPath();
    ctx.ellipse(x, y, this.cfg.balance.personalSpace.radius, this.cfg.balance.personalSpace.radius * 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // 번아웃: 그 자리에 주저앉는다 (키가 줄고 옆으로 퍼진다)
    const sink = ps.burnoutTime >= 0 ? Math.min(1, ps.burnoutTime / 1.5) : 0;
    const fl = ps.flush;
    const skin = `#${[240 + fl * 10, 218 - fl * 70, 196 - fl * 70].map((v) => Math.round(Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 + sink * 0.3, 1 - sink * 0.45);
    drawStanding(ctx, 0, 0, PLAYER_LOOK_BASE(p.hidden ? '#567a8f' : '#6c8fb2', skin), {
      height: H,
      facing: this.turned('player', p.facing),
      walkPhase: p.walkPhase,
      walking: p.moving && ps.cover < 0.3,
      running: p.running && p.moving,
      bob: p.moving ? Math.sin(p.walkPhase * 2) * 0.02 : 0,
      time: ps.time,
      seed: 7,
      blush: fl,
      eyesClosed: ps.eyes > 0.5,
      mask: p.mask,
      earphones: p.earphones,
      coverFace: ps.cover > 0.3,
      phoneHold: ps.phone,
      hunch: Math.min(1, ps.stress * 0.9 + ps.danger * 0.4),
      tremble: st.shake ? ps.sweat : 0,
    });
    if (ps.sweat > 0.3) {
      ctx.fillStyle = 'rgba(170, 215, 255, 0.85)';
      const k = (ps.time * 1.5) % 1;
      ctx.beginPath();
      ctx.arc(0.16, -H * 0.95 + k * 0.25, 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 나를 보는 시선: 가늘고 따가운 선 */
  private drawGaze(s: GameSession, ps: PresentationState): void {
    const ctx = this.wctx;
    const p = s.player.pos;
    const alpha = this.cfg.presentation.fx.gazeLineAlpha;
    for (const n of s.activeNpcs()) {
      if (!n.gazing || n.type === 'ally' || n.type === 'pet') continue;
      const d = Math.hypot(n.pos.x - p.x, n.pos.y - p.y);
      if (d > this.cfg.balance.gaze.range) continue;
      const a = alpha * Math.min(1, n.notice) * (0.6 + 0.4 * ps.stress);
      ctx.strokeStyle = n.percept.eyeContact ? `rgba(255, 120, 100, ${a})` : `rgba(255, 230, 200, ${a * 0.6})`;
      ctx.lineWidth = 0.035 + ps.flush * 0.03;
      ctx.beginPath();
      const steps = Math.ceil(d * 3);
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        const jitter = (i % 2 === 0 ? 1 : -1) * 0.06 * (0.3 + ps.stress) * (i > 0 && i < steps ? 1 : 0);
        const nx = -(p.y - n.pos.y) / d;
        const ny = (p.x - n.pos.x) / d;
        const px = n.pos.x + (p.x - n.pos.x) * k + nx * jitter;
        const py = n.pos.y + (p.y - n.pos.y) * k + ny * jitter - this.eyeLift;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  /** 소리의 시각 대체 표시: 발소리·말소리 파동. 이어폰을 끼면 보이지 않는다 ('한쪽 이어폰' 기술이 있으면 계속 보인다) */
  private updateRings(s: GameSession, ps: PresentationState, st: Settings, dt: number): void {
    const ctx = this.wctx;
    const p = s.player.pos;
    const canHear = ps.earphones < 0.5 || s.perkAdd('oneEarRing') > 0;
    this.ringTimer -= dt;
    if (this.ringTimer <= 0 && st.visualCues && this.cfg.presentation.fx.soundRings) {
      this.ringTimer = 0.45;
      for (const n of s.activeNpcs()) {
        if (Math.hypot(n.pos.x - p.x, n.pos.y - p.y) > 14) continue;
        if (n.speed > 0.1 && canHear) this.rings.push({ x: n.pos.x, y: n.pos.y, age: 0, life: 0.9, radius: n.pursuing ? 1.6 : 1, color: n.pursuing ? '255,150,120' : '230,230,240' });
        if (n.state === 'dialogue' && s.mode.kind !== 'dialogue') this.rings.push({ x: n.pos.x, y: n.pos.y, age: 0, life: 1, radius: 1.3, color: '255,220,160' });
      }
      if (s.phone.ringing) this.rings.push({ x: p.x, y: p.y, age: 0, life: 0.6, radius: 1.2, color: '160,210,255' });
    }
    for (const e of ps.sounds) if (e.id === 'knock' || e.id === 'doorbell') this.rings.push({ x: p.x, y: p.y, age: 0, life: 1, radius: 3, color: '255,190,120' });
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < r.life);
    ctx.lineWidth = 0.05;
    for (const r of this.rings) {
      const k = r.age / r.life;
      ctx.strokeStyle = `rgba(${r.color}, ${(1 - k) * 0.5})`;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 0.3 + k * r.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ───────────────────────── 합성 ─────────────────────────

  private composite(s: GameSession, ps: PresentationState, st: Settings): void {
    const ctx = this.ctx;
    const fx = this.cfg.presentation.fx;
    const dist = st.distortion;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Danger: 진행 방향으로 공간이 늘어난다 (복도가 길어 보이는 원근 왜곡)
    const stretch = this.cfg.presentation.camera.dangerStretch * (ps.danger + ps.critical * 0.5) * dist;
    const md = s.player.moveDir;
    if (md) this.stretchAxis = lerpAngle(this.stretchAxis, Math.atan2(md.y, md.x), 0.05);
    const pp = this.camera.toScreen(s.player.pos);

    // 3D 시점에선 Scene3D의 단일 패스 WebGL 셰이더가 채도·색수차·부드러운 빛·비네팅·그레인을 처리한다
    if (this.v3d) {
      ctx.save();
      if (stretch > 0.002) {
        ctx.translate(pp.x * this.dpr, pp.y * this.dpr);
        ctx.rotate(this.stretchAxis);
        ctx.scale(1 + stretch, 1 - stretch * 0.3);
        ctx.rotate(-this.stretchAxis);
        ctx.translate(-pp.x * this.dpr, -pp.y * this.dpr);
      }
      ctx.drawImage(this.world, 0, 0);
      ctx.restore();
      return;
    }

    const sat = Math.max(0.15, 1 - ps.tired * fx.tiredDesaturation - ps.danger * 0.2 - ps.critical * 0.25 + ps.sanctuary * 0.1);
    const blur = st.chromatic ? ps.migraine * fx.migraineBlurPx * dist : 0;
    const sepia = ps.sanctuary * fx.homeAmber;
    const bright = 1 + ps.migraine * 0.15 * dist - ps.critical * 0.12 + ps.sanctuary * 0.03;
    const filter = `saturate(${sat.toFixed(3)}) sepia(${sepia.toFixed(3)}) brightness(${bright.toFixed(3)})${blur > 0.05 ? ` blur(${(blur * this.dpr).toFixed(2)}px)` : ''}`;

    ctx.save();
    if (stretch > 0.002) {
      ctx.translate(pp.x * this.dpr, pp.y * this.dpr);
      ctx.rotate(this.stretchAxis);
      ctx.scale(1 + stretch, 1 - stretch * 0.3);
      ctx.rotate(-this.stretchAxis);
      ctx.translate(-pp.x * this.dpr, -pp.y * this.dpr);
    }
    // 3D 장면은 자체 후처리(빛 번짐·색 보정)를 거친 그림이다
    const soft = st.softGlow && !this.v3d ? this.cfg.presentation.soft : undefined;
    ctx.filter = soft ? `${filter} saturate(${soft.saturate}) contrast(${soft.contrast})` : filter;
    ctx.drawImage(this.world, 0, 0);
    ctx.filter = 'none';
    if (soft) this.softGlow(soft, W, H);
    // 2D 선택적 색채: 세상이 회색으로 빠져도 나·아군·고양이·조용한 곳은 온기를 남긴다
    if (sat < 0.85) {
      const warmA = Math.min(0.45, (0.85 - sat) * 0.65);
      const pts: { x: number; y: number; r: number }[] = [{ x: pp.x * this.dpr, y: pp.y * this.dpr, r: 95 * this.dpr }];
      for (const n of s.activeNpcs()) {
        if ((n.type !== 'ally' && n.type !== 'pet') || !this.visible(n.pos)) continue;
        const sp = this.camera.toScreen(n.pos);
        pts.push({ x: sp.x * this.dpr, y: sp.y * this.dpr, r: 80 * this.dpr });
      }
      for (const q of this.cfg.quietSpots.spots) {
        if (!s.quietFound.has(q.id)) continue;
        const sp = this.camera.toScreen({ x: q.at[0], y: q.at[1] });
        if (sp.x < -80 || sp.x > this.camera.viewW + 80 || sp.y < -80 || sp.y > this.camera.viewH + 80) continue;
        pts.push({ x: sp.x * this.dpr, y: sp.y * this.dpr, r: 85 * this.dpr });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      for (const pt of pts) {
        const g = ctx.createRadialGradient(pt.x, pt.y, 4, pt.x, pt.y, pt.r);
        g.addColorStop(0, `rgba(255, 224, 155, ${warmA})`);
        g.addColorStop(1, 'rgba(255, 224, 155, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(pt.x - pt.r, pt.y - pt.r, pt.r * 2, pt.r * 2);
      }
      ctx.restore();
    }
    // 편두통: 색수차(겹쳐 보임)와 번지는 빛
    if (st.chromatic && ps.migraine > 0.04) {
      const off = fx.chromaticPx * ps.migraine * dist * this.dpr * (1 + 0.3 * Math.sin(ps.time * 5));
      ctx.globalAlpha = 0.22 * ps.migraine;
      ctx.filter = `${filter} hue-rotate(110deg)`;
      ctx.drawImage(this.world, off, 0);
      ctx.filter = `${filter} hue-rotate(-110deg)`;
      ctx.drawImage(this.world, -off, off * 0.3);
      ctx.globalCompositeOperation = 'screen';
      ctx.filter = `blur(${(6 * this.dpr).toFixed(1)}px)`;
      ctx.globalAlpha = 0.1 * ps.migraine;
      ctx.drawImage(this.world, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    this.finish(ps, st, W, H);
  }

  /**
   * 부드러운 빛: 줄인 그림을 흐려 screen으로 얹어 밝은 곳이 은은하게 번지고(필름의 할레이션 같은),
   * 가장 어두운 곳도 검정이 아니라 따뜻한 색으로 살짝 들린다. 줄여서 흐리므로 가볍다
   */
  private softGlow(soft: NonNullable<GameConfig['presentation']['soft']>, W: number, H: number): void {
    const gw = Math.max(1, Math.round(W / soft.scale));
    const gh = Math.max(1, Math.round(H / soft.scale));
    const c = (this.glowCanvas ??= document.createElement('canvas'));
    if (c.width !== gw || c.height !== gh) {
      c.width = gw;
      c.height = gh;
    }
    const g = c.getContext('2d')!;
    g.filter = `blur(${soft.blurPx}px)`;
    g.clearRect(0, 0, gw, gh);
    g.drawImage(this.world, 0, 0, gw, gh);
    g.filter = 'none';
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = soft.glow;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(c, 0, 0, W, H);
    ctx.globalAlpha = soft.lift;
    ctx.fillStyle = soft.liftColor;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /** 마무리: 늘 깔리는 은은한 가장자리 어둠과 필름 결 (깜빡임을 끄면 결이 멈춘다) */
  private finish(ps: PresentationState, st: Settings, W: number, H: number): void {
    const ctx = this.ctx;
    const pc = this.cfg.presentation.particles;
    if (pc.vignette > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.hypot(W, H) * 0.55);
      g.addColorStop(0, 'rgba(10, 8, 20, 0)');
      g.addColorStop(1, `rgba(10, 8, 20, ${pc.vignette})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    if (pc.grain > 0) {
      if (!this.grain) this.grain = makeGrain(160);
      const pat = ctx.createPattern(this.grain, 'repeat');
      if (pat) {
        const step = st.flash ? Math.floor(ps.time * 12) : 0;
        const ox = (step * 53) % 160;
        const oy = (step * 97) % 160;
        ctx.save();
        ctx.globalAlpha = pc.grain;
        ctx.globalCompositeOperation = 'overlay';
        ctx.translate(-ox, -oy);
        ctx.fillStyle = pat;
        ctx.fillRect(ox, oy, W, H);
        ctx.restore();
      }
    }
  }

  // ───────────────────────── 심리 오버레이 ─────────────────────────

  private overlays(s: GameSession, ps: PresentationState, st: Settings): void {
    const ctx = this.ctx;
    const fx = this.cfg.presentation.fx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const d = this.dpr;
    const pp = this.camera.toScreen(s.player.pos);
    const cx = pp.x * d;
    const cy = pp.y * d;
    const tile = this.camera.scale * d;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 시야 반경: 지칠수록 주변이 어두워지고 좁아진다 (터널)
    const lightT = Math.min(1, ps.tired * 0.25 + ps.danger * 0.45 + ps.critical * 0.6);
    const radius = (fx.lightRadiusTiles + (fx.lightRadiusCritical - fx.lightRadiusTiles) * lightT) * tile * (1 - ps.phone * fx.lightRadiusTiles * 0.04);
    const dark = Math.min(0.94, 0.12 + ps.tired * 0.15 + ps.danger * 0.3 + ps.critical * fx.criticalTunnel * 0.5 + ps.phone * 0.35) * (1 - ps.sanctuary * 0.85);
    if (dark > 0.02) {
      const g = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius * 1.15);
      g.addColorStop(0, 'rgba(8,8,12,0)');
      g.addColorStop(1, `rgba(8,8,12,${dark})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 스트레스: 붉은 테두리 비네팅 (심박에 맞춰 조여 든다)
    const v = ps.stress * fx.stressVignette * (1 - ps.sanctuary);
    if (v > 0.02) {
      const inner = Math.min(W, H) * (0.42 - 0.08 * ps.beat * ps.stress);
      const g = ctx.createRadialGradient(W / 2, H / 2, inner, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      g.addColorStop(0, 'rgba(120, 10, 20, 0)');
      g.addColorStop(1, fx.redTint.replace(/[\d.]+\)$/, `${Math.min(0.75, v)})`));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // Critical: 검은 터널 + 박동
    if (ps.critical > 0.02) {
      const inner = Math.min(W, H) * (0.3 - ps.critical * 0.12 - ps.beat * 0.03);
      const g = ctx.createRadialGradient(cx, cy, Math.max(10, inner), cx, cy, Math.hypot(W, H) * 0.55);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${ps.critical * fx.criticalTunnel})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 홍조: 화면 아래에서 올라오는 붉은 열 아지랑이
    if (ps.flush > 0.03) {
      const h = H * fx.flushHeight * (0.5 + ps.flush * 0.5);
      for (let i = 0; i < 6; i++) {
        const yy = H - (h * i) / 6;
        const wave = Math.sin(ps.time * 3 + i * 1.3) * 8 * d * st.distortion;
        const g = ctx.createLinearGradient(0, yy - h / 6, 0, yy);
        const a = ps.flush * 0.22 * (1 - i / 6);
        g.addColorStop(0, 'rgba(220, 50, 50, 0)');
        g.addColorStop(1, `rgba(225, 60, 55, ${a})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, yy);
        for (let x = 0; x <= W; x += W / 12) ctx.lineTo(x, yy - h / 6 + Math.sin(x / (80 * d) + ps.time * 2 + i) * wave);
        ctx.lineTo(W, yy);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 폰 화면만 보는 중: 아래쪽에서 올라오는 차가운 빛
    if (ps.phone > 0.05) {
      const g = ctx.createRadialGradient(cx, cy + 40 * d, 5, cx, cy + 40 * d, 160 * d);
      g.addColorStop(0, `rgba(150, 200, 255, ${0.18 * ps.phone})`);
      g.addColorStop(1, 'rgba(150, 200, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 안전지대: 앰버 톤
    if (ps.sanctuary > 0.02) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) * 0.7);
      g.addColorStop(0, `rgba(255, 190, 110, ${0.1 * ps.sanctuary})`);
      g.addColorStop(1, `rgba(120, 60, 20, ${0.28 * ps.sanctuary})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 순간 이동: 연보랏빛이 번졌다 걷힌다 (깜빡임을 끄면 부드럽게만)
    if (ps.warp > 0.01) {
      const a = st.flash ? ps.warp * 0.85 : ps.warp * 0.35;
      const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, `rgba(250, 244, 255, ${a})`);
      g.addColorStop(1, `rgba(196, 155, 216, ${a * 0.8})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 기습: 짧은 섬광 (깜빡임 끄기 지원)
    if (st.flash && ps.trauma > 0.5) {
      ctx.fillStyle = `rgba(255, 245, 235, ${(ps.trauma - 0.5) * 0.35})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (st.flash && ps.hurt > 0.05) {
      ctx.fillStyle = `rgba(160, 20, 30, ${ps.hurt * 0.12})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 눈 감기: 암전. 소리 파동만 희미하게 남는다
    if (ps.eyes > 0.01) {
      ctx.fillStyle = `rgba(4, 4, 8, ${ps.eyes * 0.96})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 안전지대 진입 파동: 내 발밑에서 퍼지는 온기 고리
    if (ps.sanctuaryWave > 0.01) {
      const k = 1 - ps.sanctuaryWave;
      const rr = (0.4 + k * Math.max(W, H) * 0.65);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 206, 128, ${ps.sanctuaryWave * 0.5})`;
      ctx.lineWidth = Math.max(2, 18 * d * ps.sanctuaryWave);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 이어폰 착용: 화면 가장자리의 차분하고 먹먹한 청보라 테두리
    if (ps.earphones > 0.05) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.hypot(W, H) * 0.56);
      g.addColorStop(0, 'rgba(60, 52, 92, 0)');
      g.addColorStop(1, `rgba(68, 58, 118, ${ps.earphones * 0.28})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 이어폰을 낀 채 뒤에서 다가오는 위협감: 등 뒤 방향 가장자리의 어두운 떨림
    if (ps.rearThreat > 0.05) {
      const bx = cx - Math.cos(s.player.facing) * Math.min(W, H) * 0.42;
      const by = cy - Math.sin(s.player.facing) * Math.min(W, H) * 0.42;
      const pulse = 0.75 + 0.25 * Math.sin(ps.time * 12);
      const r = Math.min(W, H) * 0.46;
      const g = ctx.createRadialGradient(bx, by, 10, bx, by, r);
      g.addColorStop(0, `rgba(25, 10, 22, ${ps.rearThreat * 0.52 * pulse})`);
      g.addColorStop(1, 'rgba(25, 10, 22, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 눈인사 지나치기 성공: 화면 가장자리 금빛 반짝임
    if (ps.justPassPulse > 0.01) {
      const a = st.flash ? ps.justPassPulse * 0.5 : ps.justPassPulse * 0.22;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 224, 128, ${a})`;
      ctx.lineWidth = Math.max(4, 24 * d * ps.justPassPulse);
      ctx.strokeRect(0, 0, W, H);
      ctx.restore();
    }

    // 번아웃: 시야 암전
    if (ps.burnoutTime >= 0) {
      const k = Math.min(1, ps.burnoutTime / fx.burnoutFadeSec);
      const g = ctx.createRadialGradient(cx, cy, Math.max(1, (1 - k) * Math.max(W, H) * 0.5), cx, cy, Math.max(W, H));
      g.addColorStop(0, `rgba(0,0,0,${k * k})`);
      g.addColorStop(1, `rgba(0,0,0,${Math.min(1, k * 1.5)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 외시경: 둥근 렌즈 너머로만 보인다
    if (s.mode.kind === 'peephole') {
      const r = Math.min(W, H) * 0.32;
      const g = ctx.createRadialGradient(W / 2, H / 2, r * 0.85, W / 2, H / 2, r);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2, true);
      ctx.fill();
    }

    // 이동 중 페이드 (계단·지하철)
    if (s.mode.kind === 'travel') {
      const m = s.mode;
      const k = Math.min(1, Math.min(m.timer, m.total - m.timer) / 0.4);
      ctx.fillStyle = `rgba(0,0,0,${Math.max(0, Math.min(1, k))})`;
      ctx.fillRect(0, 0, W, H);
    }
    // 지하철 안: 어둑한 차창, 지나가는 터널 불빛
    if (s.mode.kind === 'metro') {
      const m = s.mode;
      const k = Math.min(1, m.timer / 0.4, (m.total - m.timer) / 0.4);
      ctx.fillStyle = `rgba(14,16,24,${0.65 + 0.3 * Math.max(0, k)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255, 230, 170, 0.12)';
      const off = (ps.time * 900) % (W + 200);
      for (let i = 0; i < 3; i++) ctx.fillRect(W - ((off + i * (W / 3)) % (W + 200)), H * 0.38, 120, H * 0.24);
    }
    if (s.mode.kind === 'elevator' && s.mode.phase === 'riding') {
      ctx.fillStyle = `rgba(20,20,26,${0.25 + ps.awkward * 0.25})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /** 전체 지도 (폰 지도 앱) 용 미니맵 이미지 */
  buildMinimap(scale: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.map.width * scale;
    // 지상 층만 (지하·아파트 층은 따로 떨어져 있다)
    const groundH = this.cfg.world.layers.find((l) => l.id === 'ground')?.rect[3] ?? this.map.height;
    c.height = groundH * scale;
    const g = c.getContext('2d')!;
    for (let y = 0; y < groundH; y++) {
      for (let x = 0; x < this.map.width; x++) {
        g.fillStyle = this.map.def(x, y).color;
        g.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    g.font = `600 ${scale * 2.6}px system-ui, "Malgun Gothic", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const l of this.cfg.world.labels) {
      if (l.at[1] >= groundH) continue;
      const text = t(this.cfg.text, l.textKey);
      const w = g.measureText(text).width + scale * 2;
      g.fillStyle = 'rgba(30,28,34,0.8)';
      g.fillRect(l.at[0] * scale - w / 2, l.at[1] * scale - scale * 1.8, w, scale * 3.6);
      g.fillStyle = '#f3ead8';
      g.fillText(text, l.at[0] * scale, l.at[1] * scale);
    }
    return c;
  }
}

function makeGrain(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export type { Vec2 };

/** 몸이 향한 방향 기준으로, 이 점을 보려면 고개를 얼마나 돌려야 하는지 (-π~π) */
function headToward(from: Vec2, facing: number, to: Vec2): number {
  const d = Math.atan2(to.y - from.y, to.x - from.x) - facing;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

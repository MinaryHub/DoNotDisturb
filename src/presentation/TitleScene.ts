import type { GameConfig } from '../core/config';
import { GameSession } from '../gameplay/GameSession';
import { parseTime } from '../sim/DayCycle';
import type { Vec2 } from '../world/TileMap';

/**
 * 타이틀 뒤의 살아 있는 도시: 게임과 같은 월드·행인·버스를 그대로 그리되 카메라만 천천히 흐른다 (data/title.json).
 * 북적이는 거리에서 나만 가만히 서 있다. 자극·일정은 흐르지 않는다.
 */
export class TitleScene {
  readonly session: GameSession;
  private index = 0;
  private time = 0;

  constructor(private readonly cfg: GameConfig) {
    this.session = new GameSession(cfg, undefined, { vacation: true, practiced: true });
    this.session.npcs = [];
    this.cut();
  }

  update(dt: number): void {
    this.time += dt;
    if (this.time >= this.shot.sec) {
      this.index = (this.index + 1) % this.cfg.titleScene.shots.length;
      this.time = 0;
      this.cut();
    }
    this.session.stepAmbient(dt, this.look);
  }

  /** 장면이 바뀌는 순간을 가리는 어둠 (0 = 다 보임, 1 = 어두움) */
  get dim(): number {
    const f = this.cfg.titleScene.fadeSec;
    return Math.max(0, 1 - this.time / f, 1 - (this.shot.sec - this.time) / f);
  }

  get zoom(): number {
    return this.shot.zoom;
  }

  get heroShown(): boolean {
    return !!this.shot.hero;
  }

  private get shot(): GameConfig['titleScene']['shots'][number] {
    return this.cfg.titleScene.shots[this.index]!;
  }

  private get look(): Vec2 {
    const { from, to, sec } = this.shot;
    const k = Math.min(1, this.time / sec);
    return { x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k };
  }

  private cut(): void {
    const { hero, time, rain } = this.shot;
    this.session.poseAmbient(
      parseTime(time),
      !!rain,
      hero ? { pos: { x: hero.at[0], y: hero.at[1] }, facing: (hero.facingDeg * Math.PI) / 180, earphones: !!hero.earphones } : null,
      this.look,
    );
  }
}

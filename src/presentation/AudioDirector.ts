import type { AudioEventsConfig, MusicConfig, PresentationConfig, SkillsConfig, SoundBus } from '../core/configSchemas';
import type { GameSession } from '../gameplay/GameSession';
import { layerOf } from '../world/World';
import { AudioFiles } from './audio/files';
import { Music } from './audio/Music';
import { pickTrack, soundFor } from './audio/scene';
import { Sounds } from './audio/Sounds';
import type { PresentationState } from './PresentationState';
import type { Settings } from './Settings';

/**
 * Web Audio 노드 그래프 (CLAUDE.md 7 오디오). 효과음은 data/audio.json, 음악은 data/music.json의 악보를 합성해 울린다.
 * 음원 파일이 생기면 두 파일의 file 칸에 적어 바꾼다 (docs/audio.md).
 *   worldBus → lowpass(이어폰) → master : 웅성거림, 발소리, 환경음, 말소리, 가게 스피커 음악
 *   innerBus → master                  : 심박, 혈류, 이명, 두통 (몸 안의 소리라 이어폰 영향 없음)
 *   alertBus → master                  : 전화 벨·진동 (점프 스케어처럼 크게), 노크, 초인종
 *   keysBus  → master                  : 건반·차임 (맑은 울림)
 *   uiBus    → master                  : 메뉴·알림
 *   scoreBus → 로우패스 → master       : 배경 음악. 긴장이 오르면 묻혀 멀어지고, 이어폰을 끼면 또렷해진다
 *   master → 높은 소리 깎기(warmth) → 부드러운 압축 → 출력, 그리고 일부가 리버브(공간감)로
 */
export class AudioDirector {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private worldBus!: GainNode;
  private worldFilter!: BiquadFilterNode;
  private innerBus!: GainNode;
  private alertBus!: GainNode;
  private keysBus!: GainNode;
  private uiBus!: GainNode;
  private scoreBus!: GainNode;
  private scoreFilter!: BiquadFilterNode;
  /** 가게 스피커에서 나오는 음악 */
  private speakerBus!: GainNode;
  private reverbIn!: GainNode;
  private murmurGain!: GainNode;
  private trafficGain!: GainNode;
  private engineGain!: GainNode;
  private rainGain!: GainNode;
  private tinnitusGain!: GainNode;
  private whineGain!: GainNode;
  private bloodGain!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private sounds!: Sounds;
  private music!: Music;
  private nextBeat = 0;
  private bpm = 60;
  private nextRing = 0;
  private nextBird = 0;
  private nextCricket = 0;
  private nextCar = 0;
  private nextType = 0;
  private nextBite = 0;
  private nextVoice = 0;
  private footTimer = 0;
  private lastTime = 0;
  /** 지난 프레임의 모습: 달라진 순간에 소리를 낸다 */
  private was = { mode: '', phone: false, goals: 0, area: '', indoor: false, line: '', myLine: '', perk: '' };
  private lastSession: GameSession | null = null;
  onBeat: (() => void) | null = null;

  constructor(
    private readonly cfg: PresentationConfig['audio'],
    private readonly earphoneCfg: SkillsConfig['earphones'],
    private readonly events: AudioEventsConfig,
    private readonly musicCfg: MusicConfig,
  ) {}

  /** 브라우저 정책상 사용자 입력 후에만 시작할 수 있다 */
  resume(): void {
    if (!this.ctx) this.build();
    void this.ctx!.resume();
  }

  private build(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const soft = this.cfg.soft;
    // 출력: 높은 소리를 살짝 깎고(warmth) 부드럽게 눌러(압축) 귀에 닿는 모서리를 둥글게
    const warmth = ctx.createBiquadFilter();
    warmth.type = 'highshelf';
    warmth.frequency.value = soft.warmthHz;
    warmth.gain.value = soft.warmthDb;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 24;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    warmth.connect(comp).connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.cfg.masterVolume;
    this.master.connect(warmth);

    // 공간의 울림 (리버브): 합성한 잔향
    const convolver = ctx.createConvolver();
    convolver.buffer = this.impulse(soft.reverbSec);
    const wet = ctx.createGain();
    wet.gain.value = soft.reverbWet;
    this.reverbIn = ctx.createGain();
    this.reverbIn.connect(convolver).connect(wet).connect(this.master);

    this.worldFilter = ctx.createBiquadFilter();
    this.worldFilter.type = 'lowpass';
    this.worldFilter.frequency.value = 20000;
    this.worldFilter.connect(this.master);
    this.worldBus = ctx.createGain();
    this.worldBus.connect(this.worldFilter);
    this.send(this.worldFilter, 0.6);
    this.innerBus = ctx.createGain();
    this.innerBus.connect(this.master);
    this.alertBus = ctx.createGain();
    this.alertBus.gain.value = this.cfg.ringGain;
    this.alertBus.connect(this.master);
    this.send(this.alertBus, 0.35);
    this.keysBus = ctx.createGain();
    this.keysBus.connect(this.master);
    this.send(this.keysBus, 0.8);
    this.uiBus = ctx.createGain();
    this.uiBus.connect(this.master);
    this.send(this.uiBus, 0.25);
    this.scoreFilter = ctx.createBiquadFilter();
    this.scoreFilter.type = 'lowpass';
    this.scoreFilter.frequency.value = this.musicCfg.calm.clearHz;
    this.scoreBus = ctx.createGain();
    this.scoreBus.gain.value = 0;
    this.scoreBus.connect(this.scoreFilter).connect(this.master);
    this.send(this.scoreFilter, this.musicCfg.reverb);
    // 천장 스피커: 낮은 소리가 빠진 얇은 음색
    const speaker = ctx.createBiquadFilter();
    speaker.type = 'highpass';
    speaker.frequency.value = 180;
    this.speakerBus = ctx.createGain();
    this.speakerBus.gain.value = 0;
    this.speakerBus.connect(speaker).connect(this.worldBus);

    const length = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.15;
    }
    this.murmurGain = this.loopNoise('bandpass', 560, 0.8, this.worldBus);
    this.trafficGain = this.loopNoise('lowpass', 200, 0.7, this.worldBus);
    // 빗소리: 쏴아 하는 높은 소리 대신 둥근 빗소리
    this.rainGain = this.loopNoise('bandpass', 1100, 0.35, this.worldBus);
    this.bloodGain = this.loopNoise('lowpass', 120, 1, this.innerBus);
    this.tinnitusGain = this.tone(this.cfg.tinnitusHz, this.innerBus);
    this.whineGain = this.tone(3200, this.innerBus);
    this.engineGain = this.loopNoise('lowpass', 130, 0.9, this.worldBus);
    this.nextBeat = ctx.currentTime + 0.2;
    const files = new AudioFiles(ctx);
    const buses: Record<SoundBus, AudioNode> = { ui: this.uiBus, world: this.worldBus, alert: this.alertBus, inner: this.innerBus, keys: this.keysBus };
    this.sounds = new Sounds(ctx, this.events.sounds, buses, this.noiseBuffer, files);
    this.music = new Music(ctx, this.musicCfg, { score: this.scoreBus, diegetic: this.speakerBus }, files);
  }

  /** 리버브로 보내는 몫 */
  private send(from: AudioNode, amount: number): void {
    const g = this.ctx!.createGain();
    g.gain.value = amount;
    from.connect(g).connect(this.reverbIn);
  }

  /** 합성 잔향: 양쪽 귀에 다른 노이즈가 지수로 사그라든다 (높은 소리가 먼저 사그라들게 살짝 매끄럽게) */
  private impulse(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const n = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const k = 0.35 + t * 0.6;
        smooth = smooth * k + (Math.random() * 2 - 1) * (1 - k);
        d[i] = smooth * Math.pow(1 - t, 2.4) * (i < 30 ? i / 30 : 1);
      }
    }
    return buf;
  }

  private loopNoise(type: BiquadFilterType, freq: number, q: number, out: AudioNode): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(out);
    src.start();
    return g;
  }

  private tone(freq: number, out: AudioNode): GainNode {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = 0;
    o.connect(g).connect(out);
    o.start();
    return g;
  }

  /** 지금 곡과 최근 효과음 (디버그·자동화 테스트) */
  get stats(): { track: string | null; recent: readonly string[] } {
    return { track: this.ctx ? this.music.playing : null, recent: this.ctx ? this.sounds.recent : [] };
  }

  /** 효과음 하나 (메뉴·연출 쪽에서 바로 부를 때) */
  play(id: string): void {
    if (this.ctx?.state === 'running') this.sounds.play(id);
  }

  /** title: 타이틀 뒤의 도시, paused: 일시정지·설정 창이 떠 있다 (바깥 소리가 문 너머처럼 멀어진다) */
  update(s: GameSession, ps: PresentationState, st: Settings, o: { title?: boolean; paused?: boolean } = {}): void {
    const c = this.cfg;
    const { title = false, paused = false } = o;
    // 심박 속도는 긴장(게이지)을 따른다. 기운이 바닥(Critical)일 때만 조금 더 빨라진다
    this.bpm = c.heartbeatMinBpm + (c.heartbeatMaxBpm - c.heartbeatMinBpm) * Math.min(1, ps.stress * 0.9 + ps.critical * 0.25);
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const dt = Math.min(0.1, now - this.lastTime);
    this.lastTime = now;
    const mode = s.mode.kind;
    const muted = !title && (mode === 'night' || mode === 'final' || mode === 'dayIntro');
    this.master.gain.setTargetAtTime(st.master, now, 0.1);
    this.alertBus.gain.setTargetAtTime(c.ringGain * st.effects, now, 0.1);
    this.keysBus.gain.setTargetAtTime(st.effects, now, 0.1);
    this.uiBus.gain.setTargetAtTime(st.effects, now, 0.1);

    // 이어폰: 바깥 소리 로우패스 + 감쇠
    this.worldFilter.frequency.setTargetAtTime(s.player.earphones && !title ? this.earphoneCfg.lowpassHz : 20000, now, 0.08);
    const outside = muted || ps.burnoutTime >= 0 ? 0 : title ? 0.4 : (s.player.earphones ? 0.55 : 1) * (1 - ps.sanctuary * 0.85) * (paused ? 0.25 : 1);
    this.worldBus.gain.setTargetAtTime(outside * st.effects, now, muted ? 0.6 : 0.12);

    // 웅성거림: 주변 사람 수 + 지친 정도. 목소리처럼 출렁인다
    const p = s.player.pos;
    const crowdNear = s.crowd.countNear(p, 5);
    const people = crowdNear + s.activeNpcs().filter((n) => Math.hypot(n.pos.x - p.x, n.pos.y - p.y) < 7 && n.type !== 'pet').length;
    const zone = s.area?.stimulus ? Math.min(1, s.area.stimulus.intensity) : 0;
    const wobble = 0.75 + 0.25 * Math.sin(ps.time * 2.3) * Math.sin(ps.time * 0.9 + 1);
    const murmur = (Math.min(1.5, people * 0.12 + zone * 0.5) * c.murmurGain + ps.tired * c.murmurTiredBonus) * wobble;
    this.murmurGain.gain.setTargetAtTime(murmur, now, 0.2);
    const outdoor = s.area?.kind === 'outdoor';
    this.trafficGain.gain.setTargetAtTime(outdoor ? 0.22 : 0.04, now, 0.5);
    // 버스 엔진: 가까울수록
    let engine = mode === 'bus' && s.mode.kind === 'bus' && s.mode.phase === 'riding' ? 0.5 : 0;
    if (outdoor) for (const b of s.busesOnRoad()) engine = Math.max(engine, 0.7 * Math.max(0, 1 - Math.hypot(b.x - p.x, b.y - p.y) / 16));
    this.engineGain.gain.setTargetAtTime(engine, now, 0.3);
    // 빗소리: 바깥이면 크게, 실내에선 창밖으로 작게
    this.rainGain.gain.setTargetAtTime(s.raining ? c.rainGain * (outdoor ? 1 : 0.25) : 0, now, 0.8);

    // 몸 안의 소리
    const inner = ps.burnoutTime >= 0 ? 0.4 : 1;
    this.innerBus.gain.setTargetAtTime(paused ? 0.2 : 1, now, 0.1);
    this.tinnitusGain.gain.setTargetAtTime(ps.critical * ps.critical * c.tinnitusGain * st.tinnitus * inner, now, 0.3);
    this.whineGain.gain.setTargetAtTime(ps.migraine * c.migraineWhineGain * st.tinnitus, now, 0.4);
    const bloodPulse = 0.6 + 0.4 * Math.sin(ps.time * (this.bpm / 60) * Math.PI * 2);
    this.bloodGain.gain.setTargetAtTime(ps.flush * c.bloodGain * bloodPulse, now, 0.05);

    // 심박
    const beatGain = c.heartbeatGain * st.heartbeat * Math.min(1, ps.stress * 0.8 + ps.critical * 0.6) * (1 - ps.sanctuary * 0.8);
    while (this.nextBeat < now + 0.15) {
      if (beatGain > 0.03 && !muted && !paused && !title) {
        const delay = Math.max(0, this.nextBeat - now);
        this.sounds.play('heart', { gain: beatGain, delay });
        this.sounds.play('heart', { gain: beatGain * 0.6, delay: delay + 0.2 });
        setTimeout(() => this.onBeat?.(), delay * 1000);
      }
      this.nextBeat += 60 / this.bpm;
    }
    if (this.nextBeat < now) this.nextBeat = now + 0.05;

    this.updateMusic(s, ps, st, title, paused, now);
    if (title || paused) {
      this.lastSession = title ? null : s;
      if (!title) this.remember(s);
      return;
    }

    // 전화 벨 (울리는 동안 반복, 크게)
    if (s.phone.ringing && now >= this.nextRing) {
      this.nextRing = now + 2.2;
      this.sounds.play('ring');
      this.sounds.play('vibrate', { gain: 1.1 });
    }
    for (const id of ps.ambushes) this.react(`ambush:${id}`);
    for (const e of ps.sounds) {
      if (e.id === 'piano') this.pianoKey(e.note ?? 0);
      else this.sounds.play(e.id);
    }
    // 한 프레임에 같은 소리는 한 번만
    const heard = new Set<string>();
    for (const id of ps.events) {
      const sound = soundFor(this.events.on, id);
      if (sound && !heard.has(sound)) {
        heard.add(sound);
        this.sounds.play(sound);
      }
    }
    if (s !== this.lastSession) {
      this.lastSession = s;
      this.remember(s);
    }
    this.changes(s, now);
    this.remember(s);
    this.ambience(s, ps, outdoor && !muted, crowdNear, now);

    // 내 발소리 (이어폰이면 작게). 밟는 바닥마다 다르다
    this.footTimer -= dt;
    if (s.player.moving && this.footTimer <= 0 && !muted && mode === 'free' && !s.player.biking) {
      this.footTimer = s.player.running ? 0.28 : 0.42;
      const tile = s.world.map.def(Math.floor(p.x), Math.floor(p.y)).id;
      this.sounds.play(this.events.steps[tile] ?? this.events.steps['default']!, { gain: (s.player.earphones ? 0.35 : 1) * (s.player.running ? 1.3 : 1) });
    }
  }

  /** 음악: 장면에 맞는 곡. 긴장하면 묻히고, 가게 음악은 반대로 귀에 박힌다 */
  private updateMusic(s: GameSession, ps: PresentationState, st: Settings, title: boolean, paused: boolean, now: number): void {
    const screen = title ? 'title' : ps.burnoutTime >= 0 ? 'burnout' : s.mode.kind;
    const area = s.area;
    const track = pickTrack(this.musicCfg.scenes, { screen, sanctuary: s.sanctuary, kind: area?.kind, layer: layerOf(s.world, s.player.pos), area: area?.id, minutes: s.clock.minutes });
    this.music.update(track, s.sanctuary && ps.sanctuaryWave > 0);
    const m = this.musicCfg.calm;
    const still = title || screen === 'night' || screen === 'final' || screen === 'dayIntro';
    const tense = still ? 0 : Math.min(1, ps.stress * 0.85 + ps.danger * 0.25 + ps.critical * 0.6);
    const ringing = !still && s.phone.ringing ? 0.35 : 1;
    const ear = !still && s.player.earphones ? m.earphones : 1;
    const level = this.musicCfg.volume * st.music * ringing * (paused ? 0.45 : 1);
    this.scoreBus.gain.setTargetAtTime(level * (1 - tense * m.stressCut) * ear, now, 0.4);
    this.scoreFilter.frequency.setTargetAtTime(m.clearHz * (m.buriedHz / m.clearHz) ** (paused ? Math.max(0.55, tense) : tense), now, 0.4);
    this.speakerBus.gain.setTargetAtTime(level * (1 + tense * m.diegeticStress), now, 0.4);
  }

  private react(event: string): void {
    const sound = soundFor(this.events.on, event);
    if (sound) this.sounds.play(sound);
  }

  private remember(s: GameSession): void {
    const w = this.was;
    w.mode = s.mode.kind;
    w.phone = s.phoneOpen;
    w.goals = s.objectives.list.filter((o) => o.done).length;
    w.area = s.area?.id ?? '';
    w.indoor = !!s.area && s.area.kind !== 'outdoor';
    w.line = s.mode.kind === 'dialogue' ? s.mode.battle.currentLine.text : '';
    w.myLine = s.mode.kind === 'dialogue' ? `${s.mode.myLine ?? ''}${s.mode.myLine && s.mode.myLineTime < 0.05 ? '!' : ''}` : '';
    w.perk = s.mode.kind === 'night' ? (s.mode.perkChosen ?? '') : '';
  }

  /** 상태가 바뀐 순간의 소리: 화면이 이미 보여 주는 것을 귀로도 알려 준다 */
  private changes(s: GameSession, now: number): void {
    const w = this.was;
    const mode = s.mode;
    const play = (id: string, gain = 1) => this.sounds.play(id, { gain });
    if (s.phoneOpen !== w.phone) play(s.phoneOpen ? 'ui.phoneOpen' : 'ui.phoneClose');
    if (s.objectives.list.filter((o) => o.done).length > w.goals) play('goal');
    if (mode.kind !== w.mode) {
      if (mode.kind === 'dialogue') play('talkStart', mode.npc.type === 'ally' ? 0.4 : 1);
      else if (mode.kind === 'night') play('dayEnd');
      else if (mode.kind === 'burnout') play('collapse');
      else if (mode.kind === 'shop') play('ui.open');
    }
    if (mode.kind === 'night' && mode.perkChosen && mode.perkChosen !== w.perk) play('perk');
    // 문을 지나는 순간
    const area = s.area;
    if (area && area.id !== w.area && w.area && mode.kind === 'free') {
      const indoor = area.kind !== 'outdoor';
      if (indoor !== w.indoor) {
        play('door');
        if (indoor && this.events.shopBell.includes(area.id)) play('shopBell');
      }
    }
    if (mode.kind === 'dialogue') this.talk(mode, now);
    if (mode.kind === 'work' && mode.idle < 0.2 && now >= this.nextType) {
      play('typing');
      this.nextType = now + 0.24 + Math.random() * 0.4;
    }
    const item = s.itemBreak;
    if (item && !item.paused && now >= this.nextBite) {
      const sound = this.events.items[item.id] ?? this.events.items['default'];
      if (sound) play(sound);
      this.nextBite = now + 1.1 + Math.random() * 0.5;
    }
  }

  /** 말소리: 뜻 없는 음절이 사람마다 다른 높이로 */
  private talk(mode: Extract<GameSession['mode'], { kind: 'dialogue' }>, now: number): void {
    const b = mode.battle;
    if (mode.myLine && mode.myLineTime < 0.05 && !this.was.myLine.endsWith('!')) this.sounds.play('voiceMine');
    if (b.ended || b.lineProgress >= 1 || now < this.nextVoice) return;
    const v = this.events.voice;
    this.nextVoice = now + v.everySec * (0.8 + Math.random() * 0.5);
    if (Math.random() > v.chance) return;
    let h = 7;
    for (const ch of mode.npc.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.sounds.play('voice', { rate: v.low + (v.high - v.low) * ((h % 100) / 100) });
  }

  /** 바깥의 작은 소리: 지나가는 차, 낮의 새, 밤의 풀벌레 (사람이 적을 때만 들린다) */
  private ambience(s: GameSession, ps: PresentationState, outdoor: boolean, crowdNear: number, now: number): void {
    if (!outdoor) return;
    const car = this.events.carPass;
    if (s.area?.stimulus?.id === car.stimulus && now >= this.nextCar) {
      if (this.nextCar > 0) this.sounds.play('carPass', { gain: 0.6 + Math.random() * 0.6 });
      this.nextCar = now + car.everySec[0] + Math.random() * (car.everySec[1] - car.everySec[0]);
    }
    const minutes = s.clock.minutes;
    if (s.raining || crowdNear >= 3) return;
    const calm = Math.max(0, 1 - ps.stress * 1.6);
    if (minutes > 6 * 60 && minutes < 18 * 60 + 30 && now >= this.nextBird) {
      this.sounds.play('bird', { gain: 0.6 + 0.4 * calm, rate: 0.85 + Math.random() * 0.4 });
      this.nextBird = now + 2.5 + Math.random() * 5;
    }
    if ((minutes >= 19 * 60 + 30 || minutes < 5 * 60) && now >= this.nextCricket) {
      this.sounds.play('cricket');
      this.nextCricket = now + 0.9 + Math.random() * 1.4;
    }
  }

  /** 집의 건반: 게임이 준 음 자리 (0 = 도, 0.5를 더하면 삐끗한 음) */
  private pianoKey(note: number): void {
    const scale = [60, 62, 64, 65, 67, 69, 71];
    this.music.note((scale[Math.floor(note)] ?? 60) + (note % 1 ? 1 : 0), 0.7, this.keysBus);
  }

  dispose(): void {
    if (this.ctx) this.music.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }
}

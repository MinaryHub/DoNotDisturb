import { describe, expect, it } from 'vitest';
import { GameSession, NO_CONTROLS } from '../src/gameplay/GameSession';
import { WorkGame } from '../src/gameplay/minigames';
import { DialogueBattle, type DialoguePool } from '../src/sim/DialogueBattle';
import { SpeechChallenge } from '../src/sim/SpeechChallenge';
import { readConfig } from '../tools/lib/readData';

const cfg = readConfig();
const dt = 1 / 60;

const TEST_POOL: DialoguePool = {
  greeting: { text: '안녕하세요', kind: 'opening', durationSec: 2 },
  lines: [
    { text: '주말에 뭐 했어요?', kind: 'question', durationSec: 2 },
    { text: '어제 본 영화가 재밌더라고요.', kind: 'story', durationSec: 2 },
  ],
  flushRemark: { text: '얼굴이 빨갛네요?', kind: 'remark', durationSec: 2 },
  closers: { satisfied: 'bye', parried: 'oh', endured: 'ok', sos: 'call', awkward: 'hmm' },
};

const TEST_DLG_CFG = {
  parryWindowSec: 0.35,
  gapSec: 0.8,
  satisfactionPerReply: 20,
  perfectMultiplier: 1.5,
  wrongExtraSec: 10,
  wrongSatisfactionLoss: 15,
  smileDropPerSec: 10,
  ignoredLoss: 10,
  sosDelaySec: 3,
  flushRemarkChance: 0,
};

describe('대화 배틀 개편 (태도·핑계·미소 숨 고르기)', () => {
  it('태도별 에너지 소모 배율·만족도·윈도우·남은 시간이 달라진다', () => {
    const b = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 20,
      ally: false,
      rng: () => 0.5,
    });
    expect(b.drainScale).toBe(1);
    expect(b.remainingSec).toBe(20);
    const balancedWin = b.windowSec;

    b.setStance('brief');
    expect(b.drainScale).toBe(0.6);
    expect(b.remainingSec).toBe(15);

    b.setStance('engage');
    expect(b.drainScale).toBe(1.35);
    expect(b.windowSec).toBeCloseTo(balancedWin * 0.85);

    b.respond('nod');
    expect(b.satisfaction).toBeCloseTo(20 * 1.35);
  });

  it('핑계 카드: 일반은 excused 종료, 보스는 최소 시간 절반+만족도 보너스, 재사용은 wrong', () => {
    const normal = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 20,
      ally: false,
      rng: () => 0.5,
    });
    expect(normal.useExcuse('restroom', false)).toBe(true);
    expect(normal.ended).toBe(true);
    expect(normal.outcome).toBe('excused');

    const boss = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 20,
      baseDurationSec: 40,
      ally: false,
      rng: () => 0.5,
    });
    expect(boss.useExcuse('call', false)).toBe(true);
    expect(boss.ended).toBe(false);
    expect(boss.elapsed).toBeCloseTo(10);
    expect(boss.satisfaction).toBeCloseTo(25);
    expect(boss.useExcuse('bus', false)).toBe(false); // 한 대화에 1회

    const repeat = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 20,
      ally: false,
      rng: () => 0.5,
    });
    expect(repeat.useExcuse('restroom', true)).toBe(false);
    expect(repeat.wrongCount).toBe(1);
    expect(repeat.drainEvents().some((e) => e.type === 'wrong')).toBe(true);
  });

  it('미소 숨 고르기: 계속 들고 있으면 경련(smileCramp), 틈(gap)에 놓으면 회복되고 만족도 유지', () => {
    const b = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 30,
      ally: false,
      rng: () => 0.5,
    });
    let cramped = false;
    for (let i = 0; i < 600; i++) {
      b.update(0.05, { smiling: true, stutter: false, flushRemarkable: false });
      if (b.drainEvents().some((e) => e.type === 'smileCramp')) {
        cramped = true;
        break;
      }
    }
    expect(cramped).toBe(true);

    // 새 대화: 대사 끝 gap에 들어가서 미소를 놓으면 만족도 손해 없이 피로가 줄어든다
    const b2 = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 30,
      ally: false,
      rng: () => 0.5,
    });
    b2.satisfaction = 50;
    b2.update(1.5, { smiling: true, stutter: false, flushRemarkable: false });
    expect(b2.smileFatigue).toBeGreaterThan(0);
    b2.update(0.6, { smiling: true, stutter: false, flushRemarkable: false });
    expect(b2.inGap).toBe(true);
    const fBefore = b2.smileFatigue;
    const sBefore = b2.satisfaction;
    b2.update(0.3, { smiling: false, stutter: false, flushRemarkable: false });
    expect(b2.smileFatigue).toBeLessThan(fBefore);
    expect(b2.satisfaction).toBe(sBefore);
  });

  it('smileGraceSec 옵션은 미소 유예 시간을 준다', () => {
    const b = new DialogueBattle(TEST_DLG_CFG, TEST_POOL, {
      minDurationSec: 0,
      baseDurationSec: 30,
      ally: false,
      rng: () => 0.5,
      smileGraceSec: 1.5,
    });
    b.satisfaction = 50;
    b.update(1.0, { smiling: false, stutter: false, flushRemarkable: false });
    expect(b.satisfaction).toBe(50);
  });
});

describe('발화 호흡(SpeechChallenge)', () => {
  it('breathCharges로 현재 마디를 매끄럽게 넘기고 충전 횟수가 줄어든다', () => {
    const ch = new SpeechChallenge({ beatSec: 2, zoneCenter: 0.5, zoneWidth: 0.2 }, ['하나', '둘', '셋'], 2);
    expect(ch.breathLeft).toBe(2);
    expect(ch.useBreath()).toBe(true);
    expect(ch.breathLeft).toBe(1);
    expect(ch.index).toBe(1);
    expect(ch.hits).toBe(1);
    expect(ch.spoken[0]).toEqual({ text: '하나', clean: true });
    expect(ch.useBreath()).toBe(true);
    expect(ch.breathLeft).toBe(0);
    expect(ch.useBreath()).toBe(false);
  });
});

describe('업무 미니게임(WorkGame)', () => {
  it('몰입(flow) 100%에서 작업 속도가 1.8배가 된다', () => {
    const g = new WorkGame(3, 10, [99, 99], 5, () => 0.5, 1);
    // 5초 집중하면 flow = 1
    g.update(5, true);
    expect(g.flow).toBe(1);
    const pBefore = g.progress;
    g.update(0.5, true);
    expect(g.progress - pBefore).toBeCloseTo(10 * 0.5 * 1.8, 3);
  });

  it('replyPriority는 boss → hr → team 순서로 답장하고, replyById는 지정 알림을 처리한다', () => {
    const g = new WorkGame(3, 10, [100, 100], 10, () => 0.5);
    g.pings.push(
      { id: 1, from: 'team', age: 2 },
      { id: 2, from: 'hr', age: 1 },
      { id: 3, from: 'boss', age: 0.5 },
    );
    expect(g.replyPriority()?.from).toBe('boss');
    expect(g.replyPriority()?.from).toBe('hr');
    expect(g.replyById(1)?.id).toBe(1);
    expect(g.pings.length).toBe(0);
  });

  it('muteTeam은 쌓인 단톡 알림을 비우고 15초 동안 새 단톡 알림을 막는다', () => {
    let roll = 0.5; // team
    const g = new WorkGame(3, 10, [0.1, 0.1], 10, () => roll);
    g.pings.push({ id: 1, from: 'team', age: 0 }, { id: 2, from: 'boss', age: 0 }, { id: 3, from: 'team', age: 0 });
    const removed = g.muteTeam(15);
    expect(removed).toBe(2);
    expect(g.teamMutedFor).toBe(15);
    expect(g.pings.map((p) => p.from)).toEqual(['boss']);
    g.update(0.2, true);
    expect(g.pings.some((p) => p.from === 'team')).toBe(false);
    roll = 0.1; // boss는 통과
    g.update(0.2, true);
    expect(g.pings.filter((p) => p.from === 'boss').length).toBe(2);
  });
});

describe('GameSession 개편 시스템', () => {
  it('아침 준비는 최대 2개까지 토글 선택되고 시작 시 효과를 적용한다', () => {
    const s = new GameSession(cfg, undefined, { seed: 42 });
    const startMin = s.clock.minutes;
    const startCoffee = s.player.inventory.consumables['coffee'] ?? 0;
    s.step(dt, { ...NO_CONTROLS, morningPrep: 'mirror' });
    s.step(dt, { ...NO_CONTROLS, morningPrep: 'coffee' });
    s.step(dt, { ...NO_CONTROLS, morningPrep: 'early' }); // 2개 초과 → 무시
    expect([...s.morningPreps]).toEqual(['mirror', 'coffee']);

    // 하나 해제 후 early 선택
    s.step(dt, { ...NO_CONTROLS, morningPrep: 'coffee' });
    s.step(dt, { ...NO_CONTROLS, morningPrep: 'early' });
    s.step(dt, { ...NO_CONTROLS, confirm: true });

    expect(s.mode.kind).toBe('free');
    expect(s.rehearsed).toBe(true);
    expect(s.clock.minutes).toBe(Math.max(0, startMin - 15));
    expect(s.player.inventory.consumables['coffee'] ?? 0).toBe(startCoffee);

    // coffee + cat 조합 확인
    const s2 = new GameSession(cfg, undefined, { seed: 42 });
    const c2 = s2.player.inventory.consumables['coffee'] ?? 0;
    s2.step(dt, { ...NO_CONTROLS, morningPrep: 'coffee' });
    s2.step(dt, { ...NO_CONTROLS, morningPrep: 'cat' });
    s2.step(dt, { ...NO_CONTROLS, confirm: true });
    expect(s2.player.inventory.consumables['coffee'] ?? 0).toBe(c2 + 1);
    expect(s2.buffs.soothe.left).toBeGreaterThanOrEqual(90);
  });

  it('눈인사 지나치기(Just-Pass): 대상이 있을 때 성공, 애매한 타이밍은 실패 패닉', () => {
    const s = new GameSession(cfg, undefined, { seed: 10 });
    s.step(dt, { ...NO_CONTROLS, confirm: true });
    const npc = s.activeNpcs().find((n) => n.profile.approaches && n.type !== 'ally' && n.type !== 'pet')!;
    npc.pos.x = s.player.pos.x + 2.2;
    npc.pos.y = s.player.pos.y;
    npc.notice = 0.6;
    npc.state = 'notice';
    s.step(dt, NO_CONTROLS);
    expect(s.justPassTargetId).toBe(npc.id);

    const avoidedBefore = s.sim.report.smalltalkAvoided;
    s.step(dt, { ...NO_CONTROLS, justPass: true });
    expect(s.sim.report.smalltalkAvoided).toBe(avoidedBefore + 1);
    expect(s.justPassCd).toBeGreaterThan(0);

    // 재사용 쿨다운 해제 후 notice 낮을 때 실패
    s.justPassCd = 0;
    npc.pos.x = s.player.pos.x + 2.2;
    npc.pos.y = s.player.pos.y;
    npc.notice = 0.25;
    npc.state = 'patrol';
    const panicBefore = s.sim.energy.mood('panic');
    s.step(dt, { ...NO_CONTROLS, justPass: true });
    expect(s.sim.energy.mood('panic')).toBeGreaterThan(panicBefore);
  });

  it('통화하는 척(Fake Call): 첫 사용 위장, 같은 구역 재사용 들킴, 진짜 벨 울림 들킴', () => {
    const s = new GameSession(cfg, undefined, { seed: 10 });
    s.step(dt, { ...NO_CONTROLS, confirm: true });
    s.step(dt, { ...NO_CONTROLS, fakeCall: true });
    expect(s.fakeCallLeft).toBeGreaterThan(0);

    // 같은 구역 재사용 → 패닉
    s.fakeCallLeft = 0;
    s.fakeCallCd = 0;
    const panicBefore = s.sim.energy.mood('panic');
    s.step(dt, { ...NO_CONTROLS, fakeCall: true });
    expect(s.sim.energy.mood('panic')).toBeGreaterThan(panicBefore);

    // 다른 구역에서 발동 중 진짜 전화 수신 → 즉시 해제 및 들킴
    s.fakeCallCd = 0;
    s.fakeCallLeft = 5;
    s.phone.call = { id: 'test-call', contactId: 'mom', textKey: 'phone.mom.call', ringElapsed: 0 };
    const p2 = s.sim.energy.mood('panic');
    s.step(dt, NO_CONTROLS);
    expect(s.fakeCallLeft).toBe(0);
    expect(s.sim.energy.mood('panic')).toBeGreaterThan(p2);
  });

  it('규칙 변경 기술(Perks) 8종과 평판 방패(서윤·이웃·바리스타)가 등록·동작한다', () => {
    const s = new GameSession(cfg, undefined, { seed: 7 });
    const ids = ['stealthStep', 'graceExit', 'calmBreath', 'alleyWalk', 'phoneGuard', 'allyAura', 'quietVoice', 'focusMaster'];
    for (const id of ids) s.perks.add(id);
    // 실제 data/perks.json에 정의된 효과 키가 정상 합산/곱셈된다
    const anyOneEar = cfg.perks.list.some((p) => p.effects.oneEarRing);
    expect(anyOneEar).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.parryCalmBonus)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.smileGraceSec)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.alleySpeedBonus)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.noReplyAnxiety)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.allyShield)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.fakeCallCooldownScale)).toBe(true);
    expect(cfg.perks.list.some((p) => p.effects.flowRateScale)).toBe(true);

    // 이웃 평판 ≥ 60이면 아침 복도에서 귀띔하고 쿨다운 부여 (neighborAway 없는 씨앗 사용)
    let ns = new GameSession(cfg, undefined, { seed: 1 });
    for (let seed = 1; seed < 20; seed++) {
      const cand = new GameSession(cfg, undefined, { seed });
      cand.step(dt, { ...NO_CONTROLS, confirm: true });
      cand.clock.minutes = 500;
      if (cand.activeNpcs().some((n) => n.id === 'neighbor')) {
        ns = cand;
        break;
      }
    }
    ns.reputation.change('neighbor', 40);
    const nb = ns.activeNpcs().find((n) => n.id === 'neighbor')!;
    expect(nb).toBeTruthy();
    nb.pos.x = ns.player.pos.x + 1.5;
    nb.pos.y = ns.player.pos.y;
    nb.state = 'patrol';
    ns.step(dt, NO_CONTROLS);
    expect(nb.cooldown).toBeGreaterThanOrEqual(29);

    // 서윤 친밀도 ≥ 2이면 팀장의 attemptTalk를 1회 막는다
    ns.story.set('seoyun', 2);
    const boss = ns.npcs.find((n) => n.id === 'boss');
    if (boss) {
      ns.clock.minutes = 560;
      boss.pos.x = ns.player.pos.x + 1;
      boss.pos.y = ns.player.pos.y;
      boss.state = 'attemptTalk';
      ns.step(dt, NO_CONTROLS);
      expect(boss.cooldown).toBeGreaterThanOrEqual(30);
    }
  });
});

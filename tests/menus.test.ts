import { describe, expect, it } from 'vitest';
import { inputActions, padButtons, type PadContext } from '../src/core/configSchemas';
import { padButtonFor, padContext } from '../src/core/Gamepad';
import { REBINDABLE, boundCode, canBind, cleanOverrides, keyName, rebind, relabel, withOverrides } from '../src/core/keys';
import { GameSession } from '../src/gameplay/GameSession';
import { parseTime } from '../src/sim/DayCycle';
import { parseGameConfig } from '../src/core/config';
import { readConfig, readRawConfig } from '../tools/lib/readData';

// 메뉴·키 바꾸기·게임패드·타이틀 장면 (화면 없이 확인할 수 있는 부분)

const cfg = readConfig();
const en = parseGameConfig(readRawConfig(), 'en');

describe('키 바꾸기', () => {
  it('바꾼 키가 첫 번째 키가 되고 보조 키는 남는다', () => {
    const b = withOverrides(cfg.input, { moveUp: 'KeyI' });
    expect(b.moveUp).toEqual(['KeyI', 'ArrowUp']);
    expect(cfg.input.moveUp[0]).toBe('KeyW');
  });

  it('다른 동작이 쓰던 키를 고르면 두 키를 맞바꾼다', () => {
    const over = rebind(cfg.input, {}, 'earphones', 'KeyF');
    const b = withOverrides(cfg.input, over);
    expect(b.earphones[0]).toBe('KeyF');
    expect(b.interact[0]).toBe('KeyE');
    // 원래대로 돌리면 바꾼 기록이 남지 않는다
    expect(rebind(cfg.input, over, 'earphones', 'KeyE')).toEqual({});
  });

  it('아무 순서로 바꿔도 같은 키를 두 동작이 갖지 않는다', () => {
    let over = {};
    for (const [a, code] of [['interact', 'KeyG'], ['map', 'KeyF'], ['sprint', 'KeyQ'], ['phone', 'KeyG'], ['moveUp', 'Tab']] as const) over = rebind(cfg.input, over, a, code);
    const b = withOverrides(cfg.input, over);
    const firsts = REBINDABLE.map((a) => b[a][0]!);
    expect(new Set(firsts).size).toBe(firsts.length);
  });

  it('메뉴에서 쓰는 키에는 줄 수 없고, 저장된 잘못된 값은 버린다', () => {
    for (const c of ['Escape', 'Enter', 'Space', 'Digit1', 'KeyP', 'KeyO', 'ArrowUp', 'F5']) expect(canBind(c)).toBe(false);
    expect(rebind(cfg.input, {}, 'map', 'Escape')).toEqual({});
    expect(cleanOverrides({ map: 'KeyI', nope: 'KeyK', interact: 3, confirm: 'KeyK', phone: 'Escape' })).toEqual({ map: 'KeyI' });
  });

  it('바꿀 수 있는 동작의 기본 키가 서로 겹치지 않는다', () => {
    const codes = REBINDABLE.map((a) => cfg.input[a][0]!);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(canBind(c)).toBe(true);
  });
});

describe('문구 속 키 이름', () => {
  const b = withOverrides(cfg.input, { interact: 'KeyI' });
  const kb = (c: string) => keyName(boundCode(c, b));

  it('키보드면 바꾼 키로 바꿔 끼운다', () => {
    expect(relabel('[F] 말하기', kb)).toBe('[I] 말하기');
    expect(relabel('[Q/E] 태도', kb)).toBe('[Q/E] 태도');
  });

  it('게임패드면 있는 버튼만 남기고, 없으면 원래 글자를 둔다', () => {
    const pad = (c: string) => ({ KeyF: 'A', ArrowUp: '✚↑', ArrowDown: '✚↓' })[c] ?? null;
    expect(relabel('[F/Enter] 사기 · [↑↓] 고르기 · [R] 다시', pad)).toBe('[A] 사기 · [✚↑✚↓] 고르기 · [R] 다시');
  });

  it('이름표 같은 대괄호는 건드리지 않는다', () => {
    expect(relabel('[행인] [1분만요]', () => 'X')).toBe('[행인] [1분만요]');
  });
});

describe('게임패드 배치', () => {
  const known = new Set(inputActions.flatMap((a) => cfg.input[a]));
  const extra = new Set(['Enter', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyS', 'KeyD', 'KeyH', 'KeyJ', 'KeyZ']);
  it('모든 버튼이 게임이 아는 키를 낸다', () => {
    for (const [ctx, layout] of Object.entries(cfg.gamepad.contexts)) {
      for (const code of Object.values(layout)) expect(code.startsWith('#slot') || known.has(code) || extra.has(code), `${ctx}: ${code}`).toBe(true);
    }
  });

  const need: Record<string, string[]> = {
    free: ['KeyF', 'KeyE', 'KeyQ', 'KeyC', 'KeyX', 'KeyV', 'Tab', 'KeyM', 'KeyG', 'KeyB', 'ShiftLeft'],
    dialogue: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Space', 'KeyT', 'KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'KeyC'],
    speech: ['Space', 'ShiftLeft'],
    work: ['Space', 'Digit1', 'Digit2', 'Escape'],
    piano: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'Escape'],
    phone: ['ArrowUp', 'ArrowDown', 'Enter', 'Backspace', 'Tab'],
    list: ['ArrowUp', 'ArrowDown', 'KeyF', 'Escape'],
  };
  it('상황마다 필요한 조작이 빠짐없이 있다', () => {
    for (const [ctx, codes] of Object.entries(need)) for (const c of codes) expect(padButtonFor(cfg.gamepad, ctx as PadContext, false, c), `${ctx}: ${c}`).not.toBeNull();
  });

  it('전화가 울리면 어느 상황에서든 받고 거절할 수 있다', () => {
    for (const c of ['KeyY', 'KeyN', 'KeyU']) {
      expect(padButtonFor(cfg.gamepad, 'free', true, c)).not.toBeNull();
      expect(padButtonFor(cfg.gamepad, 'free', false, c)).toBeNull();
    }
  });

  it('메뉴가 열려 있으면 배치 대신 초점을 옮긴다', () => {
    const base = { menuOpen: false, mapOpen: false, phoneOpen: false, qte: false, mode: 'free' };
    expect(padContext(base)).toBe('free');
    expect(padContext({ ...base, menuOpen: true })).toBeNull();
    expect(padContext({ ...base, phoneOpen: true })).toBe('phone');
    // 폰을 연 채 붙잡혀도 대화 버튼이 먼저
    expect(padContext({ ...base, phoneOpen: true, mode: 'dialogue' })).toBe('dialogue');
    expect(padButtons.length).toBe(16);
  });
});

describe('설정·메뉴 문구', () => {
  it('바꿀 수 있는 모든 동작에 이름이 있다 (한·영)', () => {
    for (const c of [cfg, en]) for (const a of REBINDABLE) expect(c.text[`ctl.${a}`], a).toBeDefined();
  });

  it('만든 사람들의 모든 글이 있다', () => {
    for (const c of [cfg, en]) {
      for (const s of c.credits.sections) {
        expect(c.text[s.titleKey]).toBeDefined();
        for (const l of s.lines) if (typeof l !== 'string') expect(c.text[l.key]).toBeDefined();
      }
      expect(c.text[c.credits.closingKey]).toBeDefined();
    }
  });
});

describe('타이틀 장면', () => {
  it('내가 서 있는 자리는 걸을 수 있는 칸이고, 카메라는 도시 안에 있다', () => {
    const s = new GameSession(cfg, undefined, { vacation: true, practiced: true });
    for (const shot of cfg.titleScene.shots) {
      if (shot.hero) expect(s.world.map.walkable(Math.floor(shot.hero.at[0]), Math.floor(shot.hero.at[1])), shot.id).toBe(true);
      for (const [x, y] of [shot.from, shot.to]) expect(s.world.map.areaAt(x, y), shot.id).toBeDefined();
    }
  });

  it('행인은 걷지만 나에게는 아무 자극도 없다', () => {
    const s = new GameSession(cfg, undefined, { vacation: true, practiced: true });
    s.npcs = [];
    s.poseAmbient(parseTime('18:00'), false, { pos: { x: 163.5, y: 73.6 }, facing: 0, earphones: true }, { x: 163, y: 70 });
    const battery = s.snapshot.battery;
    for (let i = 0; i < 60 * 20; i++) s.stepAmbient(1 / 60, { x: 163, y: 70 });
    expect(s.snapshot.battery).toBe(battery);
    expect(s.snapshot.tension).toBe(0);
    expect(s.mode.kind).toBe('free');
    expect(s.player.pos).toEqual({ x: 163.5, y: 73.6 });
  });
});

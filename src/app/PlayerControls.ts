import type { Input } from '../core/Input';
import type { Controls, GameSession } from '../gameplay/GameSession';
import type { Renderer } from '../presentation/Renderer';
import { replies, stances, type DialogueStance, type ExcuseId } from '../sim/DialogueBattle';
import type { GameUI } from '../presentation/ui/GameUI';

const PIANO = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ'] as const;
const PREPS = ['mirror', 'coffee', 'cat', 'early'] as const;
const ITEMS = ['useItem1', 'useItem2', 'useItem3', 'useItem4', 'useItem5', 'useItem6', 'useItem7', 'useItem8'] as const;

/** Esc를 그 자리에서 쓰는 모드 (그만두기). 나머지에서는 Esc가 일시정지다 */
export function usesEscape(mode: GameSession['mode']): boolean {
  switch (mode.kind) {
    case 'piano':
    case 'rest':
    case 'priceTag':
    case 'laundry':
    case 'shop':
    case 'metroMenu':
    case 'work':
      return true;
    case 'bus':
      return mode.phase === 'waiting';
    default:
      return false;
  }
}

/** 키보드·마우스·게임패드·터치 입력과 화면 버튼을 한 프레임의 조작(Controls)으로 모은다 */
export class PlayerControls {
  /** 화면 버튼으로 고른 것 (다음 프레임에 전달) */
  private stance: DialogueStance | null = null;
  private excuse: ExcuseId | null = null;
  private pingId: number | null = null;
  private mute = false;
  private breath = false;
  private prep: string | null = null;

  constructor(
    private readonly input: Input,
    private readonly ui: GameUI,
    private readonly renderer: Renderer,
  ) {
    ui.onDialogueStance = (st) => (this.stance = st);
    ui.onDialogueExcuse = (id) => (this.excuse = id);
    ui.onWorkPing = (id) => (this.pingId = id);
    ui.onWorkMute = () => (this.mute = true);
    ui.onSpeechBreath = () => (this.breath = true);
    ui.onMorningPrep = (id) => (this.prep = id);
  }

  read(s: GameSession): Controls {
    const input = this.input;
    const mode = s.mode.kind;
    const move = { x: 0, y: 0 };
    if (input.isDown('moveLeft')) move.x -= 1;
    if (input.isDown('moveRight')) move.x += 1;
    if (input.isDown('moveUp')) move.y -= 1;
    if (input.isDown('moveDown')) move.y += 1;
    // 스틱(터치·게임패드): 기울인 만큼 걷고, 끝까지 밀면 달린다
    const stick = input.stick;
    let stickRun = false;
    if (stick && (stick.x !== 0 || stick.y !== 0)) {
      move.x = stick.x;
      move.y = stick.y;
      stickRun = Math.hypot(stick.x, stick.y) > 0.95;
    }
    const keyed = mode === 'dialogue' || mode === 'work';
    let reply: Controls['reply'] = null;
    if (keyed) {
      (['reply1', 'reply2', 'reply3', 'reply4'] as const).forEach((a, i) => {
        if (input.wasPressed(a)) reply = replies[i]!;
      });
    }
    let note: number | null = null;
    if (mode === 'piano') PIANO.forEach((code, i) => input.codePressed(code) && (note = i));
    let slot: number | null = null;
    if (mode === 'seated') ['Digit1', 'Digit2', 'Digit3'].forEach((code, i) => input.codePressed(code) && (slot = i));

    let useItem: number | null = null;
    if (!keyed && mode !== 'dayIntro') ITEMS.forEach((a, i) => input.wasPressed(a) && (useItem = i));
    // 게임패드: 십자키로 가방 칸을 고르고 쓴다
    if (input.codePressed('#slotPrev')) this.ui.slotCursor -= 1;
    if (input.codePressed('#slotNext')) this.ui.slotCursor += 1;
    this.ui.slotCursor = Math.max(0, Math.min(s.bagSlots().length - 1, this.ui.slotCursor));
    if (input.codePressed('#slotUse') && s.bagSlots().length > 0) useItem = this.ui.slotCursor;

    // 아침 준비: [1]~[4]
    let morningPrep = this.prep;
    if (mode === 'dayIntro' && !morningPrep) PREPS.forEach((id, i) => input.codePressed(`Digit${i + 1}`) && (morningPrep = id));
    // 대화 태도 전환: [Q/E], 핑계 카드: [Z/X/C]
    let stance = this.stance;
    let excuse = this.excuse;
    if (s.mode.kind === 'dialogue') {
      const cur = stances.indexOf(s.mode.battle.stance);
      if (!stance && input.codePressed('KeyQ')) stance = stances[Math.max(0, cur - 1)]!;
      else if (!stance && input.codePressed('KeyE')) stance = stances[Math.min(stances.length - 1, cur + 1)]!;
      if (!excuse && input.codePressed('KeyZ')) excuse = 'restroom';
      else if (!excuse && input.codePressed('KeyX')) excuse = 'call';
      else if (!excuse && input.codePressed('KeyC')) excuse = 'bus';
    }
    const workPingId = this.pingId;
    const workMute = this.mute || (mode === 'work' && input.wasPressed('reply2'));
    const speechBreath = this.breath || (mode === 'speech' && (input.codePressed('ShiftLeft') || input.codePressed('ShiftRight')));
    this.stance = null;
    this.excuse = null;
    this.pingId = null;
    this.mute = false;
    this.breath = false;
    this.prep = null;

    const phoneOpen = s.phoneOpen;
    const menuOpen = phoneOpen || mode === 'shop' || mode === 'metroMenu';
    const talking = mode === 'dialogue';
    const escape = input.wasPressed('pause');
    return {
      move: phoneOpen ? { x: 0, y: 0 } : move,
      sprint: input.isDown('sprint') || stickRun,
      aim: this.aim(s),
      interactPressed: input.wasPressed('interact'),
      interactHeld: input.isDown('interact'),
      earphonesPressed: !talking && input.wasPressed('earphones'),
      phonePretend: !talking && input.isDown('phonePretend'),
      cover: !talking && input.isDown('coverCheeks'),
      eyesClosed: !talking && input.isDown('closeEyes'),
      maskPressed: input.wasPressed('mask'),
      useItem,
      reply,
      smile: input.isDown('smile'),
      spacePressed: input.codePressed('Space'),
      sos: input.wasPressed('sos'),
      confirm: input.wasPressed('confirm'),
      accept: input.wasPressed('accept'),
      decline: input.wasPressed('decline'),
      textInstead: input.wasPressed('textInstead'),
      // 폰을 열어 둔 채 Esc면 폰을 닫는다
      phoneToggle: input.wasPressed('phone') || (escape && phoneOpen && mode === 'free'),
      menuNav: menuOpen ? (input.codePressed('ArrowUp') || input.codePressed('KeyW') ? -1 : input.codePressed('ArrowDown') || input.codePressed('KeyS') ? 1 : 0) : 0,
      phoneReply: menuOpen && input.codePressed('Enter'),
      phoneIgnore: menuOpen && input.codePressed('Backspace'),
      note,
      slot,
      retry: input.codePressed('KeyR'),
      leave: input.wasPressed('leave'),
      cancel: escape,
      justPass: mode === 'free' && input.wasPressed('justPass'),
      fakeCall: mode === 'free' && input.wasPressed('fakeCall'),
      stance,
      excuse,
      workMute,
      workPingId,
      speechBreath,
      morningPrep,
    };
  }

  /** 바라보는 방향: 오른쪽 스틱 → 최근에 움직인 마우스 → 없으면 이동 방향 */
  private aim(s: GameSession): number | null {
    const { look, mouse, mouseActive } = this.input;
    if (look !== null) return look;
    if (!mouse || !mouseActive) return null;
    const p = s.player.pos;
    const world = this.renderer.screenToWorld(mouse.x, mouse.y);
    if (world) return Math.atan2(world.y - p.y, world.x - p.x);
    const pp = this.renderer.camera.toScreen(p);
    return Math.atan2(mouse.y - pp.y, mouse.x - pp.x);
  }
}

/** 아직 소비되지 않은 눌림(prev)과 새 입력(next)을 합친다 */
export function mergePressed(prev: Controls, next: Controls): Controls {
  const out: Controls = { ...next };
  for (const key of Object.keys(prev) as (keyof Controls)[]) {
    if (prev[key] === true && !next[key]) (out as unknown as Record<string, unknown>)[key] = true;
  }
  out.reply = next.reply ?? prev.reply;
  out.note = next.note ?? prev.note;
  out.slot = next.slot ?? prev.slot;
  out.useItem = next.useItem ?? prev.useItem;
  out.menuNav = next.menuNav || prev.menuNav;
  out.stance = next.stance ?? prev.stance;
  out.excuse = next.excuse ?? prev.excuse;
  out.workPingId = next.workPingId ?? prev.workPingId;
  out.morningPrep = next.morningPrep ?? prev.morningPrep;
  return out;
}

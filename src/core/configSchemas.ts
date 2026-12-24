import { z } from 'zod';
import { lifeStatIds } from '../sim/LifeStats';

// /data JSON 설정의 스키마. 브라우저(게임)와 Node(도구·테스트) 양쪽에서 쓰므로 순수 TS로 유지한다.

const positive = z.number().positive();
const ratio = z.number().min(0).max(1);
const nonNegative = z.number().min(0);
const unit = z.number().min(0).max(1);
const vec2 = z.tuple([z.number(), z.number()]);
const rect = z.tuple([z.number(), z.number(), positive, positive]);
const hhmm = z.string().regex(/^\d{1,2}:\d{2}$/, 'HH:MM 형식이어야 합니다');
/** 이야기 조건: 지난 날들에 생긴 이야기 표지. "flag"는 있어야, "!flag"는 없어야, "count>=N"은 N 이상 (data/story.json) */
const storyIf = z.array(z.string().regex(/^(!?[\w.]+|[\w.]+>=\d+)$/, '이야기 표지는 영문·숫자·점, 없어야 하면 앞에 !, 셈은 이름>=N'));
const lifeDelta = z.object(Object.fromEntries(lifeStatIds.map((id) => [id, z.number().optional()])) as Record<
  (typeof lifeStatIds)[number],
  z.ZodOptional<z.ZodNumber>
>);

// ───── 입력 ─────
export const inputActions = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'sprint',
  'interact',
  'earphones',
  'phonePretend',
  'coverCheeks',
  'closeEyes',
  'phone',
  'map',
  'useItem1',
  'useItem2',
  'useItem3',
  'useItem4',
  'useItem5',
  'useItem6',
  'useItem7',
  'useItem8',
  'mask',
  'reply1',
  'reply2',
  'reply3',
  'reply4',
  'smile',
  'sos',
  'confirm',
  'accept',
  'decline',
  'textInstead',
  'pause',
  'menu',
  'options',
  'toggleHints',
  'toggleDebug',
  'leave',
  'justPass',
  'fakeCall',
] as const;
export type InputAction = (typeof inputActions)[number];

export const inputConfigSchema = z.object(
  Object.fromEntries(inputActions.map((a) => [a, z.array(z.string()).min(1)])) as Record<InputAction, z.ZodArray<z.ZodString>>,
);
export type InputConfig = z.infer<typeof inputConfigSchema>;

// ───── 게임패드 ─────
export const padButtons = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'] as const;
export type PadButton = (typeof padButtons)[number];
const weighted = z.array(z.tuple([z.string(), positive])).min(1);
const colors = z.array(z.string()).min(1);

/** 3D 도시 꾸미기 (data/dressing.json): 가로수·화단·가게 앞·건물 벽·지붕·차. 판정에는 영향이 없다 */
export const dressingSchema = z.object({
  seed: z.number().int(),
  /** 가로수: 간격(칸), 연석에서 떨어진 거리, 길마다 고르는 색 묶음(street)과 공원 나무 색(park) */
  trees: z.object({ spacing: z.number().int().min(3), curbOffset: positive, /** 넓은 광장의 나무 격자 간격 */ plaza: z.number().int().min(5), palettes: z.object({ street: z.array(colors).min(1), park: colors }) }),
  /** 풀밭 한 칸마다 생길 확률 */
  grass: z.object({ tuft: ratio, tall: ratio, flower: ratio, flowerPatch: ratio, rock: ratio, leaves: ratio }),
  flowerColors: colors,
  leafColors: colors,
  /** 건물 바깥벽: 창 간격, 창을 비울 확률, 불 켜진 창·꽃 상자 비율, 벽에 붙는 것들 */
  facade: z.object({ windowEvery: z.number().int().min(2), windowSkip: ratio, lit: ratio, flowerBox: ratio, pipe: ratio, aircon: ratio, poster: ratio }),
  shopFront: z.object({ aboard: ratio, planter: ratio, boxes: ratio, parasol: ratio }),
  alley: z.object({ poleEvery: z.number().int().min(4), clutter: ratio }),
  /** 실내: 북쪽 벽 장식(칸 간격·비율)과 구석 화분 */
  interior: z.object({ wallEvery: z.number().int().min(2), wall: ratio, plant: ratio, wallKinds: z.array(z.string()).min(1), homeWall: z.array(z.string()).min(1), colors }),
  /** 손으로 놓는 장식 (집의 러그·스탠드·캣타워). 판정에는 영향이 없다 */
  placed: z.array(z.object({ model: z.string(), x: z.number(), y: z.number(), h: z.number().optional(), rot: z.number().optional(), scale: z.union([positive, z.tuple([positive, positive, positive])]).optional(), tint: z.string().optional() })),
  hedge: ratio,
  reeds: ratio,
  ducks: z.object({ every: z.number().int().min(8), colors }),
  parking: z.object({ slot: positive, chance: ratio }),
  /** 건물마다 하나씩 고르는 벽 색과 무늬 */
  walls: z.array(z.object({ color: z.string(), pattern: z.enum(['plain', 'brick', 'panel', 'siding']) })).min(1),
  roofs: colors,
  /** 지붕 위 물건: 이만큼(칸)마다 한 자리, 채울 비율 */
  roofItems: z.object({ cell: positive, density: ratio }),
  /** 지나다니는 차 */
  traffic: z.object({
    max: z.number().int().min(0),
    /** 차로 100칸마다 몇 대 */
    perHundred: nonNegative,
    nightFactor: ratio,
    speed: z.tuple([positive, positive]),
    accel: positive,
    /** 앞차와 띄우는 거리 (칸) */
    gap: positive,
    radius: positive,
    /** 교차로 신호가 바뀌는 간격 (초) */
    signalSec: positive,
    kinds: weighted,
    colors,
    taxi: z.string(),
    truck: z.string(),
    scooter: z.string(),
  }),
});
export type DressingConfig = z.infer<typeof dressingSchema>;

// ───── 소리 (data/audio.json, data/music.json) ─────
/** ui: 메뉴, world: 바깥(이어폰에 가려짐), alert: 벨·노크, inner: 몸 안, keys: 맑은 울림 */
export const soundBuses = ['ui', 'world', 'alert', 'inner', 'keys'] as const;
export type SoundBus = (typeof soundBuses)[number];
/** 소리 한 겹. freq가 여럿이면 되풀이할 때마다 차례로 */
const soundLayerSchema = z.object({
  wave: z.enum(['sine', 'triangle', 'saw', 'noise']),
  freq: z.union([positive, z.array(positive).min(1)]).optional(),
  /** 끝날 때의 음높이 (미끄러짐) */
  to: positive.optional(),
  at: nonNegative.default(0),
  sec: positive,
  attack: positive.default(0.005),
  gain: positive,
  lowpass: positive.optional(),
  lowpassTo: positive.optional(),
  bandpass: z.tuple([positive, positive]).optional(),
  repeat: z.number().int().min(1).default(1),
  every: nonNegative.default(0),
  /** 울릴 때마다 음높이가 이만큼(비율) 달라진다 */
  spread: ratio.default(0),
});
export type SoundLayer = z.infer<typeof soundLayerSchema>;
const soundSchema = z.object({
  about: z.string(),
  bus: z.enum(soundBuses),
  /** public/audio/ 아래의 음원 파일. 있으면 합성음 대신 쓴다 */
  file: z.string().optional(),
  gain: positive.default(1),
  /** 이보다 자주 울리지 않는다 */
  minGapSec: nonNegative.default(0),
  layers: z.array(soundLayerSchema),
});
export type SoundDef = z.infer<typeof soundSchema>;
export const audioEventsSchema = z.object({
  /** 바닥 타일 → 발소리 */
  steps: z.record(z.string(), z.string()),
  /** 혼자만의 틈에 쓰는 물건 → 되풀이해 들리는 소리 */
  items: z.record(z.string(), z.string()),
  /** 말소리: 간격, 사람마다 다른 높이의 범위(Hz), 음절이 울릴 확률 */
  voice: z.object({ everySec: positive, low: positive, high: positive, chance: ratio }),
  /** 이 자극이 있는 바깥에서 지나가는 차 소리 */
  carPass: z.object({ stimulus: z.string(), everySec: z.tuple([positive, positive]) }),
  /** 문 위에 종이 달린 가게 */
  shopBell: z.array(z.string()),
  /** 게임 이벤트(뒤의 *는 아무거나) → 소리. 먼저 맞는 것 하나, null이면 조용히 */
  on: z.array(z.tuple([z.string(), z.string().nullable()])),
  sounds: z.record(z.string(), soundSchema),
});
export type AudioEventsConfig = z.infer<typeof audioEventsSchema>;

const instrument = z.enum(['felt', 'ep', 'pluck', 'musicbox', 'mallet', 'bass', 'pad', 'flute', 'kick', 'brush', 'hat', 'shaker', 'rim', 'clap', 'ride']);
const musicLayerSchema = z
  .object({
    inst: instrument,
    gain: positive,
    pan: z.number().min(-1).max(1).default(0),
    /** 이 마디부터 이 마디 앞까지만 (0부터) */
    from: z.number().int().min(0).optional(),
    to: z.number().int().min(1).optional(),
    /** 음이 이만큼의 확률로 빠진다 (되풀이해도 똑같지 않게) */
    loose: ratio.default(0),
    oct: z.number().int().optional(),
    /** 음을 이만큼(박) 붙든다 */
    hold: positive.optional(),
    shift: z.number().int().optional(),
    center: z.number().int().optional(),
    // 연주 방식 (하나만)
    melody: z.array(z.string()).min(1).optional(),
    arp: z.string().optional(),
    comp: z.string().optional(),
    bass: z.string().optional(),
    hits: z.string().optional(),
    pad: z.number().int().optional(),
  })
  .refine((l) => [l.melody, l.arp, l.comp, l.bass, l.hits, l.pad].filter((x) => x !== undefined).length === 1, '연주 방식은 하나만 적는다');
export type MusicLayer = z.infer<typeof musicLayerSchema>;
const musicTrackSchema = z.object({
  about: z.string(),
  bpm: positive,
  beats: z.number().int().min(2).max(7),
  swing: ratio.default(0),
  gain: positive,
  /** 가게 스피커에서 나오는 음악: 이어폰에 가려지고, 긴장할수록 커진다 */
  diegetic: z.boolean().default(false),
  /** public/audio/ 아래의 음원 파일. 있으면 악보 대신 되풀이한다 */
  file: z.string().optional(),
  chords: z.string(),
  layers: z.array(musicLayerSchema).min(1),
});
export type MusicTrack = z.infer<typeof musicTrackSchema>;
const musicSceneSchema = z.object({
  /** title 또는 게임 모드 */
  screen: z.array(z.string()).optional(),
  sanctuary: z.boolean().optional(),
  kind: z.enum(['outdoor', 'indoor', 'home']).optional(),
  layer: z.string().optional(),
  area: z.array(z.string()).optional(),
  from: hhmm.optional(),
  to: hhmm.optional(),
  track: z.string().nullable(),
});
export type MusicScene = z.infer<typeof musicSceneSchema>;
export const musicSchema = z
  .object({
    volume: positive,
    fadeSec: positive,
    /** 장면이 바뀐 채 이만큼 이어져야 곡을 바꾼다 (문턱을 오갈 때 끊기지 않게) */
    settleSec: nonNegative,
    humanize: z.object({ timeSec: nonNegative, vel: ratio }),
    /** 긴장하면 음악이 묻힌다: 작아지는 몫, 맑을 때·묻혔을 때의 로우패스, 이어폰을 끼면 커지는 배율, 가게 음악은 반대로 커지는 몫 */
    calm: z.object({ stressCut: ratio, clearHz: positive, buriedHz: positive, earphones: positive, diegeticStress: nonNegative }),
    reverb: ratio,
    /** 위에서부터 처음 맞는 것 */
    scenes: z.array(musicSceneSchema).min(1),
    tracks: z.record(z.string(), musicTrackSchema),
  })
  .superRefine((m, ctx) => {
    for (const s of m.scenes) if (s.track && !m.tracks[s.track]) ctx.addIssue({ code: 'custom', message: `없는 곡: ${s.track}` });
  });
export type MusicConfig = z.infer<typeof musicSchema>;

/** always: 늘, call: 전화가 울리는 동안 겹쳐서, 나머지는 상황마다 하나 */
export const padContexts = ['always', 'call', 'free', 'phone', 'map', 'dialogue', 'speech', 'work', 'piano', 'seated', 'qte', 'list', 'peek', 'wait'] as const;
export type PadContext = (typeof padContexts)[number];
const padLayoutSchema = z.partialRecord(z.enum(padButtons), z.string());
export const gamepadConfigSchema = z.object({
  deadzone: z.number().min(0).max(0.6),
  /** 스틱을 이만큼 밀면 달린다 */
  runAt: z.number().min(0.5).max(1),
  menuRepeat: z.object({ firstSec: positive, nextSec: positive }),
  /** 진동 세기 (0~1): 진땀으로 손이 미끄러질 때, 기습 */
  rumble: z.object({ sweat: z.object({ strong: ratio, weak: ratio }), ambush: z.object({ ms: positive, strong: ratio, weak: ratio }) }),
  /** 상황 → 버튼 → 흉내 낼 키 (기본 키 기준). '#'으로 시작하면 아이템 막대 */
  contexts: z.object(Object.fromEntries(padContexts.map((c) => [c, padLayoutSchema])) as Record<PadContext, typeof padLayoutSchema>),
});
export type GamepadConfig = z.infer<typeof gamepadConfigSchema>;

// ───── 타이틀 장면·만든 사람들 ─────
export const titleSceneSchema = z.object({
  /** 장면이 바뀔 때 어두워졌다 밝아지는 시간 */
  fadeSec: positive,
  shots: z
    .array(
      z.object({
        id: z.string(),
        /** 카메라가 바라보는 바닥 점: from에서 to로 천천히 */
        from: vec2,
        to: vec2,
        sec: positive,
        /** 게임 속 시각 */
        time: hhmm,
        /** 나: 바닥 점과 바라보는 방향(도, 0 = 오른쪽, 90 = 아래). 없으면 보이지 않는다 */
        hero: z.object({ at: vec2, facingDeg: z.number(), earphones: z.boolean().optional() }).optional(),
        /** 1보다 작으면 더 멀리서 */
        zoom: positive.default(1),
        rain: z.boolean().optional(),
      }),
    )
    .min(1),
});
export type TitleSceneConfig = z.infer<typeof titleSceneSchema>;

export const creditsSchema = z.object({
  sections: z.array(z.object({ titleKey: z.string(), lines: z.array(z.union([z.string(), z.object({ key: z.string() })])) })),
  closingKey: z.string(),
});
export type CreditsConfig = z.infer<typeof creditsSchema>;

// ───── 밸런스 ─────
export const balanceConfigSchema = z.object({
  battery: z.object({
    max: positive,
    start: positive,
    outdoorDrainPerSec: nonNegative,
    safeRecoverPerSec: nonNegative,
    tiers: z
      .object({ tired: positive, danger: positive, critical: positive })
      .refine((t) => t.tired > t.danger && t.danger > t.critical, '구간은 tired > danger > critical 이어야 합니다'),
  }),
  /** 심리 상태 (src/sim/EnergyModel.ts): 자극 → 긴장·스트레스·당황·멘붕 → 에너지 소모 */
  psyche: z.object({
    max: positive,
    gain: z.object({ ambush: nonNegative, encounter: nonNegative, continuous: nonNegative, rumination: nonNegative }),
    hitEnergy: nonNegative,
    drain: z.object({ tension: nonNegative, stress: nonNegative, panic: nonNegative, meltdown: nonNegative }),
    decay: z.object({ tension: nonNegative, stress: nonNegative, panic: nonNegative }),
    decayDelaySec: z.object({ tension: nonNegative, stress: nonNegative, panic: nonNegative }),
    meltdown: z.object({ threshold: positive, risePerSec: nonNegative, decayPerSec: nonNegative }),
    symptomFrom: nonNegative,
  }),
  /** 에너지 0: 주저앉은 뒤 집에서 다시 일어난다 (시간이 흐르고 에너지 일부만) */
  respawn: z.object({ battery: positive, hours: nonNegative, latestTime: hhmm }),
  ambush: z.object({ freezeSec: nonNegative, shakeSec: nonNegative }),
  /** 업무 스트레스: 일하는 동안 긴장이 쌓이고(쌓이는 동안 가라앉지 않음), 답 못 한 메신저마다 더. 오후를 건너뛰면 그만큼 지쳐서 퇴근 */
  work: z.object({ pressureStressPerSec: nonNegative, pendingPingStressPerSec: nonNegative, bossPingMultiplier: positive, afternoonStress: nonNegative }),
  /** 조급함: 달리면 차오르고(fullAfterSec), 걸으면 천천히 가라앉는다(calmSec). 차 있는 만큼 스트레스가 오른다 */
  hurry: z.object({ fullAfterSec: positive, calmSec: positive, stressPerSec: nonNegative }),
  /**
   * 마을버스: intervalMin분마다 양 끝에서 출발, 1분에 tilesPerMin칸, 정류장마다 dwellMin분. 요금 fare.
   * 타고 있는 동안 군중 밀도 crowd(러시아워 crowdRush), acquaintanceChance 확률로 아는 사람이 같이 탄다(어색한 침묵)
   */
  bus: z.object({
    intervalMin: positive,
    tilesPerMin: positive,
    dwellMin: nonNegative,
    fare: nonNegative,
    crowd: nonNegative,
    crowdRush: nonNegative,
    acquaintanceChance: unit,
    /** 타고 가는 동안 시간이 이만큼 빨리 흐른다 (넓은 도시를 오가는 시간 압축) */
    rideTimeScale: positive,
  }),
  /** 지하철: 역 사이 minutesPerStop분, 요금 fare, 타는 동안 시간 압축 timeScale, 차 안 군중 */
  metro: z.object({ fare: nonNegative, minutesPerStop: positive, timeScale: positive, crowd: nonNegative, crowdRush: nonNegative }),
  /**
   * 공유 자전거: 대여소(bikeDock)에서 요금(fare)을 내고 탄다. 걷기의 speedMultiplier배.
   * 타는 동안 아무도 말을 걸 수 없지만 군중 속은 crowdScale배 더 긴장되고, 폰·먹기·우산은 못 쓴다. 건물에 들어서면 문 앞에 세운다
   */
  bike: z.object({ fare: nonNegative, speedMultiplier: positive, crowdScale: positive }),
  /** 이만큼(맨해튼 거리, 칸)보다 먼 NPC는 갱신하지 않는다 (넓은 도시 성능) */
  npcUpdateRange: positive,
  /** 난이도 '나는 이만큼 지친다': 자극이 마음을 올리는 배율, 첫날 아침 기운 */
  difficulty: z.array(z.object({ id: z.string(), nameKey: z.string(), descKey: z.string(), stimulusScale: positive, batteryStart: positive })).min(1),
  /** 연차: 한 주에 쓸 수 있는 날 수 (하루 시작 화면에서 [L]) */
  leave: z.object({ perWeek: z.number().int().min(0) }),
  /** 눈인사(nodOnly인 사람과 눈이 마주침): 이 거리 안에서 하루 한 번, 마음이 calm만큼 가라앉는다 */
  nod: z.object({ range: positive, calm: nonNegative }),
  recovery: z.object({
    homeLockedPerSec: nonNegative,
    allyNearPerSec: nonNegative,
    allyRange: positive,
    soloMeal: nonNegative,
    homeMeal: nonNegative,
    plansCancelled: nonNegative,
    benchPerSec: nonNegative,
    windowPerSec: nonNegative,
    /** 서점에서 책 구경 (배터리/초, 스트레스 감소/초) */
    booksPerSec: nonNegative,
    booksStressPerSec: nonNegative,
    petStressRelief: nonNegative,
    washStressRelief: nonNegative,
    hobbyStressRelief: nonNegative,
    /** 업무를 마치고 건너뛴 오후 (자리에서 혼자 보낸 시간) */
    workAfternoon: nonNegative,
  }),
  clock: z.object({
    minutesPerSecond: positive,
    rushHours: z.array(z.tuple([hhmm, hhmm])),
    rushCrowdMultiplier: positive,
  }),
  /** 화장실 칸·피팅룸: 노크가 시작되면(누가 기다린다) 회복이 멈추고, 같은 칸은 reuseMin(게임 분)이 지나야 다시 회복된다 */
  safe: z.object({ knockRepeatSec: positive, fittingAnswerSec: positive, reuseMin: nonNegative }),
  /** 근무 시간에 자리를 비우면(사무실 밖·화장실 칸에 숨음) everyMin(게임 분)마다 팀장님이 찾는다: 업무 평판 life.rewards.deskAway */
  deskAway: z.object({ areas: z.array(z.string()), everyMin: positive }),
  /** 코인세탁방: 기다리는 시간(실제 초), 게임 시계 진행(분), 생활 필수 보상 */
  laundry: z.object({ waitSec: positive, minutes: nonNegative, essentials: nonNegative }),
  rehearsal: z.object({ damageScale: unit, flushScale: unit }),
  personalSpace: z.object({ radius: positive, freezeSec: nonNegative, cooldownSec: nonNegative }),
  slipstream: z.object({ behindDist: positive, lateral: positive, crowdScale: unit }),
  /** 군중 밀도: 반경 안 행인 수 × perAgent (최대 max). 밀도만큼 긴장이 오르고, sustainFrom 이상이면 그동안 가라앉지 않는다 */
  crowdDensity: z.object({ radius: positive, perAgent: nonNegative, max: positive, stressPerSec: nonNegative, sustainFrom: nonNegative }),
  gaze: z.object({ range: positive }),
  sweat: z.object({ rumbleMs: nonNegative }),
  sos: z.object({ bondMin: nonNegative }),
  boss: z.object({ visitAfterIgnoredMessages: positive }),
  /** 능동 사회적 스텔스: 눈인사 지나치기(Just-Pass), 통화하는 척 위장(fakeCall), 환경 위장(blending) */
  stealth: z.object({
    justPassMinNotice: unit,
    justPassRange: positive,
    justPassCooldownSec: positive,
    justPassCalm: nonNegative,
    justPassFailPanic: nonNegative,
    fakeCallDurationSec: positive,
    fakeCallCooldownSec: positive,
    fakeCallRepeatPanic: nonNegative,
    blendRange: positive,
  }),
});
export type BalanceConfig = z.infer<typeof balanceConfigSchema>;

/** 회복 효과 (소모품·생활 행동 공용) */
const recoveryEffects = z.object({
  /** 배터리 회복량 */
  battery: nonNegative.optional(),
  /** 스트레스 감소량 */
  stress: nonNegative.optional(),
  /** 증상 강도 감소 (0~1) */
  flush: unit.optional(),
  migraine: unit.optional(),
  /** 차분함: sec초 동안 마음(심리 상태)이 초당 perSec씩 더 가라앉는다 */
  soothe: z.object({ perSec: positive, sec: positive }).optional(),
  /** 스트레스 내성: sec초 동안 자극이 심리 상태를 올리는 양 × scale */
  resist: z.object({ scale: unit, sec: positive }).optional(),
  /** "모두 사라져 버려~": 그 자리에서 곧장 집(잠근 안전지대)으로. 시간은 흐르지 않는다 */
  warpHome: z.boolean().optional(),
});
export type RecoveryEffects = z.infer<typeof recoveryEffects>;

/** 생활 행동 (data/chores.json): 고양이 밥, 설거지, 분리수거… 하루 한 번씩 */
export const choresConfigSchema = z.record(
  z.string(),
  z.object({ toastKey: z.string(), minutes: nonNegative, effects: recoveryEffects, life: lifeDelta.optional() }),
);
export type ChoresConfig = z.infer<typeof choresConfigSchema>;

/** 소모품과 상점 (data/items.json). 단축키 1~8은 가방에 든 순서(칸) */
export const itemsConfigSchema = z.object({
  /** 가방: 소모품을 합쳐서 이만큼만 들고 다닌다 */
  bagMax: z.number().int().min(1),
  consumables: z
    .array(
      z.object({
        id: z.string(),
        nameKey: z.string(),
        useKey: z.string(),
        icon: z.enum(['cup', 'snack', 'tumbler', 'can', 'bottle', 'pill', 'tea', 'patch', 'rice', 'sandwich', 'bread', 'banana', 'box', 'book', 'fidget', 'cream', 'flower', 'can', 'candy', 'jelly', 'vitamin', 'star']).optional(),
        effects: recoveryEffects,
        /** 혼자만의 틈: 이만큼(초) 멈춰 서서 천천히 먹거나 쓰고, 효과도 그동안 나눠 찬다. 움직이거나 말을 걸려 오면 그만둔다 */
        breakSec: positive.optional(),
        /** 나를 보는 사람이 없고 군중 속이 아닐 때만 효과가 찬다 (보이면 손이 멈춘다) */
        quiet: z.boolean().optional(),
        /** 위안 물건: 쓰고도 없어지지 않고 하루에 이만큼 쓸 수 있다 */
        usesPerDay: z.number().int().min(1).optional(),
      }),
    ),
  /** 쓰면 없어지지 않는 물건 (우산 등). 상점 품목 item에 소모품 대신 이 id를 쓸 수 있다 */
  gear: z.array(
    z.object({
      id: z.string(),
      nameKey: z.string(),
      icon: z.enum(['umbrella', 'earbuds', 'curtain', 'card']).optional(),
      /** 가지고 있는 동안 늘 붙는 효과 (기술과 같은 효과 이름) */
      effects: z.lazy(() => perkEffectsSchema).optional(),
    }),
  ),
  /** 상점·찬장·탕비실. price 0이면 무료, life는 돈 대신 쓰는 생활 지표(집 찬장), perDay는 하루에 챙길 수 있는 개수(탕비실) */
  shops: z.record(
    z.string(),
    z.object({
      titleKey: z.string(),
      stock: z.array(z.object({ item: z.string(), price: nonNegative, life: lifeDelta.optional(), perDay: z.number().int().min(1).optional() })).min(1),
      /**
       * 단골: 이야기 셈(counter)이 minVisits 이상이면 주문 대화 없이 "늘 드시던 걸로요?" (greetKey, 그날 처음 한 번).
       * 그 전에는 살 때마다 주문 자극(orderStimulus). 들른 날은 story.json의 bought:<가게> 규칙이 센다
       */
      regular: z.object({ counter: z.string(), minVisits: z.number().int().min(1), orderStimulus: z.string(), greetKey: z.string() }).optional(),
    }),
  ),
});
export type ItemsConfig = z.infer<typeof itemsConfigSchema>;
export type ConsumableDef = ItemsConfig['consumables'][number];

export const stimulusTableSchema = z.record(
  z.string(),
  z
    .object({
      kind: z.enum(['ambush', 'continuous', 'encounter', 'rumination']),
      channel: z.enum(['auditory', 'visual', 'social']),
      damage: nonNegative.optional(),
      ratePerSec: nonNegative.optional(),
      durationSec: positive.optional(),
    })
    .refine(
      (s) =>
        s.kind === 'ambush' || s.kind === 'encounter'
          ? s.damage !== undefined
          : s.ratePerSec !== undefined && (s.kind !== 'rumination' || s.durationSec !== undefined),
      '기습·대면형은 damage, 지속형은 ratePerSec, 내면형은 ratePerSec+durationSec가 필요합니다',
    ),
);
export type StimulusTableConfig = z.infer<typeof stimulusTableSchema>;

export const somaticConfigSchema = z.object({
  flush: z.object({
    gazeCount: positive,
    gazeRisePerSec: nonNegative,
    decayPerSec: nonNegative,
    coverDecayPerSec: nonNegative,
    refusal: unit,
    slip: unit,
    remarkThreshold: unit,
  }),
  migraine: z.object({ onsetSec: nonNegative, risePerSec: nonNegative, decayPerSec: nonNegative, eyesClosedDecayPerSec: nonNegative }),
  stutter: z.object({ panic: nonNegative }),
  sweat: z.object({ stress: nonNegative, sustainSec: nonNegative, slipChance: unit }),
  remedies: z.object({ washFaceStressRelief: nonNegative }),
});
export type SomaticFileConfig = z.infer<typeof somaticConfigSchema>;

const contactSchema = z.object({
  nameKey: z.string(),
  answerStimulus: z.string(),
  answer: lifeDelta,
  avoid: lifeDelta,
  texted: lifeDelta,
  reply: lifeDelta,
  readIgnored: lifeDelta,
  unread: lifeDelta,
  escalation: z.string().optional(),
  ally: z.boolean().optional(),
  /** 알림을 꺼 둔 단톡방: 와도 울리지 않고 화면을 가리지 않으며, 안 읽어도 아무 일 없다. 폰을 열면 읽을 수 있다 */
  muted: z.boolean().optional(),
});

export const lifeConfigSchema = z.object({
  stats: z.object({
    max: positive,
    start: z.object(Object.fromEntries(lifeStatIds.map((id) => [id, nonNegative])) as Record<(typeof lifeStatIds)[number], typeof nonNegative>),
    startMoney: nonNegative,
    escalateAfter: positive,
    /** 생활 지표가 이 값보다 낮으면 메모에 '이렇게 하면 오른다' 안내 */
    lowTipBelow: nonNegative,
    /** 높을수록 덜 오른다: from 위에서는 오르는 양이 max에 가까울수록 keep배까지 줄어든다 (후반에 지표가 꽉 차 회피의 대가가 사라지지 않게) */
    softCap: z.object({ from: nonNegative, keep: z.number().min(0).max(1) }).optional(),
  }),
  contacts: z.record(z.string(), contactSchema),
  settlement: z.object({
    dailyDecay: lifeDelta,
    dailyCost: z.object({ money: nonNegative, unpaidEssentials: z.number() }),
    weekly: z.object({ goodIncome: nonNegative, goodBonusMoney: nonNegative, badIncomeDelta: z.number() }),
    /** 월말(토요일): 월세. 못 내면 주거 안정 감소 */
    monthEnd: z.object({ rent: nonNegative, unpaidHousingDelta: z.number() }),
    /** 월급날(하루 데이터 flags.payday, 그날 아침): 기본급 + 소득 지표 1당 가산. 한 주 동안 나눠 쓰고 토요일 월세를 남겨야 한다 */
    payday: z.object({ salaryBase: nonNegative, salaryPerIncome: nonNegative }),
  }),
  night: z.object({
    baseMax: positive,
    minMax: positive,
    stressPenaltyPerPoint: nonNegative,
    ruminationPenalty: nonNegative,
    hobbyBonus: nonNegative,
    lateFrom: hhmm,
    latePenaltyPerHour: nonNegative,
    housingLow: nonNegative,
    housingLowPenalty: nonNegative,
    essentialsLow: nonNegative,
    essentialsLowPenalty: nonNegative,
    /** 한 주의 피로: startAfterDay일째 밤부터 지난 날 하나마다 다음 날 상한 −perDay (주말이 다가올수록 이미 지쳐 있다) */
    weekFatigue: z.object({ perDay: nonNegative, startAfterDay: z.number().int().min(0) }).optional(),
  }),
  rewards: z.object({
    workDone: lifeDelta,
    workPerTask: nonNegative,
    /** 업무 중 메신저: 보낸 사람마다 답했을 때·놓쳤을 때 (팀장님은 크게, 단톡 잡담은 안 읽어도 괜찮다) */
    workPing: z.record(z.enum(['boss', 'team', 'hr']), z.object({ replied: lifeDelta, ignored: lifeDelta })),
    late: lifeDelta,
    groceries: lifeDelta,
    homeMealEssentials: z.number(),
    allyMeet: lifeDelta,
    mandatorySkipped: lifeDelta,
    /** 근무 시간에 자리를 오래 비움 (balance.deskAway) */
    deskAway: lifeDelta,
  }),
});
export type LifeConfig = z.infer<typeof lifeConfigSchema>;

export const skillsConfigSchema = z.object({
  earphones: z.object({ auditoryMultiplier: unit, lowpassHz: positive, ambushChanceMultiplier: positive, backApproachTapChance: unit }),
  phonePretend: z.object({ blocksEyeContact: z.boolean(), moveMultiplier: unit, viewNarrow: unit }),
  coverCheeks: z.object({ moveMultiplier: unit }),
  closeEyes: z.object({ moveMultiplier: unit }),
  hide: z.object({ noticeMultiplier: unit }),
  mask: z.object({ hidesFlush: z.boolean(), stuffyStressPerSec: nonNegative }),
});
export type SkillsConfig = z.infer<typeof skillsConfigSchema>;

export const playerConfigSchema = z.object({
  walkSpeed: positive,
  runSpeed: positive,
  radius: positive,
  interactRange: positive,
  runNoiseMultiplier: positive,
  stairsFatigue: nonNegative,
});
export type PlayerConfig = z.infer<typeof playerConfigSchema>;

export const presentationConfigSchema = z.object({
  camera: z.object({
    tilePx: positive,
    followLerp: positive,
    dangerZoomOut: unit,
    dangerStretch: unit,
    shakePx: nonNegative,
    heartbeatPulse: nonNegative,
  }),
  fx: z.object({
    stressVignette: unit,
    redTint: z.string(),
    tiredDesaturation: unit,
    criticalTunnel: unit,
    lightRadiusTiles: positive,
    lightRadiusCritical: positive,
    wallCloseIn: unit,
    burnoutFadeSec: positive,
    chromaticPx: nonNegative,
    migraineBlurPx: nonNegative,
    flushHeight: unit,
    homeAmber: unit,
    gazeLineAlpha: unit,
    soundRings: z.boolean(),
    /** NPC 시야 콘: 안쪽 채움, 테두리 불투명도 */
    viewConeAlpha: unit,
    viewConeEdgeAlpha: unit,
    /** 상호작용 지점·목표 표식이 보이는 거리 (칸) */
    markerRange: positive,
    /** 은신·세이프 지점이 보이는 거리 (칸) */
    zoneRange: positive,
  }),
  /** 해 질 녘: duskStart~duskEnd 사이에 어두워진다. 실내·가로등·창문은 밝게 남는다 */
  night: z.object({ duskStart: hhmm, duskEnd: hhmm, darkness: unit, lampRadius: positive, rainOvercast: unit }),
  /** 배경 연출: 지붕, 구름 그림자, 비둘기, 시간대 빛깔 (src/presentation/draw/ambient.ts) */
  ambient: z.object({
    roofFadeSec: positive,
    cloudAlpha: unit,
    cloudSpeed: nonNegative,
    pigeonFlocks: z.array(z.object({ at: vec2, count: z.number().int().min(1) })),
    pigeonScareRadius: positive,
    pigeonRunScareRadius: positive,
    pigeonReturnSec: positive,
    timeTint: z.array(z.object({ at: hhmm, color: z.string().regex(/^#[0-9a-fA-F]{6}$/), alpha: unit })),
  }),
  /** 사람 그리기 (src/presentation/draw/people.ts) */
  people: z.object({ visualScale: positive }),
  /** 3D 시점 시제품 (src/presentation/three/Scene3D.ts, Three.js): 지정한 층만. 높이는 view25d.heights를 같이 쓴다 */
  view3d: z
    .object({
      layers: z.array(z.string()),
      fov: positive,
      /** 카메라가 내려다보는 각도 (90 = 바로 위) */
      pitchDeg: z.number().min(20).max(89),
      /** 카메라와 바라보는 점 사이 거리 (칸) */
      distance: positive,
      /** Danger 이하에서 카메라가 이만큼 배로 멀어진다 */
      dangerDistance: positive,
      dangerGrow: nonNegative,
      personHeight: positive,
      shadows: z.boolean(),
      /** 플레이어 앞(카메라 쪽)에서 비쳐 보이게 할 벽·나무의 깊이·폭 (칸) */
      cutawayDepth: positive,
      cutawayWidth: positive,
      /** 플레이어를 가리는 벽·가구·수관의 불투명도 (0 = 안 보임) */
      occluderAlpha: z.number().min(0).max(1),
      /** 층마다 벽(tall 타일) 높이 배율. 지상 건물은 사람보다 훨씬 높게 */
      wallScale: z.record(z.string(), positive),
      /** 카메라 주변 이 거리(칸) 안의 청크만 장면에 둔다 */
      streamRadius: positive,
      /** 바닥 텍스처의 칸당 픽셀 */
      floorPx: z.number().int().min(8).max(48),
      /** 한 프레임에 새로 만들 청크 수 */
      buildPerFrame: z.number().int().min(1),
      /** 나무: 줄기 높이, 수관 반지름 (칸) */
      tree: z.object({ trunk: positive, canopy: positive }),
      /** 지붕: 두께, 플레이어를 가릴 때 남길 불투명도 */
      roof: z.object({ thickness: positive, occludedAlpha: z.number().min(0).max(1) }),
      /** 밤: 해·하늘빛을 이만큼 줄이고, 플레이어 둘레에 작은 빛 */
      night: z.object({ dim: z.number().min(0).max(1), playerLight: nonNegative }),
      /** 부드러운 감성: 노출(톤 매핑), 가구 모서리 둥글기(칸), 그림자 번짐 */
      exposure: positive,
      /** 하늘빛(그늘까지 고르게)과 햇빛의 세기: 햇빛이 셀수록 음영이 또렷하다. 실내는 따로 */
      light: z.object({ sky: nonNegative, sun: nonNegative, indoorSky: nonNegative, indoorSun: nonNegative, skyColor: z.string(), groundColor: z.string(), sunColor: z.string(), lowSunColor: z.string() }),
      roundness: nonNegative,
      shadowSoftness: nonNegative,
      /** 하늘·안개 색 (지상은 멀수록 이 색으로 옅어진다). fogNear·fogFar는 카메라 거리의 배수 */
      sky: z.object({ day: z.string(), dusk: z.string(), night: z.string(), indoor: z.string(), fogNear: positive, fogFar: positive }),
      /** 3D에서만 쓰는 부드러운 색 (타일 id·tree·trunk·bus·skin 등). 없으면 타일 색 그대로 */
      palette: z.record(z.string(), z.string()),
    })
    .optional(),
  /** 2.5D 시점 시제품 (src/presentation/draw/view25d.ts): 지정한 층만 비스듬히 내려다본다 */
  view25d: z
    .object({
      layers: z.array(z.string()),
      /** 타일 id → 세워 그릴 높이 (칸). 없으면 바닥 */
      heights: z.record(z.string(), nonNegative),
      /** 사람 키 (칸) */
      personHeight: positive,
      /** 사람을 가리는 벽·가구의 불투명도 */
      fadeAlpha: unit,
      /** Danger 이하에서 벽이 높아지는 정도 (1 = 두 배) */
      dangerGrow: nonNegative,
    })
    .optional(),
  /**
   * 부드러운 감성 (설정 '부드러운 빛'): 화면을 1/scale로 줄여 흐린 그림을 screen으로 얹어 빛이 번지게(glow),
   * 어둠을 따뜻한 색으로 살짝 들어 올리고(lift), 전체를 조금 덜 짙게(saturate)
   */
  soft: z
    .object({ scale: z.number().int().min(2).max(8), blurPx: nonNegative, glow: unit, lift: unit, liftColor: z.string(), saturate: positive, contrast: positive })
    .optional(),
  /** 작은 입자와 마무리 효과 (src/presentation/draw/particles.ts) */
  particles: z.object({
    /** 화면 칸 하나를 1초에 몇 번 들여다볼지. 아래 확률은 맞는 칸을 골랐을 때 생길 확률 */
    samplesPerTileSec: nonNegative,
    leaf: unit,
    steam: unit,
    smoke: unit,
    mote: unit,
    splash: unit,
    dustPerStep: z.number().int().min(0),
    embersPerSec: nonNegative,
    fireflies: z.number().int().min(0),
    /** 화면 가장자리 은은한 어둠 (늘 깔림) */
    vignette: unit,
    /** 필름 결 */
    grain: unit,
    /** 건물 정면 높이 (칸): 지붕 아래로 벽과 창이 보인다 */
    facadeHeight: nonNegative,
  }),
  audio: z.object({
    masterVolume: unit,
    murmurGain: nonNegative,
    murmurTiredBonus: nonNegative,
    rainGain: nonNegative,
    heartbeatMinBpm: positive,
    heartbeatMaxBpm: positive,
    heartbeatGain: nonNegative,
    tinnitusHz: positive,
    tinnitusGain: nonNegative,
    ringGain: nonNegative,
    bloodGain: nonNegative,
    migraineWhineGain: nonNegative,
    /** 부드러운 소리: 공간감(리버브 길이·양), 높은 소리 깎기(warmth: 이 Hz 위를 -warmthDb) */
    soft: z.object({
      reverbSec: positive,
      reverbWet: unit,
      warmthHz: positive,
      warmthDb: z.number().max(0),
    }),
  }),
});
export type PresentationConfig = z.infer<typeof presentationConfigSchema>;

// ───── NPC ─────
export const npcTypes = ['passerby', 'acquaintance', 'hunter', 'stalker', 'boss', 'ally', 'pet'] as const;
export type NpcType = (typeof npcTypes)[number];

export const npcProfileSchema = z.object({
  type: z.enum(npcTypes),
  displayTagKey: z.string(),
  /** 윗옷 색 (#rrggbb) */
  color: z.string(),
  /** 외형 고정 (없으면 NPC id 해시로 정함) */
  look: z
    .object({
      skin: z.string().optional(),
      hair: z.string().optional(),
      hairStyle: z.enum(['short', 'long', 'bun', 'bald', 'cap', 'ponytail', 'curly']).optional(),
      accessory: z.enum(['none', 'bag', 'backpack', 'phone', 'apron', 'lanyard', 'glasses', 'tray', 'umbrella', 'briefcase', 'scarf', 'headphones']).optional(),
      accent: z.string().optional(),
    })
    .optional(),
  walkSpeed: positive,
  approachSpeed: positive,
  viewDistance: positive,
  viewHalfAngleDeg: z.number().min(0).max(180),
  hearingRadius: nonNegative,
  noticeFillPerSec: positive,
  noticeDecayPerSec: nonNegative,
  eyeContactMultiplier: z.number().min(1),
  eyeContactAngleDeg: positive,
  talkRange: positive,
  stareSec: nonNegative,
  giveUpSec: positive,
  cooldownSec: nonNegative,
  waypointWaitSec: nonNegative,
  approaches: z.boolean(),
  /** 눈인사만 하는 사람: 말을 걸지 않고, 눈이 마주치면 서로 고개만 끄덕인다. 시선 자극이 없다 (balance.nod) */
  nodOnly: z.boolean().optional(),
  /**
   * 말하는 방식: 같은 대화 규칙을 사람마다 다르게 (틈 넓이·대사 빠르기·대사 사이·만족 쉬움·미소에 민감함).
   * hintKey: 대화 위에 한 줄로 '이 사람은 이렇게'
   */
  talkStyle: z
    .object({
      parryWindowScale: positive.optional(),
      lineSpeed: positive.optional(),
      gapScale: positive.optional(),
      satisfyScale: positive.optional(),
      smileDropScale: nonNegative.optional(),
      hintKey: z.string().optional(),
    })
    .optional(),
  dialogue: z.string(),
  encounterStimulus: z.string(),
  baseDurationSec: positive,
  minDurationSec: nonNegative,
  /** 스폰 지점에서 이 거리 이상 따라오지 않는다 */
  leash: positive.optional(),
  stalkDistance: positive.optional(),
  stareTriggerSec: positive.optional(),
  graceAfterParrySec: nonNegative.optional(),
  radius: positive.optional(),
});
export const npcProfilesSchema = z.record(z.string(), npcProfileSchema);
export type NpcProfile = z.infer<typeof npcProfileSchema>;

const dialogueLineSchema = z.object({
  text: z.string(),
  kind: z.enum(['question', 'story', 'opening', 'remark']),
  durationSec: positive,
});
export const dialoguePoolSchema = z.object({
  greeting: dialogueLineSchema,
  lines: z.array(dialogueLineSchema).min(1),
  flushRemark: dialogueLineSchema,
  closers: z.object({ satisfied: z.string(), parried: z.string(), endured: z.string(), sos: z.string(), awkward: z.string() }),
});

export const dialogueConfigSchema = z.object({
  parryWindowSec: positive,
  gapSec: positive,
  satisfactionPerReply: positive,
  perfectMultiplier: positive,
  wrongExtraSec: nonNegative,
  wrongSatisfactionLoss: nonNegative,
  smileDropPerSec: nonNegative,
  ignoredLoss: nonNegative,
  sosDelaySec: positive,
  flushRemarkChance: unit,
  /** 어색한 대답 한 번에 오르는 당황 */
  wrongPanic: nonNegative,
  speech: z.object({ beatSec: positive, zoneCenter: unit, zoneWidth: unit }),
});
export type DialogueFileConfig = z.infer<typeof dialogueConfigSchema>;

export const speechesSchema = z.record(
  z.string(),
  z.object({
    chunks: z.array(z.string()).min(1),
    /** 영어 화면일 때 (없으면 chunks) */
    chunksEn: z.array(z.string()).min(1).optional(),
    stimulus: z.string(),
    audience: nonNegative,
    objectiveEvent: z.string(),
    introKey: z.string(),
    /** 그날 목표가 아니어도 할 수 있는 발화 (약국 등) */
    anytime: z.boolean().optional(),
    /** 끝나면 이 소모품을 값을 치르고 받는다 */
    /** 말을 마치면 값을 치르고 (item이 있으면) 받는다. item 없이 값만 치를 수도 있다 (선물 포장 등) */
    grant: z.object({ item: z.string().optional(), price: nonNegative }).optional(),
    /** 끝나면 이어서 시작하는 발화 (발표 → 질문 시간) */
    next: z.string().optional(),
    /** 잘 끝나도 이불킥이 온다 */
    rumination: z.boolean().optional(),
  }),
);
export type SpeechDefs = z.infer<typeof speechesSchema>;

// ───── 월드 ─────
export const tileDefsSchema = z
  .array(
    z.object({
      id: z.string(),
      color: z.string(),
      walk: z.boolean(),
      sight: z.boolean(),
      tall: z.boolean().optional(),
      push: vec2.optional(),
      pattern: z.enum(['none', 'stripe', 'dots', 'grid', 'plank']).optional(),
      accent: z.string().optional(),
      /** 장식 (src/presentation/draw/tiles.ts) */
      deco: z
        .enum(['wall', 'window', 'door', 'doorClosed', 'desk', 'shelf', 'rack', 'table', 'counter', 'bed', 'sofa', 'tree', 'plant', 'appliance', 'grill', 'partition', 'grass', 'bench', 'books', 'washer', 'vending', 'readingTable', 'water'])
        .optional(),
    }),
  )
  .min(1);

const worldOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('fill'), rect, tile: z.string() }),
  z.object({ op: z.literal('room'), rect, floor: z.string(), wall: z.string() }),
  z.object({ op: z.literal('tiles'), tile: z.string(), at: z.array(vec2) }),
]);

export const interactableKinds = [
  'bed',
  'piano',
  'window',
  'drip',
  'fridge',
  'sink',
  'mirror',
  'doorLock',
  'peephole',
  'elevator',
  'flavor',
  'desk',
  'speech',
  'coldDrink',
  'shop',
  'laundry',
  'browse',
  'chore',
  'soloMeal',
  'bench',
  'martItem',
  'checkout',
  'priceTag',
  'clothesPick',
  'seat',
  'busStop',
  'bikeDock',
  'metroGate',
] as const;
export type InteractableKind = (typeof interactableKinds)[number];

const crowdLaneSchema = z.object({ id: z.string(), from: vec2, to: vec2, width: positive, count: z.number().int().min(0), speed: positive, zone: z.string() });

const ambientNpcSchema = z.object({
  id: z.string(),
  profile: z.string(),
  at: z.string(),
  path: z.string().optional(),
  from: hhmm.optional(),
  to: hhmm.optional(),
  chance: unit.optional(),
});

export const worldDefSchema = z.object({
  size: z.tuple([positive, positive]),
  base: z.string(),
  /** 서로 보이지 않는 층 (지상 / 지하 통로 / 아파트 3층). 렌더러는 플레이어가 있는 층만 그린다 */
  layers: z.array(z.object({ id: z.string(), rect })).min(1),
  ops: z.array(worldOpSchema),
  areas: z.array(
    z.object({
      id: z.string(),
      rect,
      kind: z.enum(['outdoor', 'indoor', 'home']),
      labelKey: z.string(),
      stimulus: z.object({ id: z.string(), intensity: positive }).optional(),
      small: z.boolean().optional(),
    }),
  ),
  hides: z.array(z.object({ id: z.string(), rect })),
  safes: z.array(z.object({ id: z.string(), rect, kind: z.enum(['stall', 'fitting']), noiseAfterSec: positive })),
  interactables: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(interactableKinds),
      at: vec2,
      labelKey: z.string(),
      price: nonNegative.optional(),
      item: z.string().optional(),
      mode: z.enum(['normal', 'self']).optional(),
      speech: z.string().optional(),
      seat: z.string().optional(),
      target: z.string().optional(),
      monologue: z.string().optional(),
      shop: z.string().optional(),
      chore: z.string().optional(),
    }),
  ),
  portals: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['stairs', 'subway', 'door']),
      at: vec2,
      to: z.string(),
      arrive: vec2,
      travelSec: nonNegative,
      labelKey: z.string(),
    }),
  ),
  elevator: z.object({ car: vec2, carArea: z.string(), fronts: z.record(z.string(), vec2) }),
  /**
   * 마을버스 노선 (대로를 따라 동서로). 버스는 fromX ↔ toX를 달리고, 동쪽 방면은 laneEastY, 서쪽 방면은 laneWestY 차로.
   * 정류장(busStop 상호작용)의 target은 내릴 정류장 id. 내리는 자리는 방향에 맞는 보도(curbSouthY/curbNorthY)
   */
  bus: z
    .object({
      routeKey: z.string(),
      fromX: z.number(),
      toX: z.number(),
      laneEastY: z.number(),
      laneWestY: z.number(),
      curbSouthY: z.number(),
      curbNorthY: z.number(),
      stops: z.record(z.string(), z.object({ x: z.number(), nameKey: z.string() })),
    })
    .optional(),
  /** 도시 전체 지도에 크게 쓰는 이름 (자동 생성 구역은 구역 영역 이름을 쓴다) */
  mapNames: z.array(z.object({ at: vec2, textKey: z.string() })).optional(),
  /** 지하철 노선: 역 순서(line)와 역마다 내리는 자리 (개찰구 metroGate의 target이 역 id) */
  metro: z.object({ line: z.array(z.string()).min(2), stations: z.record(z.string(), z.object({ at: vec2, nameKey: z.string() })) }).optional(),
  spawns: z.record(z.string(), vec2),
  paths: z.record(z.string(), z.object({ points: z.array(vec2).min(1), loop: z.boolean() })),
  crowdLanes: z.array(crowdLaneSchema),
  /** 충돌 없는 거리·생활 소품 (src/presentation/draw/props.ts) */
  props: z
    .array(
      z.object({
        kind: z.enum(['lamp', 'bin', 'bike', 'aircon', 'pot', 'hydrant', 'manhole', 'recycleGreen', 'recycleBlue', 'recycleYellow', 'catBowl', 'busStop']),
        at: vec2,
        rot: z.number().optional(),
      }),
    )
    .optional(),
  /** color가 있으면 가게 간판처럼 그 색 바탕으로 그린다 */
  labels: z.array(z.object({ at: vec2, textKey: z.string(), color: z.string().optional() })),
  /** 동네 사람: 날마다 나와 길을 오간다 (자동 생성 구역·랜드마크). 하루 데이터의 npcs와 같은 모양 */
  ambient: z.array(ambientNpcSchema).optional(),
});
export type WorldDef = z.infer<typeof worldDefSchema>;

/** 월드에 덧붙이는 조각 (data/world/landmarks.json): city.json과 같은 칸, 모두 선택 */
export const worldPartSchema = worldDefSchema
  .pick({ ops: true, areas: true, hides: true, interactables: true, spawns: true, paths: true, crowdLanes: true, props: true, labels: true, ambient: true })
  .partial();

/** 자동 생성 구역 (data/world/districts.json, src/world/CityGen.ts) */
export const districtsConfigSchema = z.object({
  seed: z.number().int(),
  /** 큰 길·강·다리·바탕 영역: 구역을 생성하기 전에 깐다 (구역이 그 위를 덮는다) */
  macro: worldPartSchema.optional(),
  districts: z.array(
    z.object({
      id: z.string(),
      nameKey: z.string(),
      rect,
      style: z.enum(['downtown', 'nightlife', 'market', 'residential', 'campus', 'riverside']),
      reserve: z.array(rect).optional(),
      block: z.tuple([positive, positive]).optional(),
      street: positive.optional(),
      ambient: z.array(z.object({ profile: z.string(), count: z.number().int().min(0), from: hhmm.optional(), to: hhmm.optional(), chance: unit.optional() })).optional(),
      stimulus: z.object({ id: z.string(), intensity: positive }).optional(),
    }),
  ),
});
export type InteractableDef = WorldDef['interactables'][number];
export type PortalDef = WorldDef['portals'][number];
export type SafeDef = WorldDef['safes'][number];

// ───── 하루 ─────
const dayNpcSchema = z.object({
  id: z.string(),
  profile: z.string(),
  at: z.string(),
  path: z.string().optional(),
  from: hhmm.optional(),
  to: hhmm.optional(),
  seated: z.boolean().optional(),
  /** 그날만 다른 대사 풀 (옆집 아주머니의 후속 인사 등) */
  dialogue: z.string().optional(),
  /** 나타날 확률 (기본 1) */
  chance: unit.optional(),
  /** 위치·경로·시간 대안: 하루를 시작할 때 기본값 또는 이 중 하나를 고른다 */
  alt: z.array(z.object({ at: z.string(), path: z.string().optional(), from: hhmm.optional(), to: hhmm.optional() })).optional(),
  if: storyIf.optional(),
});
export type DayNpcDef = z.infer<typeof dayNpcSchema>;

export const daySchema = z.object({
  id: z.string(),
  weekdayKey: z.string(),
  titleKey: z.string(),
  introKey: z.string(),
  start: hhmm,
  spawn: z.string(),
  flags: z.object({ weeklyEval: z.boolean(), monthEnd: z.boolean(), payday: z.boolean().optional() }),
  /** 비 오는 날: 바깥이 흐려지고, 우산 없이 실외에 있으면 rainSoaked 자극 */
  weather: z.enum(['clear', 'rain']).optional(),
  /** 그날만 생기는 군중 동선 (플리마켓 등) */
  crowdLanes: z.array(crowdLaneSchema).optional(),
  /** 그날만 영역 자극을 덮어쓴다 */
  areaStimuli: z.array(z.object({ area: z.string(), id: z.string(), intensity: nonNegative, if: storyIf.optional() })).optional(),
  /** 그날만 서는 노점 천막 (충돌 없음, 그림만) */
  stalls: z.array(z.object({ rect, color: z.string() })).optional(),
  /** 하루 시작 화면에 붙는 이야기 한 줄 (지난 날의 선택이 남긴 것) */
  notes: z.array(z.object({ textKey: z.string(), if: storyIf.optional(), /** 하루 시작에 가방에 넣어 주는 소모품 */ give: z.string().optional() })).optional(),
  /** 연차: allowed면 하루 시작 화면에서 [L]로 쉬는 날이 된다 (회사 일 목표가 빠지고 cost만큼 생활 지표). 아니면 noteKey가 이유 */
  leave: z.object({ allowed: z.boolean(), cost: lifeDelta.optional(), noteKey: z.string() }).optional(),
  /** 그날만 상호작용의 안내·독백·발화를 바꾼다 (목요일 회의 자리 = 발표) */
  interactAt: z.record(z.string(), z.object({ labelKey: z.string().optional(), monologue: z.string().optional(), speech: z.string().optional() })).optional(),
  objectives: z.array(
    z.object({
      id: z.string(),
      textKey: z.string(),
      on: z.string(),
      count: positive.optional(),
      requires: z.array(z.string()).optional(),
      mandatory: z.boolean().optional(),
      optional: z.boolean().optional(),
      skip: lifeDelta.optional(),
      deadline: hhmm.optional(),
      late: lifeDelta.optional(),
      lateStimulus: z.string().optional(),
      /** 이 시각이 지나면 못 하고 넘어간다 (퇴근 시간이 지난 업무 등). 뒤따르는 목표는 더 막지 않는다 */
      closes: hhmm.optional(),
      /** 놓쳤을 때 생활 지표 (없으면 필수 목표만 mandatorySkipped) */
      missed: lifeDelta.optional(),
      endsDay: z.boolean().optional(),
      /** 지도·화면 가장자리 화살표가 가리킬 곳: 상호작용 id 또는 영역 id */
      marker: z.string().optional(),
      if: storyIf.optional(),
      /** 회사 일 (출근·업무·회의·회식). 연차를 내면 빠진다 */
      workday: z.boolean().optional(),
    }),
  ),
  phone: z.array(
    z
      .object({
        at: hhmm.optional(),
        on: z.string().optional(),
        kind: z.enum(['call', 'message']),
        contact: z.string(),
        textKey: z.string(),
        mandatory: z.boolean().optional(),
        /** 특별 효과: 상대가 먼저 약속을 취소 (배터리 +50) */
        effect: z.enum(['plansCancelled']).optional(),
        /** 발생 확률 (기본 1) */
        chance: unit.optional(),
        /** 문구 후보: 있으면 textKey 대신 이 중 하나 (같은 날도 매번 조금 다르게) */
        textKeys: z.array(z.string()).optional(),
        /** at 시각을 ±분 만큼 흔든다 */
        jitterMin: nonNegative.optional(),
        if: storyIf.optional(),
      })
      .refine((p) => (p.at === undefined) !== (p.on === undefined), 'at(시각) 또는 on(이벤트) 중 하나만 지정'),
  ),
  npcs: z.array(dayNpcSchema),
  /** 그날 쓸 수 없는 상호작용 (엘리베이터 점검 등). 시도하면 toastKey */
  blocked: z.array(z.object({ interactable: z.string(), toastKey: z.string() })).optional(),
  work: z
    .object({ endTime: hhmm, tasks: positive, focusPerSec: positive, pingEverySec: z.tuple([positive, positive]), pingTimeoutSec: positive })
    .optional(),
  dinner: z
    .object({
      area: z.string(),
      seatChoiceSec: positive,
      toastAfterSec: positive,
      laughEverySec: z.tuple([positive, positive]),
      laughWindowSec: positive,
      grillCookSec: positive,
      grillBurnSec: positive,
      seatEffects: z.record(z.string(), z.object({ gazeExtra: nonNegative, bossAttention: nonNegative })),
      minutesPerSecond: positive,
    })
    .optional(),
});
export type DayDef = z.infer<typeof daySchema>;
export type BusRouteDef = NonNullable<WorldDef['bus']>;
export type ObjectiveDef = DayDef['objectives'][number];

/** 캠페인 순서. vacation: 휴가 모드에서 날마다 되풀이하는 하루 (해야 할 일 없이 돌아다니기) */
export const campaignSchema = z.object({ days: z.array(z.string()).min(1), vacation: z.string().optional() });

/**
 * 작은 사건 (data/happenings.json). 같은 요일이어도 하루를 시작할 때마다 몇 개를 골라 그날에 섞는다.
 * 사람·전화·군중·소음·노점·날씨·막힌 시설을 더하고, 하루 시작 화면에 한 줄로 알린다.
 */
export const happeningsConfigSchema = z.object({
  maxPerDay: z.number().int().min(0),
  list: z.array(
    z.object({
      id: z.string(),
      /** 하루 시작 화면에 붙는 한 줄 (없으면 조용히 일어난다) */
      introKey: z.string().optional(),
      chance: unit,
      /** 이 하루(id)들에만. 없으면 모든 날 */
      days: z.array(z.string()).optional(),
      /** 이 날씨일 때만 */
      weather: z.enum(['clear', 'rain']).optional(),
      /** 같은 group은 하루에 하나만 */
      group: z.string().optional(),
      setWeather: z.enum(['clear', 'rain']).optional(),
      npcs: z.array(dayNpcSchema).optional(),
      phone: z.array(daySchema.shape.phone.element).optional(),
      crowdLanes: z.array(crowdLaneSchema).optional(),
      areaStimuli: z.array(z.object({ area: z.string(), id: z.string(), intensity: nonNegative })).optional(),
      stalls: z.array(z.object({ rect, color: z.string() })).optional(),
      blocked: z.array(z.object({ interactable: z.string(), toastKey: z.string() })).optional(),
      /** 예상 못 한 지출 (하루를 시작할 때 나간다, 모자라면 있는 만큼) */
      expense: z.object({ money: positive, toastKey: z.string() }).optional(),
      /** 그날 쉬는 사람 (옆집 아주머니 여행 등) */
      removeNpcs: z.array(z.string()).optional(),
    }),
  ),
});
export type HappeningsConfig = z.infer<typeof happeningsConfigSchema>;
export type HappeningDef = HappeningsConfig['list'][number];

/**
 * 한 주를 꿰는 이야기 줄기 (data/story.json).
 * 게임 이벤트가 이야기 표지를 남기고(marks), 다음 날들의 전화·목표·사람·독백이 표지(if)를 보고 달라진다.
 * 주간 리포트 끝에 줄기마다 결말 한 줄(epilogue, 조건이 맞는 첫 줄)과 맺음말.
 */
export const storyConfigSchema = z.object({
  threads: z.array(z.object({ id: z.string(), nameKey: z.string() })),
  marks: z.array(
    z
      .object({
        on: z.string(),
        day: z.string().optional(),
        /** 남길 표지 */
        flags: z.array(z.string()).optional(),
        /** 하나씩 셀 이름 (카페에 들른 날 수 등) */
        add: z.array(z.string()).optional(),
        /** 하루에 한 번만 (같은 날 여러 번 들러도 하루로 센다) */
        oncePerDay: z.boolean().optional(),
        /** 그 자리에서 받는 소모품 (옆집 반찬). 가방이 가득이면 못 받는다 */
        give: z.string().optional(),
        toastKey: z.string().optional(),
      })
      .refine((m) => m.flags?.length || m.add?.length || m.give, 'flags·add·give 중 하나는 있어야 합니다'),
  ),
  epilogue: z.array(z.object({ thread: z.string(), textKey: z.string(), if: storyIf.optional() })),
  closingKey: z.string(),
});
export type StoryConfig = z.infer<typeof storyConfigSchema>;

/** 사람들의 인상과 사회적 평판 (data/reputation.json, src/sim/Reputation.ts) */
const outcomeTable = <K extends string>(keys: readonly K[]) => z.object(Object.fromEntries(keys.map((k) => [k, z.number()])) as Record<K, z.ZodNumber>);
export const reputationConfigSchema = z.object({
  start: z.number().min(0).max(100),
  people: z.record(z.string(), z.object({ nameKey: z.string(), npcs: z.array(z.string()).optional(), contacts: z.array(z.string()).optional(), start: z.number().min(0).max(100).optional() })),
  dialogue: outcomeTable(['satisfied', 'parried', 'endured', 'awkward', 'sos', 'avoided'] as const),
  phone: outcomeTable(['answered', 'replied', 'texted', 'declined', 'missed', 'readIgnored', 'unread'] as const),
  events: z.record(z.string(), z.record(z.string(), z.number())),
  warmth: z.object({ min: positive, max: positive }),
  /** 인상이 대화를 바꾸는 정도: 50에서 0, 100에서 +1, 0에서 −1인 '편함'에 곱한다. 편한 사이는 눈인사로 끝내기도 한다 */
  talk: z.object({ parryWindow: nonNegative, satisfy: nonNegative, duration: z.number().min(0).max(0.9), nodFrom: z.number().min(0).max(100), nodChance: z.number().min(0).max(1), nodCalm: nonNegative }),
  tiers: z.array(z.object({ min: z.number(), key: z.string() })).min(1),
});

/** 조용한 곳 도감 (data/quietSpots.json): 찾으면 도감에 오르고, 그 자리에서는 아무도 보지 않을 때 마음이 가라앉고 기운이 조금 찬다 */
export const quietSpotsSchema = z.object({
  discoverSec: positive,
  recovery: z.object({ calmPerSec: nonNegative, batteryPerSec: nonNegative }),
  spots: z.array(z.object({ id: z.string(), at: vec2, radius: positive, nameKey: z.string(), from: hhmm.optional(), to: hhmm.optional() })),
});
export type QuietSpotsConfig = z.infer<typeof quietSpotsSchema>;

/** 사람들의 부탁 (data/favors.json): 하루에 몇 개 문자로 온다. 답장하면 선택 목표가 생기고, 해내면 생활 지표·인상 */
export const favorsSchema = z.object({
  perDay: z.number().int().min(0),
  vacationPerDay: z.number().int().min(0),
  chance: unit,
  window: z.tuple([hhmm, hhmm]),
  list: z.array(
    z.object({
      id: z.string(),
      contact: z.string(),
      offerKey: z.string(),
      textKey: z.string(),
      on: z.string(),
      marker: z.string().optional(),
      life: lifeDelta.optional(),
      reputation: z.record(z.string(), z.number()).optional(),
      days: z.array(z.string()).optional(),
    }),
  ),
});
export type FavorsConfig = z.infer<typeof favorsSchema>;
export type FavorDef = FavorsConfig['list'][number];

/**
 * 내향인의 기술 (data/perks.json): 밤마다 그날 한 일(tag)에 맞춰 offer개를 보여 주고 하나를 고른다. 한 주 동안 쌓인다.
 * 효과: 배율(…Scale)은 곱하고, 더하기(…Bonus·orderFree)는 더한다
 */
/** 기술(perks)과 오래 쓰는 물건(items.gear)이 함께 쓰는 효과. 배율은 곱하고 나머지는 더한다 */
export const perkEffectsSchema = z
  .object({
      noticeScale: positive,
      parryBonusSec: nonNegative,
      earphoneScale: positive,
      smileDropScale: nonNegative,
      dialogueDrainScale: nonNegative,
      crowdScale: nonNegative,
      restScale: positive,
      nightMaxBonus: nonNegative,
      breakScale: positive,
      walkScale: positive,
      orderFree: nonNegative,
      favorScale: positive,
      /** 공유 자전거 요금 없음 (정기권) */
      bikeFree: nonNegative,
      /** 이어폰을 껴도 뒤쪽 소리 파동이 보임 */
      oneEarRing: nonNegative,
      /** 패링·눈인사 성공 시 마음 진정 보너스 */
      parryCalmBonus: nonNegative,
      /** 미소를 놓쳐도 유지되는 유예 시간(초) + 얼굴 피로 절반 */
      smileGraceSec: nonNegative,
      /** 골목·공원 추가 이동 속도 배율 + 조용한 곳 발견 2배 */
      alleySpeedBonus: nonNegative,
      /** 문자 답장 대기 불안 제거 */
      noReplyAnxiety: nonNegative,
      /** 편한 사이(75+) 근처에서 회복·시선 보호 */
      allyShield: nonNegative,
      /** 통화하는 척·눈인사 쿨다운 배율 */
      fakeCallCooldownScale: positive,
      /** 업무 몰입(Flow) 상승 속도 배율 */
      flowRateScale: positive,
  })
  .partial();

export const perksSchema = z.object({
  offer: z.number().int().min(1),
  list: z.array(
    z.object({
      id: z.string(),
      tag: z.enum(['avoid', 'endure', 'rest', 'explore', 'favor']),
      nameKey: z.string(),
      descKey: z.string(),
      effects: perkEffectsSchema,
    }),
  ),
});
export type PerksConfig = z.infer<typeof perksSchema>;
export type PerkEffects = PerksConfig['list'][number]['effects'];

/**
 * 한 주의 작은 승리 (data/achievements.json). metric: report.<기록>(한 주 합), event.<게임 이벤트>(한 주 횟수), story.<셈>, quiet(찾은 조용한 곳), leave(쓴 연차), rep.overall(사회적 평판).
 * min 이상이면 그날 밤 얻는다. max가 있거나 weekEnd면 주간 리포트에서만 판정
 */
export const achievementsSchema = z.object({
  list: z.array(z.object({ id: z.string(), metric: z.string(), nameKey: z.string(), descKey: z.string(), min: z.number().optional(), max: z.number().optional(), weekEnd: z.boolean().optional() })),
});
export type AchievementsConfig = z.infer<typeof achievementsSchema>;

/** 이번 주의 조건 (data/weekConditions.json): 새 캠페인마다 하나를 뽑아 한 주 내내 (비 오는 날·막힌 시설·군중 배율·추가 연락) */
export const weekConditionsSchema = z.object({
  list: z.array(
    z.object({
      id: z.string(),
      weight: nonNegative,
      nameKey: z.string(),
      noteKey: z.string(),
      rainDays: z.array(z.string()).optional(),
      blocked: z.array(z.object({ interactable: z.string(), toastKey: z.string() })).optional(),
      crowdScale: positive.optional(),
      phone: z.array(daySchema.shape.phone.element).optional(),
    }),
  ),
});
export type WeekConditionsConfig = z.infer<typeof weekConditionsSchema>;

export const monologueTriggersSchema = z.array(
  z.object({
    key: z.string(),
    when: z.object({
      event: z.string().optional(),
      area: z.string().optional(),
      npcProfile: z.string().optional(),
      npcType: z.enum(npcTypes).optional(),
      distMin: nonNegative.optional(),
      distMax: positive.optional(),
      visible: z.boolean().optional(),
      noticed: z.boolean().optional(),
      returning: z.boolean().optional(),
      /** 이 하루(id)에만 */
      day: z.string().optional(),
    }),
    if: storyIf.optional(),
    once: z.boolean().optional(),
    cooldownSec: nonNegative.optional(),
  }),
);
export type MonologueTrigger = z.infer<typeof monologueTriggersSchema>[number];

export const textTableSchema = z.record(z.string(), z.string());
export type TextTable = z.infer<typeof textTableSchema>;

/** zod 오류를 "경로: 메시지" 목록 문자열로 변환 */
export function formatZodError(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}

/** 스키마 검증 후 실패 시 어떤 파일이 왜 틀렸는지 명확한 예외를 던진다 */
export function parseConfig<T extends z.ZodType>(schema: T, data: unknown, source: string): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error(`설정 파일 오류 (${source}): ${formatZodError(result.error)}`);
  return result.data;
}
export type ParticlesConfig = PresentationConfig['particles'];

/** 스플래시 (data/splash.json): 언어를 고르기 전이라 두 언어 문구를 함께 둔다 */
const splashLangSchema = z.object({ name: z.string(), title: z.string(), tagline: z.string(), choose: z.string(), hint: z.string() });
export const splashSchema = z.object({
  fadeSec: nonNegative,
  langs: z.object({ ko: splashLangSchema, en: splashLangSchema }),
});
export type SplashConfig = z.infer<typeof splashSchema>;

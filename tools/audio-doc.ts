// docs/audio.md의 소리·곡 표를 데이터에서 다시 만든다 (표시 줄 사이만 바꾼다): npm run docs:audio
import { readFileSync, writeFileSync } from 'node:fs';
import { trackSeconds } from '../src/presentation/audio/score';
import { readConfig } from './lib/readData';

const PATH = 'docs/audio.md';
const { audioEvents, music } = readConfig();
const BUS = { ui: '메뉴·알림', world: '바깥 (이어폰에 가려짐)', alert: '벨·노크 (크게)', inner: '몸 안', keys: '맑은 울림' } as const;

const usedBy = (id: string): string => {
  const events = audioEvents.on.filter(([, s]) => s === id).map(([e]) => `\`${e}\``);
  const steps = Object.entries(audioEvents.steps).filter(([, s]) => s === id).map(([t]) => `바닥 \`${t}\``);
  const items = Object.entries(audioEvents.items).filter(([, s]) => s === id).map(([t]) => `물건 \`${t}\``);
  return [...events, ...steps, ...items].join(', ') || '코드에서 바로';
};
const len = (layers: (typeof audioEvents.sounds)[string]['layers']): string =>
  layers.length ? `${Math.max(...layers.map((l) => l.at + (l.repeat - 1) * l.every + l.sec)).toFixed(1)}초` : '-';

const sounds = [
  '| id | 무엇 | 나가는 길 | 길이 | 언제 | 파일 |',
  '|---|---|---|---|---|---|',
  ...Object.entries(audioEvents.sounds).map(([id, d]) => `| \`${id}\` | ${d.about} | ${BUS[d.bus]} | ${len(d.layers)} | ${usedBy(id)} | ${d.file ?? '합성'} |`),
].join('\n');
const tracks = [
  '| id | 무엇 | 빠르기 | 한 바퀴 | 파일 |',
  '|---|---|---|---|---|',
  ...Object.entries(music.tracks).map(([id, t]) => `| \`${id}\` | ${t.about} | ${t.bpm}bpm ${t.beats}/4 | ${Math.round(trackSeconds(t))}초 | ${t.file ?? '합성'} |`),
].join('\n');

let doc = readFileSync(PATH, 'utf8');
for (const [name, table] of [['sounds', sounds], ['tracks', tracks]] as const) {
  doc = doc.replace(new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`), `$1\n${table}\n$2`);
}
writeFileSync(PATH, doc);
console.log(`${PATH}: 소리 ${Object.keys(audioEvents.sounds).length}개, 곡 ${Object.keys(music.tracks).length}개`);

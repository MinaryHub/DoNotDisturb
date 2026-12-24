import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LatestWriter, parseSaveFile, saveFileText } from '../src/app/desktop';

describe('데스크톱 저장 파일', () => {
  it('적은 그대로 읽고, 다른 것이 섞이면 걸러 낸다', () => {
    const data = { 'dnd.save': '{"day":3}', 'dnd.settings': '{"lang":"ko"}' };
    expect(parseSaveFile(saveFileText(data))).toEqual(data);
    expect(parseSaveFile('{"data":{"dnd.a":"1","other":"2","dnd.b":3}}')).toEqual({ 'dnd.a': '1' });
    for (const bad of [null, '', '{', 'null', '[]', '{"data":null}']) expect(parseSaveFile(bad)).toBeNull();
  });

  it('쓰는 동안 밀린 것은 마지막 하나만 적는다', async () => {
    const wrote: string[] = [];
    let release: () => void = () => {};
    const w = new LatestWriter((text) => {
      wrote.push(text);
      return new Promise((r) => (release = r));
    });
    for (const t of ['1', '2', '3']) w.push(t);
    expect(wrote).toEqual(['1']);
    release();
    await new Promise((r) => setTimeout(r));
    expect(wrote).toEqual(['1', '3']);
    release();
    await w.flush();
    w.push('4');
    expect(wrote).toEqual(['1', '3', '4']);
  });

  it('한 번 쓰지 못해도 다음 저장은 이어진다', async () => {
    const wrote: string[] = [];
    let fail = true;
    const error = console.error;
    console.error = () => {};
    const w = new LatestWriter((text) => {
      if (fail) return Promise.reject(new Error('디스크'));
      wrote.push(text);
      return Promise.resolve();
    });
    w.push('1');
    await w.flush();
    fail = false;
    w.push('2');
    await w.flush();
    console.error = error;
    expect(wrote).toEqual(['2']);
  });

  it('앱 설정의 의존성 버전이 고정돼 있다', () => {
    const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8');
    // tauri build가 `"=2.0"`을 `{ version = "=2.0", … }`로 바꿔 쓰기도 한다
    for (const name of ['tauri-build', 'tauri', 'serde_json']) expect(cargo).toMatch(new RegExp(`^${name} = (\\{ version = )?"=\\d`, 'm'));
  });
});

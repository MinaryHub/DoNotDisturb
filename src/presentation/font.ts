/** 캔버스에 쓰는 글꼴 (style.css의 --font와 같은 순서) */
export const FONT = "Pretendard, system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

const WEIGHTS = [400, 600, 700];

/**
 * 글꼴을 미리 읽는다. 간판·지도처럼 한 번 그려 두고 다시 쓰는 글자가 다른 글꼴로 굳지 않게, 게임을 열기 전에 기다린다.
 * 느리거나 읽지 못하면 timeoutMs 뒤에 시스템 글꼴로 그대로 연다.
 */
export function loadFonts(timeoutMs: number): Promise<void> {
  const all = Promise.all(WEIGHTS.map((w) => document.fonts.load(`${w} 16px Pretendard`, '가A'))).then(
    () => undefined,
    (e: unknown) => console.warn('글꼴을 읽지 못해 시스템 글꼴을 쓴다', e),
  );
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}

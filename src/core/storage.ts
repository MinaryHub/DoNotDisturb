// 이 기기에 남기는 작은 저장소 (진행·설정). 브라우저는 localStorage, 데스크톱 앱은 저장 파일을 함께 쓴다 (app/platform.ts).
// 저장소를 쓸 수 없는 환경(시크릿 창 등)에서도 게임은 그대로 돌아간다.

type Listener = (key: string, value: string | null) => void;
let mirror: Listener | null = null;

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 이어하기·설정 기억만 안 된다
    }
    mirror?.(key, value);
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // 무시
    }
    mirror?.(key, null);
  },
  /** 바뀔 때마다 다른 곳(데스크톱 저장 파일)에도 적는다 */
  mirrorTo(fn: Listener | null): void {
    mirror = fn;
  },
};

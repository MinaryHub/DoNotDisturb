import type { FullscreenControl } from '../presentation/ui/OptionsMenu';

// 브라우저와 데스크톱 앱의 차이를 한곳에 모은다: 전체 화면, 끝내기.

export interface Platform {
  desktop: boolean;
  fullscreen: FullscreenControl;
  /** 데스크톱에서만 (브라우저 탭은 스스로 닫지 않는다) */
  quit: (() => void) | null;
}

type LegacyDocument = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
type LegacyElement = HTMLElement & { webkitRequestFullscreen?: () => void };

function browserFullscreen(): FullscreenControl {
  const d = document as LegacyDocument;
  const root = document.documentElement as LegacyElement;
  const isOn = () => !!(document.fullscreenElement ?? d.webkitFullscreenElement);
  return {
    // iOS 사파리(아이폰)는 전체 화면을 지원하지 않는다
    available: typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function',
    isOn,
    async toggle() {
      try {
        if (isOn()) await (document.exitFullscreen?.bind(document) ?? d.webkitExitFullscreen?.bind(document))?.();
        else if (root.requestFullscreen) await root.requestFullscreen();
        else root.webkitRequestFullscreen?.();
      } catch {
        // 거절되면 그대로 둔다
      }
    },
  };
}

export function browserPlatform(): Platform {
  return { desktop: false, fullscreen: browserFullscreen(), quit: null };
}

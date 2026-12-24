import splashData from '../../../data/splash.json';
import { splashSchema } from '../../core/configSchemas';

// 스플래시: 게임을 열면 먼저 보이는 화면. 아직 언어를 모르니 두 언어를 함께 보여 주고, 여기서 고른 언어로 게임을 연다.
// 알림 거품이 하나씩 흐려지며 사라지는 동안 달(방해 금지)이 떠오른다.

export type SplashLang = 'ko' | 'en';

const cfg = splashSchema.parse(splashData);
const order: SplashLang[] = ['ko', 'en'];

/** 스플래시를 띄우고, 고른 언어를 돌려준다 (클릭·터치·키보드) */
export function runSplash(initial: SplashLang): Promise<SplashLang> {
  return new Promise((resolve) => {
    let pick = initial;
    let state: 'intro' | 'ready' | 'exiting' | 'done' = 'intro';
    let introTimer = 0;
    let exitTimer = 0;
    const root = document.createElement('div');
    root.className = 'splash';
    root.style.setProperty('--splash-fade', `${cfg.fadeSec}s`);
    const titles = order.map((l) => `<h1 class="splash__title splash__title--${l}" lang="${l}">${esc(cfg.langs[l].title)}</h1>`).join('');
    const taglines = order.map((l) => `<p class="splash__tagline" lang="${l}">${esc(cfg.langs[l].tagline)}</p>`).join('');
    const buttons = order.map((l, i) => `<button type="button" class="splash__lang" data-lang="${l}" lang="${l}"><kbd>${i + 1}</kbd>${esc(cfg.langs[l].name)}</button>`).join('');
    root.innerHTML = `<div class="splash__box">
        <div class="splash__mark" aria-hidden="true">
          <span class="splash__ping splash__ping--1"></span><span class="splash__ping splash__ping--2"></span><span class="splash__ping splash__ping--3"></span><span class="splash__ping splash__ping--4"></span>
          <span class="splash__moon"></span>
        </div>
        <div class="splash__titles">${titles}</div>
        <div class="splash__taglines">${taglines}</div>
        <div class="splash__pick">
          <p class="splash__choose"></p>
          <div class="splash__langs" role="radiogroup">${buttons}</div>
          <p class="splash__hint"></p>
        </div>
      </div>`;
    document.body.appendChild(root);
    const choose = root.querySelector<HTMLElement>('.splash__choose')!;
    const hint = root.querySelector<HTMLElement>('.splash__hint')!;

    const render = () => {
      root.dataset['lang'] = pick;
      for (const b of root.querySelectorAll<HTMLButtonElement>('.splash__lang')) {
        const on = b.dataset['lang'] === pick;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
        b.setAttribute('role', 'radio');
      }
      choose.textContent = cfg.langs[pick].choose;
      choose.lang = pick;
      hint.textContent = cfg.langs[pick].hint;
      hint.lang = pick;
    };
    const finishIntro = () => {
      if (state !== 'intro') return;
      window.clearTimeout(introTimer);
      state = 'ready';
      root.classList.add('splash--ready', 'splash--instant');
    };
    const finishExit = () => {
      if (state === 'done') return;
      state = 'done';
      window.clearTimeout(introTimer);
      window.clearTimeout(exitTimer);
      window.clearInterval(padTimer);
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      resolve(pick);
    };
    const beginExit = () => {
      if (state === 'exiting') return finishExit();
      if (state === 'done') return;
      window.clearTimeout(introTimer);
      state = 'exiting';
      root.classList.add('splash--out');
      exitTimer = window.setTimeout(finishExit, 250);
    };
    const onKey = (e: KeyboardEvent) => {
      // 게임 입력으로 새지 않게 여기서 먹는다
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) press(e.code);
    };
    // 게임패드: 왼쪽·오른쪽으로 고르고 A(✕)로 시작
    let padHeld = true;
    const padTimer = window.setInterval(() => {
      const pad = (navigator.getGamepads?.() ?? []).find((g) => g?.connected);
      if (!pad) return;
      const on = (i: number) => (pad.buttons[i]?.value ?? 0) > 0.4;
      const x = pad.axes[0] ?? 0;
      const code = on(0) || on(9) ? 'Enter' : on(14) || x < -0.5 ? 'ArrowLeft' : on(15) || x > 0.5 ? 'ArrowRight' : null;
      if (code && !padHeld) press(code);
      padHeld = code !== null;
    }, 50);
    const press = (code: string) => {
      if (state === 'exiting') return finishExit();
      if (code === 'ArrowLeft' || code === 'ArrowUp' || code === 'KeyA' || code === 'KeyW') pick = 'ko';
      else if (code === 'ArrowRight' || code === 'ArrowDown' || code === 'KeyD' || code === 'KeyS') pick = 'en';
      else if (code === 'Tab') pick = pick === 'ko' ? 'en' : 'ko';
      else if (code === 'Digit1' || code === 'Numpad1') pick = 'ko';
      else if (code === 'Digit2' || code === 'Numpad2') pick = 'en';
      else if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') {
        if (state === 'intro') return finishIntro();
        return beginExit();
      } else return;
      if (state === 'intro') finishIntro();
      render();
    };
    for (const b of root.querySelectorAll<HTMLButtonElement>('.splash__lang')) {
      b.addEventListener('click', () => {
        pick = b.dataset['lang'] === 'en' ? 'en' : 'ko';
        render();
        // 버튼을 직접 누르면 글자가 다 떠오르기 전이어도 바로 시작
        beginExit();
      });
    }
    root.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('.splash__lang')) return;
      if (state === 'intro') finishIntro();
      else if (state === 'exiting') finishExit();
    });
    window.addEventListener('keydown', onKey, true);
    render();
    // 글자가 떠오른 뒤부터 키보드로 넘어간다 (추가 입력 시 즉시 완료)
    introTimer = window.setTimeout(finishIntro, cfg.fadeSec * 1000);
  });
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

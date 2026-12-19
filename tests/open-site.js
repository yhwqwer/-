// 배포할 때와 똑같이 index.html 하나로 합친 페이지를 가짜 브라우저(jsdom)에서 연다.
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function buildPage() {
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } });
  return output.find((file) => file.fileName === 'index.html').source;
}

// beforeRun: 페이지의 코드가 실행되기 전에 window를 바꿀 때 쓴다.
export async function openSite(html, { storage = {}, ask = () => null, beforeRun = () => {} } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.detail?.stack ?? e.message));

  const dom = new JSDOM(html, {
    url: 'https://example.test/',
    runScripts: 'dangerously',
    virtualConsole,
    beforeParse(window) {
      for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
      window.prompt = ask;
      beforeRun(window);
    },
  });
  await new Promise((resolve) => dom.window.addEventListener('load', resolve));
  return { window: dom.window, document: dom.window.document, errors };
}

// 화면 구조에 기대는 부분은 여기에만 둔다. 구조가 바뀌면 이 객체만 고친다.
export const ui = {
  characters: (document) => [...document.querySelectorAll('.char-tab')],
  rename: (document) => document.querySelector('.btn-nick').click(),
  recordNow: (document, bossId) => card(document, bossId).querySelector('.btn-primary').click(),
  // "과거 시간 입력"을 누르고, 열린 날짜 선택 창에서 시각을 고른다.
  recordAt(document, bossId, localTime) {
    const picker = card(document, bossId).querySelector('input');
    picker.showPicker = () => {
      picker.value = localTime;
      picker.dispatchEvent(new document.defaultView.Event('change'));
    };
    card(document, bossId).querySelector('.btn-manual').click();
  },
  reset: (document, bossId) => card(document, bossId).querySelector('.btn-reset').click(),
  timeLeft: (document, bossId) => document.getElementById(`${bossId}-display`).textContent,
  isReady: (document, bossId) => document.getElementById(`${bossId}-display`).classList.contains('ready'),
  hasRecord: (document, bossId) => (document.getElementById(`${bossId}-clear`)?.textContent ?? '-') !== '-',
};

const card = (document, bossId) => document.getElementById(`${bossId}-display`).closest('.boss-card');

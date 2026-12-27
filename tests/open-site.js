// 배포할 때와 똑같이 index.html 하나로 합친 페이지를 가짜 브라우저(jsdom)에서 연다.
// 서버와 시계도 가짜다. 진짜 시간을 기다리지 않는다.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { build } from 'vite';
import { createBrowserDatabase, openFakeDatabase } from './fake-indexed-db.js';
import { createFakeServer } from './fake-server.js';

const root = fileURLToPath(new URL('..', import.meta.url));

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const FIRST = '닉네임'; // 저장된 캐릭터가 없을 때 보여주는 캐릭터 (T-18)
export const SITE = 'https://example.test/-/';
export const NOW = new Date('2026-12-20T12:00:00').getTime();

// 사이트가 브라우저에 적는 값의 이름과 모양은 여기에만 둔다. 바뀌면 여기만 고친다.
// 서버를 쓰기 전의 기록(nick_char1, boss_char1_zakum)은 바뀌면 안 되는 이름이라 테스트마다 그대로 적는다.
const EDIT_KEY = 'bossTimer.editKey';
const GUEST_KEY = 'bossTimer.guestKey';
const LOGIN = 'bossTimer.login';
const COPY = 'bossTimer.copy';
const loginValue = (code) => JSON.stringify({ id: `${code}의 로그인`, token: `${code}/1` });
// code(가짜 서버의 디스코드 코드)로 이미 로그인해 둔 브라우저에 저장된 값
export const loggedInAs = (code) => ({ [LOGIN]: loginValue(code) });
// 이 수정 키의 타이머를 쓰던 브라우저에 저장된 값
export const usingTimer = (editKey) => ({ [EDIT_KEY]: editKey });

let pages;
// 폴더 이름 → 페이지. 첫 주소는 빈 글자다.
async function buildPages() {
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } });
  return new Map(output.map(({ fileName, source }) => [fileName.replace(/index\.html$/, ''), source]));
}

// 브라우저의 저장 공간을 가득 채운다. 읽고 지우는 것은 된다.
export function fillStorage(window) {
  const { setItem } = window.Storage.prototype;
  window.Storage.prototype.setItem = () => { throw new window.DOMException('가득 참', 'QuotaExceededError'); };
  window.emptyStorage = () => {
    window.Storage.prototype.setItem = setItem;
    delete window.emptyStorage;
  };
}

export const createClock = () => ({ now: NOW });
export const startServer = (clock, options) => createFakeServer({ now: () => clock.now, site: SITE, ...options });

// 사이트를 연다. 열고 나면 최신 내용을 불러오는 일까지 끝나 있다.
// storage: 브라우저에 저장되어 있던 값. reopen()은 지금 값을 그대로 가지고 다시 연다.
// address: 사이트 주소 뒤에 붙는 부분. 초대 링크나 디스코드에서 돌아온 주소를 열 때 쓴다.
// database: 브라우저의 IndexedDB. 같은 것을 넣으면 같은 브라우저의 탭이 된다.
// beforeRun: 페이지의 코드가 실행되기 전에 window를 바꿀 때 쓴다.
export async function openSite(t, { storage = {}, clock = createClock(), server = startServer(clock), ask = () => null, address = '', database = createBrowserDatabase(), beforeRun = () => {} } = {}) {
  pages ??= buildPages();
  const page = (await pages).get(address.replace(/\?.*/, ''));
  const errors = [];
  const virtualConsole = new VirtualConsole();
  let reloads = 0;
  let sentTo = null;
  virtualConsole.on('jsdomError', (e) => {
    // jsdom은 새로고침하지 못하고 이 오류를 낸다.
    if (e.type === 'not implemented' && e.message.includes('navigation')) reloads += 1;
    else errors.push(e.detail?.stack ?? e.message);
  });
  virtualConsole.on('error', (...values) => errors.push(values.map((value) => value?.stack ?? value).join(' ')));

  const timeouts = new Map();
  const repeating = new Map();
  let lastId = 0;

  const dom = new JSDOM(page, {
    url: `${SITE}${address}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
      window.indexedDB = { open: () => openFakeDatabase(database, () => 'emptyStorage' in window) };
      window.prompt = ask;
      window.open = (url) => { sentTo = new URL(url); };
      window.fetch = server.fetch;
      window.Date.now = () => clock.now;
      window.setInterval = (run) => { repeating.set(++lastId, run); return lastId; };
      window.clearInterval = (id) => repeating.delete(id);
      window.setTimeout = (run, ms) => { timeouts.set(++lastId, { run, at: clock.now + ms }); return lastId; };
      window.clearTimeout = (id) => timeouts.delete(id);
      // jsdom에는 <dialog>를 열고 닫는 기능이 없다.
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
      beforeRun(window);
    },
  });
  const { window } = dom;
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  t.after(() => window.close());

  // 오간 요청이 모두 처리될 때까지 기다린다. 일부러 늦춘 응답은 기다리지 않는다.
  async function settle() {
    for (let i = 0; i < 30; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
    assert.deepEqual(errors, [], '페이지 실행 중 오류 발생');
  }
  async function pass(ms) {
    clock.now += ms;
    for (const run of [...repeating.values()]) run();
    for (const [id, { run, at }] of [...timeouts]) if (at <= clock.now && timeouts.delete(id)) run();
    await settle();
  }
  const stored = () => Object.fromEntries(Object.entries({ ...window.localStorage }));

  const site = {
    window, document: window.document, server, clock, repeating, settle, pass, stored,
    // 브라우저에 둔 사본의 캐릭터. 사본이 없으면 null
    copiedCharacters: () => JSON.parse(window.localStorage.getItem(COPY))?.characters ?? null,
    // 브라우저에 둔 사본을 바꾼다. 예전 사이트가 적은 사본을 흉내 낼 때 쓴다.
    changeCopy: (change) => window.localStorage.setItem(COPY, JSON.stringify(change(JSON.parse(window.localStorage.getItem(COPY))))),
    editKey: () => window.localStorage.getItem(EDIT_KEY), // 이 브라우저의 수정 키. 없으면 null
    guestKey: () => window.localStorage.getItem(GUEST_KEY), // 로그인하지 않고 공유받을 때 쓰는 읽기 키. 없으면 null
    // 다른 탭에서 로그인하거나(code), 로그아웃한(null) 것처럼 저장 공간을 바꾼다.
    changeLoginInOtherTab(code) {
      if (code === null) window.localStorage.removeItem(LOGIN);
      else window.localStorage.setItem(LOGIN, loginValue(code));
    },
    // 다른 탭이 읽기 키를 만든 것처럼 저장 공간을 바꾼다.
    setGuestKeyInOtherTab: (guestKey) => window.localStorage.setItem(GUEST_KEY, guestKey),
    reloads: () => reloads,
    sentTo: () => sentTo, // 디스코드나 다른 타이머로 보낸 주소. 보내지 않았으면 null
    address: () => window.location.href.slice(SITE.length), // 사이트 주소 뒤에 붙는 부분
    follow: () => site.reopen({ address: sentTo.href.slice(SITE.length) }), // 보낸 주소를 연다
    // 로그인 버튼부터 눌러 디스코드에 다녀온 사이트를 준다. 디스코드가 준 코드가 곧 그 사람이다 (fake-server.js).
    async logIn(code, options) {
      await site.askLogIn();
      await site.accept();
      return site.returnFromDiscord({ code }, options);
    },
    // 디스코드에서 돌아온다. values: 디스코드가 주소에 붙이는 값
    returnFromDiscord: (values, options) => site.reopen({ address: `?${new URLSearchParams({ state: sentTo.searchParams.get('state'), ...values })}`, ...options }),
    // 브라우저의 저장 공간을 가득 채우거나 비운다.
    setStorageFull: (isFull) => (isFull ? fillStorage(window) : window.emptyStorage()),
    // 다른 탭으로 간다. returnToTab()으로 돌아온다.
    leaveTab() {
      Object.defineProperty(window.document, 'visibilityState', { configurable: true, value: 'hidden' });
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
    async connect() {
      window.dispatchEvent(new window.Event('online'));
      await settle();
    },
    async returnToTab() {
      Object.defineProperty(window.document, 'visibilityState', { configurable: true, value: 'visible' });
      window.document.dispatchEvent(new window.Event('visibilitychange'));
      await settle();
    },
    // 다른 탭이 저장 공간을 바꿨다고 브라우저가 알려 준다.
    async noticeStorage() {
      window.dispatchEvent(new window.Event('storage'));
      await settle();
    },
    // 처음 온 유저가 첫 캐릭터의 닉네임을 바꿔 저장한다.
    async start(nickname) {
      window.prompt = () => nickname;
      await site.rename();
      window.prompt = ask;
    },
    // 아이템 칸 자리의 이름을 바꾼다. 묻는 창에 name을 넣는다. null이면 취소한다.
    async renameItemTo(itemId, slotNo, name) {
      window.prompt = () => name;
      await site.renameItemSlot(itemId, slotNo);
      window.prompt = ask;
    },
    reopen: (options) => openSite(t, { storage: stored(), clock, server, ask, database, beforeRun, ...options }),
    // 저장 공간에 다른 탭이 적은 값을 아직 모르는 탭을 하나 더 연다.
    openOtherTab: (options) => openSite(t, { storage, clock, server, ask, database, ...options }),
    ...makeUi(window.document, settle),
  };
  await settle();
  return site;
}

// 화면 구조에 기대는 부분은 여기에만 둔다. 구조가 바뀌면 이 함수만 고친다.
function makeUi(document, settle) {
  const card = (bossId) => [...document.querySelectorAll('.boss-card')].find((element) => element.dataset.boss === bossId);
  const entryRow = (bossId, entryNo) => card(bossId).querySelector(`.entry[data-entry="${entryNo}"]`);
  const tabs = () => [...document.querySelectorAll('.char-tab:not(.char-add)')];
  const itemCard = (itemId) => [...document.querySelectorAll('.item-card[data-item]')].find((element) => element.dataset.item === itemId);
  const itemSlot = (itemId, slotNo) => itemCard(itemId).querySelector(`.item-slot[data-slot="${slotNo}"]`);
  const eventCard = (eventId) => [...document.querySelectorAll('.event-card')].find((element) => element.dataset.event === eventId);
  const hideButton = (id) => (card(id) ?? itemCard(id) ?? eventCard(id)).querySelector('.hide-card');
  const modal = () => [...document.querySelectorAll('dialog')].filter((dialog) => dialog.open).at(-1); // 맨 위에 열린 창
  const click = async (button) => {
    button.click();
    await settle();
  };
  const isVisible = (element) => Boolean(element) && !element.closest('[hidden]');

  return {
    nicknames: () => tabs().map((tab) => tab.textContent),
    selectedNickname: () => document.querySelector('.char-tab.active')?.textContent ?? null,
    select: (index) => click(tabs()[index]),
    askAdd: () => click(document.querySelector('.char-add')),
    typeNickname(nickname) {
      const input = modal().querySelector('input');
      input.value = nickname;
      input.dispatchEvent(new document.defaultView.Event('input'));
    },
    // 캐릭터를 추가한다. nickname이 없으면 채워져 있는 닉네임을 그대로 쓴다.
    async addCharacter(nickname) {
      await this.askAdd();
      if (nickname !== undefined) this.typeNickname(nickname);
      await this.accept();
    },
    async pressEnter(options) {
      modal().querySelector('input').dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'Enter', ...options }));
      await settle();
    },
    canAccept: () => !modal().querySelector('button').disabled,
    canAdd: () => isVisible(document.querySelector('.char-add')) && !document.querySelector('.char-add').disabled,
    rename: () => click(document.getElementById('change-nickname')), // 새 닉네임은 ask로 정한다
    askDelete: () => click(document.getElementById('delete-character')),

    // 화면에 보이는 보스 카드. 가린 카드는 가림 설정 모드에서만 보인다.
    bosses: () => [...document.querySelectorAll('.boss-card')].filter(isVisible).map((element) => element.dataset.boss),
    // 가림 설정 모드 (docs/보스-카드-가리기)
    canHide: () => isVisible(document.getElementById('toggle-hiding')) && !document.getElementById('toggle-hiding').disabled,
    toggleHiding: () => click(document.getElementById('toggle-hiding')),
    isHidingOn: () => document.getElementById('toggle-hiding').getAttribute('aria-pressed') === 'true',
    pressCard: (bossId) => click(card(bossId)),
    // 흐리게 보이는 가린 카드
    fadedBosses: () => [...document.querySelectorAll('.boss-card.is-hidden')].filter(isVisible).map((element) => element.dataset.boss),
    isCardSaving: (bossId) => card(bossId).getAttribute('aria-busy') === 'true',
    // "가린 항목 n개". 보스와 아이템 칸을 함께 센다. 보이지 않으면 null
    hiddenCount: () => (isVisible(document.querySelector('.hidden-count')) ? Number(document.querySelector('.hidden-count').dataset.count) : null),
    pressHiddenCount: () => click(document.querySelector('.hidden-count')),
    // 펼친 목록에 있는 것의 id. 펼치지 않았으면 null
    hiddenList: () => (isVisible(document.querySelector('.hidden-list')) ? [...document.querySelectorAll('.show-again')].map((button) => button.dataset.id) : null),
    hiddenNames: () => [...document.querySelectorAll('.show-again-name')].map(({ textContent }) => textContent),
    isShowingAgain: (id) => [...document.querySelectorAll('.show-again')].find((button) => button.dataset.id === id).getAttribute('aria-busy') === 'true',
    // 키보드로 버튼에 간다. 어디에 있는지는 focusPlace로 본다.
    focusHide: (id) => hideButton(id).focus(),
    focusShowAgain: (id) => [...document.querySelectorAll('.show-again')].find((button) => button.dataset.id === id).focus(),
    // 초점이 있는 곳. 'count'(가린 항목 n개), '다시 보이기 <id>', '가리기 <id>'. 그 밖이거나 보이지 않으면 null
    focusPlace() {
      const focused = document.activeElement;
      if (!isVisible(focused) || focused.disabled) return null;
      if (focused.matches('.hidden-count')) return 'count';
      if (focused.matches('.show-again')) return `다시 보이기 ${focused.dataset.id}`;
      const shownCard = focused.matches('.hide-card') ? focused.parentElement.dataset : {};
      const id = shownCard.boss ?? shownCard.item ?? shownCard.event;
      return id ? `가리기 ${id}` : null;
    },
    showAgain: (id) => click([...document.querySelectorAll('.show-again')].find((button) => button.dataset.id === id)),
    // 카드의 가리기 버튼. id: 보스, 아이템 칸, 이벤트의 id
    hide: (id) => click(hideButton(id)),
    canHideCard: (id) => isVisible(hideButton(id)) && !hideButton(id).disabled,
    hideLabel: (id) => hideButton(id).getAttribute('aria-label'), // 화면을 읽어 주는 프로그램이 읽는 이름
    // 방금 가린 것을 되돌리는 알림의 글. 보이지 않으면 null
    isUndoing: () => document.querySelector('.hidden-notice-undo').getAttribute('aria-busy') === 'true',
    hiddenNotice: () => (isVisible(document.querySelector('.hidden-notice')) ? document.querySelector('.hidden-notice-text').textContent : null),
    undoHide: () => click(document.querySelector('.hidden-notice-undo')),
    // 모든 구역이 비었을 때의 "어라... 아무 것도 안보이네요" (docs/기간제-아이템 I-17)
    isAllHiddenShown: () => isVisible(document.querySelector('.nothing-shown')),
    recordNow: (bossId) => click(card(bossId).querySelector('.btn-primary')),
    askRecordAt: (bossId) => click(card(bossId).querySelector('.btn-manual')),
    // 열린 창에서 시각을 고른다. time이 null이면 입력란을 비운다. chooseTime은 저장까지 누른다.
    typeTime(time) {
      const input = modal().querySelector('input[type="datetime-local"]');
      input.value = time === null ? '' : toLocalText(time);
      for (const type of ['input', 'change']) input.dispatchEvent(new document.defaultView.Event(type));
      return settle();
    },
    async chooseTime(time) {
      await this.typeTime(time);
      await this.accept();
    },
    async recordAt(bossId, time) {
      await this.askRecordAt(bossId);
      if (modal()) await this.chooseTime(time); // 저장하는 중이면 창이 열리지 않는다
    },
    reset: (bossId) => click(card(bossId).querySelector('.btn-reset')),
    // respawn은 요일을 뺀 입장 가능 시각이다. 요일은 weekdayOf로 본다.
    recordOf: (bossId) => {
      const clear = card(bossId).querySelector('.clear-time').textContent;
      if (clear === '-') return null;
      const respawn = card(bossId).querySelector('.respawn-time').cloneNode(true);
      respawn.querySelector('.respawn-day')?.remove();
      return { clear, respawn: respawn.textContent.replace(/\s+/g, ' ') };
    },
    // 입장마다 따로 도는 보스 (docs/보스-기록-개선). 입장 번호는 1부터다.
    recordEntry: (bossId, entryNo) => click(entryRow(bossId, entryNo).querySelector('.entry-record')),
    resetEntry: (bossId, entryNo) => click(entryRow(bossId, entryNo).querySelector('.entry-reset')),
    canRecordEntry: (bossId, entryNo) => isVisible(entryRow(bossId, entryNo).querySelector('.entry-record')) && !entryRow(bossId, entryNo).querySelector('.entry-record').disabled,
    isEntrySaving: (bossId, entryNo) => entryRow(bossId, entryNo).getAttribute('aria-busy') === 'true',
    // 입장 기록마다 { clear, respawn, timeLeft }. 기록이 없으면 null. respawn은 요일을 뺀 입장 가능 시각이다.
    entriesOf: (bossId) => [...card(bossId).querySelectorAll('.entry')].map((row) => {
      if (row.classList.contains('empty')) return null;
      const respawn = row.querySelector('.entry-respawn').cloneNode(true);
      respawn.querySelector('.respawn-day')?.remove();
      return { clear: row.querySelector('.entry-clear').textContent.match(/\d\d\/\d\d \d\d:\d\d/)?.[0], respawn: respawn.textContent.replace(/\s+/g, ' '), timeLeft: row.querySelector('.entry-left').textContent };
    }),
    // 남은 입장 횟수와 지금 들어갈 수 있는지. kind: idle(기록 없음), ready(모두), some(일부), waiting(남은 입장 없음)
    // next: 남은 입장이 없을 때 보이는 다음 입장의 시:분. weekday: 그 요일. 없으면 null
    entrySummary: (bossId) => {
      const summary = card(bossId).querySelector('.entry-summary');
      return { free: Number(card(bossId).dataset.free), kind: summary.dataset.kind, next: summary.textContent.match(/\d\d:\d\d/)?.[0] ?? null, weekday: summary.querySelector('.respawn-day')?.textContent ?? null };
    },
    // 과거 시간 입력 창에서 고를 수 있는 입장 번호와 골라 둔 입장 번호. 고르는 칸이 없으면 []와 null
    entryChoices: () => [...modal().querySelectorAll('input[type="radio"]')].map((radio) => Number(radio.value)),
    chosenEntry: () => Number(modal().querySelector('input[type="radio"]:checked')?.value) || null,
    chooseEntry(entryNo) {
      for (const radio of modal().querySelectorAll('input[type="radio"]')) radio.checked = Number(radio.value) === entryNo;
    },
    // 기록 버튼의 글자와 기록한 시각 앞에 붙는 말 (B-11, B-12)
    recordLabel: (bossId) => card(bossId).querySelector('.btn-primary').textContent,
    timeLabel: (bossId) => (card(bossId).querySelector('.clear-line')?.firstChild ?? card(bossId).querySelector('.entry-clear')).textContent.replace(/ [\d/: -]*$/, '').trim(),
    // 보스 카드의 이름과 그림 (B-13~B-15). image: 불러오는 그림의 주소. emoji: 그림 대신 보이는 이모지. 없으면 null
    bossName: (bossId) => card(bossId).querySelector('.boss-name').textContent,
    bossArt: (bossId) => {
      const art = card(bossId).querySelector('.boss-art');
      return { image: art?.querySelector('img')?.src ?? null, emoji: art?.querySelector('.boss-emoji')?.textContent ?? null };
    },
    // 보스 카드의 그림을 불러오지 못한 것처럼 한다. jsdom은 그림을 받지 않는다.
    failImage: (bossId) => card(bossId).querySelector('.boss-art img').dispatchEvent(new document.defaultView.Event('error')),
    // 입장 가능 시각에 붙은 요일. 붙지 않았으면 null
    weekdayOf: (bossId) => card(bossId).querySelector('.respawn-day')?.textContent ?? null,
    timeLeft: (bossId) => card(bossId).querySelector('.timer-display').textContent,
    isReady: (bossId) => card(bossId).querySelector('.timer-display').classList.contains('ready'),
    canRecord: (bossId) => isVisible(card(bossId)?.querySelector('.btn-primary')) && !card(bossId).querySelector('.btn-primary').disabled,
    canEditCharacters: () => ['change-nickname', 'delete-character'].some((id) => isVisible(document.getElementById(id)) && !document.getElementById(id).disabled),

    mode: () => document.getElementById('timer-status').dataset.mode,
    // 안내에 있는 버튼의 종류 (notices.js의 action). 예: ['merge', 'choose_merge']
    statusActions: () => [...document.querySelectorAll('.status-button')].map((button) => button.dataset.action),
    // 안내에 담긴 수. 미뤄 둔 합치기에서는 더 지워야 하는 캐릭터 수다. 없으면 null
    statusCount: () => numberOf(document.getElementById('timer-status').dataset.count),
    hasStatusNotice: () => isVisible(document.querySelector('.status-notice')),
    pressStatusButton: (index = 0) => click(document.querySelectorAll('.status-button')[index]), // 다시 시도, 새로 시작하기, 로그인, 합치기

    canLogIn: () => isVisible(document.querySelector('.btn-login')),
    askLogIn: () => click(document.querySelector('.btn-login')),
    isLoggedIn: () => isVisible(document.querySelector('.btn-profile')),
    isMoving: () => isVisible(document.querySelector('.status-moving')),
    loginFailure: () => modal()?.querySelector('.modal-alert')?.dataset.kind ?? null,
    toggleMenu: () => click(document.querySelector('.btn-profile')),
    isMenuOpen: () => isVisible(document.querySelector('.profile-menu')),
    async openProfile() {
      await this.toggleMenu();
      await click(document.querySelectorAll('.profile-menu-item')[0]);
    },
    async logOut() {
      await this.toggleMenu();
      await click(document.querySelectorAll('.profile-menu-item')[1]);
    },
    chooseLogOutEverywhere: () => click(modal().querySelector('.btn-manual')),
    chooseDeleteAccount: () => click(modal().querySelector('.btn-danger')),
    // 사진이면 주소, 기본 그림이면 null
    picture: () => document.querySelector('.btn-profile img')?.src ?? null,
    async failPicture() {
      document.querySelector('.btn-profile img').dispatchEvent(new document.defaultView.Event('error'));
      await settle();
    },
    canShare: () => isVisible(document.getElementById('open-share')) && !document.getElementById('open-share').disabled,
    askShare: () => click(document.getElementById('open-share')),
    // 공유 모달에 보이는 내용. character: 고른 캐릭터의 닉네임
    shown() {
      const select = modal().querySelector('.share-character');
      return { character: select.selectedOptions[0]?.textContent ?? null, link: modal().querySelector('.share-link').value };
    },
    // 공유 모달에서 고를 수 있는 캐릭터의 닉네임
    shareChoices: () => [...modal().querySelector('.share-character').options].map(({ textContent }) => textContent),
    canChooseShared: () => !modal().querySelector('.share-character').disabled,
    // 공유 모달에서 닉네임으로 캐릭터를 고른다. 누를 수 없으면 아무것도 하지 않는다.
    async chooseShared(nickname) {
      const select = modal().querySelector('.share-character');
      if (select.disabled) return;
      select.value = [...select.options].find(({ textContent }) => textContent === nickname).value;
      select.dispatchEvent(new document.defaultView.Event('change'));
      await settle();
    },
    copyInvite: () => click(modal().querySelector('.share-copy')),
    makeNewInvite: () => click(modal().querySelector('.share-new-invite')),
    resetShare: () => click(modal().querySelector('.share-reset')),

    // 보고 있는 공유받은 타이머의 이름. 내 타이머면 null
    sharedName: () => (isVisible(document.getElementById('shared-title')) ? document.querySelector('.shared-name').textContent : null),
    canOpenList: () => isVisible(document.getElementById('open-timer-list')),
    isListBusy: () => document.getElementById('open-timer-list').getAttribute('aria-busy') === 'true', // 목록의 요청을 기다리는 중
    askList: () => click(document.getElementById('open-timer-list')),
    listed: () => [...modal().querySelectorAll('.timer-choice')].slice(1).map((button) => button.title), // 공유받은 타이머의 이름
    openListed: (name) => click([...modal().querySelectorAll('.timer-choice')].find((button) => button.title === name)),
    openMine: () => click(modal().querySelector('.timer-choice')),
    leaveListed: (index) => click(modal().querySelectorAll('.timer-leave')[index]),
    logInFromList: () => click(modal().querySelector('.btn-discord')),

    canMerge: () => Boolean(modal().querySelector('.btn-primary')) && modal().dataset.kind === 'merge',
    dropMerge: () => click(modal().querySelector('.btn-danger')),
    // 창의 바깥을 누른다. jsdom에서 창의 크기는 언제나 0이다.
    async pressOutside() {
      const target = modal() ?? document.body;
      target.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true, clientX: -1, clientY: -1 }));
      await settle();
    },
    async pressEscapeOnPage() {
      document.body.dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
    },
    // 보이는 안내의 종류. 없으면 빈 글자
    messageOf(bossId) {
      const message = card(bossId).querySelector('.save-message');
      return isVisible(message) && message.textContent !== '' ? message.dataset.kind : '';
    },
    isSaving: (bossId) => card(bossId).querySelector('.btn-primary').getAttribute('aria-busy') === 'true',
    // ── 기간제 아이템 (docs/기간제-아이템). 자리 번호는 1부터다 ──
    isItemSectionVisible: () => isVisible(document.getElementById('item-list')),
    isItemSectionBelowBosses: () => Boolean(document.getElementById('boss-list').compareDocumentPosition(document.getElementById('item-list')) & document.defaultView.Node.DOCUMENT_POSITION_FOLLOWING),
    // 화면에 보이는 아이템 칸. 가린 칸은 가림 설정 모드에서만 보인다.
    items: () => [...document.querySelectorAll('.item-card[data-item]')].filter(isVisible).map((element) => element.dataset.item),
    pressItemCard: (itemId) => click(itemCard(itemId)),
    fadedItems: () => [...document.querySelectorAll('.item-card[data-item].is-hidden')].filter(isVisible).map((element) => element.dataset.item),
    isItemCardSaving: (itemId) => itemCard(itemId).getAttribute('aria-busy') === 'true',
    itemCardMessageOf(itemId) {
      const message = itemCard(itemId).querySelector(':scope > .save-message');
      return isVisible(message) && message.textContent !== '' ? message.dataset.kind : '';
    },
    // 기간 버튼에 있는 선택지 id. 예: ['water', 'premium-water']
    itemOptions: (itemId, slotNo = 1) => [...itemSlot(itemId, slotNo).querySelectorAll('.item-use')].map((button) => button.dataset.option),
    useItem: (itemId, slotNo, optionId) => click(itemSlot(itemId, slotNo).querySelector(`.item-use[data-option="${optionId}"]`)),
    askUseItemAt: (itemId, slotNo) => click(itemSlot(itemId, slotNo).querySelector('.item-use-at')),
    resetItem: (itemId, slotNo) => click(itemSlot(itemId, slotNo).querySelector('.item-reset')),
    renameItemSlot: (itemId, slotNo) => click(itemSlot(itemId, slotNo).querySelector('.item-slot-name')), // 새 이름은 ask로 정한다
    canRenameItemSlot: (itemId, slotNo) => isVisible(itemSlot(itemId, slotNo).querySelector('.item-slot-name')) && !itemSlot(itemId, slotNo).querySelector('.item-slot-name').disabled,
    // 기록 버튼, 과거 시간 입력, 기록 지우기 중 누를 수 있는 것이 있는지
    canUseItem: (itemId, slotNo) => [...itemSlot(itemId, slotNo).querySelectorAll('.item-use, .item-use-at, .item-reset')].some((button) => isVisible(button) && !button.disabled),
    isItemSlotSaving: (itemId, slotNo) => itemSlot(itemId, slotNo).getAttribute('aria-busy') === 'true',
    // 자리에 보이는 것. name: 이름(없으면 null)   label: 이름이 있을 자리에 보이는 글자   used: 쓴 것   ends: 끝나는 시각(요일 빼고)
    // left: 남은 시간   stage: empty(기록 없음), ok, soon(7일 안), urgent(1시간 안), over(끝남)
    itemSlotOf(itemId, slotNo) {
      const slot = itemSlot(itemId, slotNo);
      const nameButton = slot.querySelector('.item-slot-name');
      const label = nameButton ? nameButton.cloneNode(true) : null;
      label?.querySelector('.item-pen')?.remove();
      const ends = slot.querySelector('.item-ends').cloneNode(true);
      ends.querySelector('.item-day')?.remove();
      return {
        name: nameButton && !nameButton.classList.contains('unnamed') ? label.textContent : null,
        label: label?.textContent ?? null,
        used: slot.querySelector('.item-used').textContent,
        ends: ends.textContent.replace(/\s+/g, ' ').trim(),
        weekday: slot.querySelector('.item-day')?.textContent ?? null,
        left: slot.querySelector('.item-left').textContent,
        stage: slot.dataset.stage,
      };
    },
    itemMessageOf(itemId, slotNo) {
      const message = itemSlot(itemId, slotNo).querySelector('.save-message');
      return isVisible(message) && message.textContent !== '' ? message.dataset.kind : '';
    },
    // 칸과 기간 버튼에 쓰는 그림의 주소
    itemImages: (itemId) => [...itemCard(itemId).querySelectorAll('img')].map((image) => image.src),
    // 과거 시간 입력 창에서 고를 수 있는 것의 글자
    modalChoices: () => [...modal().querySelectorAll('.entry-pick-item')].map((label) => label.textContent),
    // ── 할 일 (docs/할-일) ──
    hasTabs: () => isVisible(document.getElementById('content-tabs')),
    // tab: 'boss'(보스 타이머) 또는 'todo'(할 일)
    openTab: (tab) => click(document.querySelector(`[data-tab="${tab}"]`)),
    // 화면에 보이는 이벤트. 가린 이벤트는 가림 설정 모드에서만 보인다.
    events: () => [...document.querySelectorAll('.event-card')].filter(isVisible).map((element) => element.dataset.event),
    fadedEvents: () => [...document.querySelectorAll('.event-card.is-hidden')].filter(isVisible).map((element) => element.dataset.event),
    pressEvent: (eventId) => click(eventCard(eventId)),
    // 카드에 초점을 두고 키를 누른다. repeat: 누르고 있어서 되풀이된 것
    pressKeyOnEvent(eventId, key, { repeat = false } = {}) {
      eventCard(eventId).dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
      return settle();
    },
    failEventImage: (eventId) => eventCard(eventId).querySelector('img').dispatchEvent(new document.defaultView.Event('error')),
    isEventSaving: (eventId) => eventCard(eventId).getAttribute('aria-busy') === 'true',
    // due: 기한(요일 빼고)   left: 남은 시간   stage: ok, soon(7일 안), urgent(3일 안)   image: 그림의 주소. 없으면 null   notice: 공지의 주소. 없으면 null
    eventOf(eventId) {
      const element = eventCard(eventId);
      const due = element.querySelector('.event-due').cloneNode(true);
      const day = due.querySelector('.event-day');
      day.remove();
      return {
        name: element.querySelector('.item-name').textContent,
        due: due.textContent.replace(/\s+/g, ' ').trim(),
        weekday: day.textContent,
        left: element.querySelector('.event-left').textContent,
        stage: element.dataset.stage,
        image: element.querySelector('img')?.src ?? null,
        notice: element.querySelector('a')?.href ?? null,
      };
    },
    // 키보드로 공지에 갈 수 있는지. jsdom은 inert를 따르지 않아 직접 본다.
    canFocusNotice: (eventId) => eventCard(eventId).querySelector('a').closest('[inert]') === null,
    // 공지를 누른다. 새 창으로 열리면 그 주소를, 열리지 않으면 null을 준다.
    pressNotice(eventId) {
      const link = eventCard(eventId).querySelector('a');
      const isOpened = link.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
      return isOpened && link.target === '_blank' ? link.href : null;
    },
    eventMessageOf(eventId) {
      const message = eventCard(eventId).querySelector('.save-message');
      return isVisible(message) && message.textContent !== '' ? message.dataset.kind : '';
    },
    // 진행 중인 이벤트가 없다는 안내 (D-27)
    isNoEventsShown: () => isVisible(document.getElementById('no-events')),
    // 문의 (docs/문의/screen-design.md)
    toggleInquiry: () => click(document.getElementById('open-inquiry')),
    isInquiryOpen: () => isVisible(document.getElementById('inquiry-panel')),
    closeInquiry: () => click(document.querySelector('.inquiry-close')),
    canWriteInquiry: () => isVisible(document.querySelector('.inquiry-input')),
    logInFromInquiry: () => click(document.querySelector('.inquiry-log-in')),
    async writeInquiry(text) {
      const input = document.querySelector('.inquiry-input');
      input.value = text;
      input.dispatchEvent(new document.defaultView.Event('input'));
      await settle();
    },
    writtenInquiry: () => document.querySelector('.inquiry-input')?.value ?? null,
    canSendInquiry: () => isVisible(document.querySelector('.inquiry-send')) && !document.querySelector('.inquiry-send').disabled,
    sendInquiry: () => click(document.querySelector('.inquiry-send')),
    inquiryFailure: () => document.querySelector('.inquiry-alert')?.dataset.kind ?? null,
    inquiryLink: () => document.querySelector('.inquiry-link')?.href ?? null,
    isInquirySent: () => isVisible(document.querySelector('.inquiry-done')),
    writeNewInquiry: () => click(document.querySelector('.inquiry-again')),
    modalKind: () => modal()?.dataset.kind ?? null,
    // 창에 담긴 수. 합치기에서는 지워야 하는 캐릭터 수, 공유 초기화에서는 볼 수 없게 되는 사람 수다. 없으면 null
    modalCount: () => numberOf(modal()?.dataset.count),
    // 공유 모달 아래에 보이는 안내의 종류: 'copied', 'copy_failed', 'saving', 'saved'. 없으면 null
    shareMessage: () => modal().querySelector('.share-message').dataset.kind || null,
    modalText: () => modal().textContent,
    statusText: () => document.getElementById('timer-status').textContent,
    accept: () => click(modal().querySelector('button')),
    cancel: () => click(modal().querySelector('.btn-reset')),
    async pressEscape() {
      modal().close();
      await settle();
    },
  };
}

const numberOf = (text) => (text === undefined ? null : Number(text));

function toLocalText(time) {
  const local = new Date(time);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 16);
}

// 화면에 나오는 시각의 모양
export function shownTime(time) {
  const [, month, day, clock] = toLocalText(time).match(/-(\d\d)-(\d\d)T(.*)/);
  return `${month}/${day} ${clock}`;
}

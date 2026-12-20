// 시작점. 시계, 저장 공간, 서버 요청을 각 파일에 넣어 주고 타이머를 연다.

import { createBrowserStorage } from './browser-storage.js';
import { makeLoginAddress, takeLoginReturn } from './discord-login.js';
import { createSaveQueue } from './save-queue.js';
import { createScreenState } from './screen-state.js';
import { createBossCards } from './screens/boss-cards.js';
import { createCharacterTabs } from './screens/character-tabs.js';
import { createLoginModals } from './screens/login.js';
import { createModal } from './screens/modal.js';
import { createProfileMenu } from './screens/profile-menu.js';
import { createTimerStatus } from './screens/timer-status.js';
import { createServerApi } from './server-api.js';
import { createUserActions } from './user-actions.js';

const now = () => Date.now();
const newId = () => crypto.randomUUID();
const storage = createBrowserStorage(window.localStorage, newId);
const state = createScreenState();
const modal = createModal({ document });
const loginModals = createLoginModals({ document, modal });
const readSetting = (name) => document.querySelector(`meta[name="${name}"]`).content;

const profileMenu = createProfileMenu({
  document,
  modal,
  onLogIn: () => actions.logIn(),
  onOpenProfile: () => actions.openProfile(),
  onLogOut: () => actions.logOut(),
});
const timerStatus = createTimerStatus({
  document,
  now,
  actions: {
    retry: () => actions.reconnect(),
    start_new: () => actions.startNewTimer(),
    log_in: () => actions.logIn(),
    log_out: () => actions.logOut(),
    merge: () => actions.merge(),
    choose_merge: () => actions.chooseMerge(),
  },
});
const characterTabs = createCharacterTabs({
  document,
  onSelect: (id) => actions.selectCharacter(id),
  onAdd: () => actions.addCharacter(),
  onRename: () => actions.changeNickname(),
  onDelete: () => actions.deleteCharacter(),
});
const bossCards = createBossCards({
  document,
  now,
  onRecordNow: (boss) => actions.recordNow(boss),
  onRecordAt: (boss) => actions.recordAt(boss),
  onReset: (boss) => actions.resetRecord(boss),
});

const actions = createUserActions({
  state,
  storage,
  api: createServerApi({
    address: readSetting('api-url'),
    fetch: (address, options) => window.fetch(address, options),
    storage,
  }),
  queue: createSaveQueue(),
  modal,
  askLogin: loginModals.askLogin,
  askMerge: loginModals.askMerge,
  askProfile: profileMenu.askProfile,
  drawScreens() {
    profileMenu.show(state);
    timerStatus.show(state);
    characterTabs.show(state);
    bossCards.show(state);
  },
  now,
  newId,
  askNickname: (nickname) => window.prompt('변경할 캐릭터 닉네임을 입력하세요:', nickname),
  isTabVisible: () => document.visibilityState === 'visible',
  reloadPage: () => window.location.reload(),
  // 돌아올 주소는 사이트의 첫 주소다. 디스코드와 서버(SITE_URL)에 등록한 주소와 같아야 한다.
  goToDiscord: (loginState) => window.open(
    makeLoginAddress({ clientId: readSetting('discord-client-id'), siteAddress: new URL('./', window.location.href).href, state: loginState }),
    '_self',
  ),
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') actions.returnToTab();
});
// 다른 탭이나 창에서 저장 공간을 바꿨을 때
window.addEventListener('storage', () => actions.followOwner());
window.addEventListener('online', () => actions.reconnect());
actions.open(takeLoginReturn(window));

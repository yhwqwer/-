// 시작점. 시계, 저장 공간, 서버 요청을 각 파일에 넣어 주고 타이머를 연다.

import { createBrowserStorage } from './browser-storage.js';
import { createSaveQueue } from './save-queue.js';
import { createScreenState } from './screen-state.js';
import { createBossCards } from './screens/boss-cards.js';
import { createCharacterTabs } from './screens/character-tabs.js';
import { createModal } from './screens/modal.js';
import { createTimerStatus } from './screens/timer-status.js';
import { createServerApi } from './server-api.js';
import { createUserActions } from './user-actions.js';

const now = () => Date.now();
const newId = () => crypto.randomUUID();
const storage = createBrowserStorage(window.localStorage, newId);
const state = createScreenState();

const timerStatus = createTimerStatus({ document, now, onRetry: () => actions.reconnect(), onStartNew: () => actions.startNewTimer() });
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
    address: document.querySelector('meta[name="api-url"]').content,
    fetch: (address, options) => window.fetch(address, options),
    readEditKey: storage.readEditKey,
  }),
  queue: createSaveQueue(),
  modal: createModal({ document }),
  draw() {
    timerStatus.show(state);
    characterTabs.show(state);
    bossCards.show(state);
  },
  now,
  newId,
  askNickname: (nickname) => window.prompt('변경할 캐릭터 닉네임을 입력하세요:', nickname),
  isTabVisible: () => document.visibilityState === 'visible',
  reloadPage: () => window.location.reload(),
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') actions.returnToTab();
});
window.addEventListener('online', () => actions.reconnect());
actions.open();

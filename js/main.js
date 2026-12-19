// 시작점. 시계와 저장 공간을 각 파일에 넣어 주고 화면을 처음 그린다.

import { bosses } from './boss-list.js';
import { createBrowserStorage } from './browser-storage.js';
import { createScreenState } from './screen-state.js';
import { createBossCards } from './screens/boss-cards.js';
import { createCharacterTabs } from './screens/character-tabs.js';
import { createUserActions } from './user-actions.js';

const now = () => Date.now();
const storage = createBrowserStorage(window.localStorage);

const characterTabs = createCharacterTabs({
  document,
  onSelect: (character) => actions.selectCharacter(character),
});
const bossCards = createBossCards({
  document,
  now,
  onRecordNow: (boss) => actions.recordNow(boss),
  onRecordAt: (boss, clearTime) => actions.recordAt(boss, clearTime),
  onReset: (boss) => actions.resetRecord(boss),
});
const actions = createUserActions({
  state: createScreenState(storage),
  storage,
  bosses,
  characterTabs,
  bossCards,
  now,
  ask: (message, value) => window.prompt(message, value),
});

document.getElementById('change-nickname').addEventListener('click', () => actions.changeNickname());
actions.showAll();

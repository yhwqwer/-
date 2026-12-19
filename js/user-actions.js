// 버튼을 눌렀을 때 할 일. 저장하고 화면을 바꾼다.

import { makeRecord } from './timer-rules.js';

export function createUserActions({ state, storage, bosses, characterTabs, bossCards, now, ask }) {
  function saveRecord(boss, clearTime) {
    const record = makeRecord(clearTime, boss.hours);
    storage.saveRecord(state.selected.id, boss.id, record);
    bossCards.showRecord(boss.id, record);
  }

  return {
    showAll() {
      characterTabs.show(state);
      bossCards.showAll(bosses, (boss) => storage.readRecord(state.selected.id, boss.id));
    },

    selectCharacter(character) {
      state.selected = character;
      this.showAll();
    },

    changeNickname() {
      const nickname = ask('변경할 캐릭터 닉네임을 입력하세요:', state.selected.nickname)?.trim();
      if (!nickname) return;

      state.selected.nickname = nickname;
      storage.saveNickname(state.selected.id, nickname);
      characterTabs.show(state);
    },

    recordNow: (boss) => saveRecord(boss, now()),
    recordAt: (boss, clearTime) => saveRecord(boss, clearTime),

    resetRecord(boss) {
      storage.deleteRecord(state.selected.id, boss.id);
      bossCards.clearRecord(boss.id);
    },
  };
}

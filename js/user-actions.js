// 페이지를 열거나 버튼을 눌렀을 때 할 일. 서버에 저장하고, 서버가 확인하면 화면에 반영한다 (C-2).
// 먼저 화면에 보여주고 저장하는 것은 닉네임 변경과 캐릭터 지우기뿐이다 (3.3).

import {
  deleteQuestion, newCharacterQuestion, notEditableNotice, rejectedNotice, selectedGoneNotice, startNewQuestion, target, timeQuestion, unconfirmedNotice, updateRequiredNotice,
  wrongInput,
} from './notices.js';
import { cardId } from './screen-state.js';
import { Rejected, Unconfirmed } from './server-api.js';
import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH, countLetters, cutNickname, findWrongTime } from './timer-rules.js';

export function createUserActions({ state, api, storage, queue, modal, draw, now, newId, askNickname, isTabVisible, reloadPage }) {
  let loading = null;
  let deniedEditKey = null; // 서버가 맞는 타이머가 없다고 답한 수정 키
  let usedSelected = false; // 캐릭터 추가를 기다리는 사이에 보고 있던 캐릭터를 썼는지
  let lateNotices = []; // 서버와 끊겨 알리지 못한 것. 다시 연결되면 알린다.

  // ── 불러오기 ──

  // 저장과 겹쳐서 불러온 내용은 버리고, 저장이 모두 끝난 뒤 다시 불러온다 (T-14).
  async function loadLatest() {
    for (;;) {
      await queue.waitUntilEmpty();
      const startedCount = queue.startedCount();
      const editKey = storage.readEditKey();
      const [content, error] = await load().then((loaded) => [loaded], (reason) => [null, reason]);
      if (queue.startedCount() !== startedCount) continue;

      if (content) showLoaded(content);
      else showLoadFailure(error, editKey);
      draw();
      if (state.mode !== 'ready') return false;
      for (const notice of lateNotices.splice(0)) modal.tell(notice);
      return true;
    }
  }

  // 이미 불러오는 중이면 함께 기다린다.
  function refresh() {
    loading ??= loadLatest().finally(() => { loading = null; });
    return loading;
  }

  async function load() {
    const oldCharacters = storage.readOldCharacters();
    if (oldCharacters.length === 0) return api.loadTimer();

    // 서버를 쓰기 전의 기록을 먼저 옮긴다 (G-11). 옮기면 최신 내용을 받는다.
    try {
      const ids = storage.readImportIds(oldCharacters.map(({ number }) => number));
      await prepareTimer();
      const content = await api.importCharacters(
        oldCharacters.map(({ number, nickname, records }) => ({
          createRequestId: ids[number],
          nickname: cutNickname(nickname) || `닉네임${number}`,
          records,
        })),
      );
      storage.finishImport();
      return content;
    } catch (cause) {
      throw ['no_permission', 'update_required'].includes(cause.code) ? cause : new ImportFailed('기존 기록을 옮기지 못함', { cause });
    }
  }

  function showLoaded({ bosses, timer }) {
    const before = state.selected;
    state.load({ loadedAt: now(), bosses, characters: timer?.characters ?? [] });
    // 말없이 다른 캐릭터로 바뀌면 엉뚱한 캐릭터에 기록할 수 있다.
    if (before && state.selected?.id !== before.id) modal.tell(selectedGoneNotice(before, state.selected));
    state.mode = 'ready';
    storage.saveCopy(state.copy);
  }

  function showLoadFailure(error, editKey) {
    if (error.code === 'update_required') return showUpdateRequired();
    if (error.code === 'no_permission') {
      storage.deleteCopy();
      state.clear();
      state.mode = 'no_permission';
      deniedEditKey = editKey;
    } else {
      state.mode = error instanceof ImportFailed ? 'import_failed' : 'offline';
    }
  }

  function showUpdateRequired() {
    if (state.mode === 'update_required') return;
    state.mode = 'update_required';
    draw();
    modal.mustAccept({ ...updateRequiredNotice, yes: '새로고침' }).then(reloadPage);
  }

  // ── 저장 ──

  // 타이머가 없으면 만들고 수정 키를 받는다 (G-2, G-9). 첫 캐릭터를 추가하거나 기존 기록을 옮길 때 부른다.
  async function prepareTimer() {
    if (storage.readEditKey()) return;
    const { editKey } = await api.createTimer(storage.readNewTimerId());
    storage.saveEditKey(editKey);
  }

  // 서버에 저장하고, 실패하면 최신 내용을 불러온 뒤 알린다 (3.1). send는 저장이 확인되면 state를 바꾼다.
  // what: 무엇을 저장하는지 (notices.js의 target)
  async function save(characterId, what, send, showUnconfirmed = modal.tell) {
    try {
      await queue.add(characterId, async () => {
        await send();
        storage.saveCopy(state.copy);
      });
    } catch (error) {
      if (error instanceof Rejected) return handleRejected(error, what);
      if (!(error instanceof Unconfirmed)) console.error(error);
      // 타이머를 처음 만드는 저장이었다면 불러올 기록이 없다.
      if (!storage.readEditKey()) showUnconfirmed(unconfirmedNotice(false, what));
      else if (await refresh()) showUnconfirmed(unconfirmedNotice(true, what));
      else lateNotices.push(unconfirmedNotice(true, what));
    }
  }

  async function handleRejected(error, what) {
    if (error.code === 'update_required') return showUpdateRequired();
    // 보고 있던 캐릭터였으면 불러오면서 먼저 알린다. 제목이 같아 그 창에 더해진다.
    if (error.code === 'character_gone') await refresh();
    modal.tell(rejectedNotice(error, what));
    // 요청 수 제한은 기다리면 되는 거절이라 화면이 틀린 것이 아니다.
    if (!['character_gone', 'too_many_requests'].includes(error.code)) await refresh();
  }

  // 보스 카드의 저장. 끝날 때까지 그 카드의 버튼을 누를 수 없게 한다.
  async function saveOnCard(character, boss, send) {
    const card = cardId(character.id, boss.id);
    if (state.mode !== 'ready' || state.saving.has(card)) return;

    state.saving.add(card);
    state.messages.delete(card);
    draw();
    await save(character.id, target.record(character, boss), send, (notice) => {
      // 다른 캐릭터나 다른 탭을 보고 있으면 카드의 안내를 보지 못한다.
      if (state.selected?.id === character.id && isTabVisible()) state.messages.set(card, notice);
      else modal.tell(notice);
    });
    state.saving.delete(card);
    draw();
  }

  const recordBoss = (character, boss, clearedAt) => saveOnCard(character, boss, async () => {
    const saved = await api.saveRecord(character.id, boss.id, clearedAt);
    state.confirmRecord(character.id, boss.id, saved.clearedAt);
  });

  // 묻는 창에 답한 뒤에 부른다. 창을 열어 둔 사이에 서버와 끊겼으면 알린다.
  function isStillEditable() {
    if (state.mode !== 'ready') modal.tell(notEditableNotice);
    return state.mode === 'ready';
  }

  function useSelected() {
    usedSelected = true;
    return state.selected;
  }

  // [낙관적 반영] 화면에 먼저 보여주고 저장한다. 저장에 실패하면 서버에 저장된 상태로 돌아간다.
  async function saveEarly(change, what, send) {
    state.showEarly(change);
    draw();
    await save(change.id, what, async () => {
      await send();
      state.removeEarly(change);
      draw();
    });
    state.removeEarly(change);
    draw();
  }

  return {
    // 페이지를 열 때. 최신 내용을 기다리는 동안 사본을 보여준다 (T-17).
    async open() {
      const copy = storage.readCopy();
      if (copy) state.load(copy);
      draw();
      await refresh();
    },

    // 탭으로 돌아올 때 (T-8)
    async returnToTab() {
      if (state.mode === 'update_required') return;
      state.messages.clear();
      await refresh();
    },

    // 서버와 다시 연결됐거나 "다시 시도"를 누를 때 (T-10)
    async reconnect() {
      if (state.mode !== 'offline' && state.mode !== 'import_failed') return;
      state.mode = 'loading';
      draw();
      await refresh();
    },

    // 서버에 없는 타이머의 수정 키를 지우고 빈 타이머를 연다 (T-11).
    async startNewTimer() {
      if (!await modal.ask(startNewQuestion)) return;
      await loading; // 예전 수정 키로 불러오는 중이면 그 답이 새 타이머를 덮지 않게 기다린다
      if (state.mode !== 'no_permission') return;
      // 그 사이에 다른 탭에서 새 타이머를 만들었으면 그 키를 지우지 않고 그 타이머를 연다.
      if (storage.readEditKey() === deniedEditKey) storage.deleteEditKey();
      lateNotices = [];
      state.mode = 'loading';
      draw();
      await refresh();
    },

    selectCharacter(id) {
      usedSelected = true;
      state.select(id);
      draw();
    },

    // 닉네임을 정하면 바로 서버에 만든다 (T-1). 미루면 저장한 순서가 화면에서 추가한 순서와 달라진다.
    async addCharacter() {
      if (state.mode !== 'ready') return;
      if (state.characters.length >= MAX_CHARACTERS) return modal.tell({ kind: 'too_many_characters', ...wrongInput.characters });
      const nickname = await modal.askNickname(newCharacterQuestion, unusedNickname(state.characters), isRightNickname);
      if (nickname === null || !isStillEditable()) return;

      state.adding = true;
      usedSelected = false;
      draw();
      const createRequestId = newId();
      await save(createRequestId, target.newCharacter(nickname), async () => {
        await prepareTimer();
        const saved = await api.createCharacter(createRequestId, nickname);
        state.confirmNewCharacter({ id: saved.characterId, createRequestId, nickname: saved.nickname });
      });
      state.adding = false;
      // 응답을 받지 못했어도 최신 내용에 있으면 만들어진 것이다.
      // 기다리는 사이에 기록하거나 다른 캐릭터를 골랐으면 그대로 둔다. 바꾸면 새 캐릭터에 잘못 기록할 수 있다.
      const added = state.characters.find((character) => character.createRequestId === createRequestId);
      if (added && !usedSelected) state.select(added.id);
      draw();
    },

    async changeNickname() {
      if (state.mode !== 'ready' || !state.selected) return;
      const { id, nickname: before } = useSelected();
      const nickname = askNickname(before)?.trim();
      if (!nickname || nickname === before) return;
      if (!isRightNickname(nickname)) return modal.tell({ kind: 'wrong_nickname', ...wrongInput.nickname });

      await saveEarly({ id, nickname }, target.nickname(before, nickname), async () => {
        const saved = await api.renameCharacter(id, nickname);
        state.confirmNickname(id, saved.nickname);
      });
    },

    async deleteCharacter() {
      if (state.mode !== 'ready' || !state.selected) return;
      const character = useSelected();
      if (!await modal.ask(deleteQuestion(character)) || !isStillEditable()) return;

      await saveEarly({ id: character.id, deleted: true }, target.deletion(character), async () => {
        await api.deleteCharacter(character.id);
        state.confirmDelete(character.id);
      });
    },

    // 보스 카드의 버튼은 캐릭터가 있을 때만 누를 수 있다. 시각을 보내지 않으면 서버 시각으로 저장한다 (T-7).
    recordNow: (boss) => recordBoss(useSelected(), boss),

    async recordAt(boss) {
      const character = useSelected();
      const clearedAt = await modal.askTime(timeQuestion(boss.name), now());
      if (clearedAt === null || !isStillEditable()) return;
      const wrong = findWrongTime(clearedAt, boss.cooldownMinutes, now());
      if (wrong) return modal.tell({ kind: `wrong_time_${wrong}`, ...wrongInput[wrong] });
      return recordBoss(character, boss, clearedAt);
    },

    resetRecord(boss) {
      const character = useSelected();
      return saveOnCard(character, boss, async () => {
        await api.resetRecord(character.id, boss.id);
        state.confirmRecord(character.id, boss.id, null);
      });
    },
  };
}

const isRightNickname = (nickname) => nickname !== '' && countLetters(nickname) <= MAX_NICKNAME_LENGTH;

// 새 캐릭터의 닉네임으로 채워 둘 것. 예: 닉네임3
function unusedNickname(characters) {
  let number = characters.length + 1;
  while (characters.some(({ nickname }) => nickname === `닉네임${number}`)) number += 1;
  return `닉네임${number}`;
}

class ImportFailed extends Error {}

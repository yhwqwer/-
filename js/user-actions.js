// 페이지를 열거나 버튼을 눌렀을 때 할 일. 서버에 저장하고, 서버가 확인하면 화면에 반영한다 (C-2).
// 먼저 화면에 보여주고 저장하는 것은 닉네임 변경과 캐릭터 지우기뿐이다 (3.3).

import {
  ACCOUNT_MODALS, accountFailedNotice, deleteAccountQuestion, deleteQuestion, deletionUnsureNotice, importFirstNotice, logOutEverywhereQuestion, loginFailedNotice, newCharacterQuestion, notEditableNotice, ownerChangedNotice, rejectedNotice,
  entryChoice, firstMadeNotice, itemTimeQuestion, selectedGoneNotice, startNewQuestion, storageFullNotice, target, timeQuestion, unconfirmedNotice, updateRequiredNotice, wrongInput,
} from './notices.js';
import { StorageFull } from './browser-storage.js';
import { pagePath } from './page-address.js';
import { fillTodos, revisionsOf } from './known-todos.js';
import { cardId, hiddenPartsOf, itemCardId, itemSlotId, partCardId } from './screen-state.js';
import { OwnerChanged, Rejected, Unconfirmed } from './server-api.js';
import { createInquiryActions } from './inquiry-actions.js';
import { createShareActions } from './share-actions.js';
import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH, countLetters, countToDelete, cutNickname, entrySlotsOf, entryTimesOf, entryToFill, findWrongTime, itemSlotOf, slotLabelOf } from './timer-rules.js';

export function createUserActions({
  state, api, storage, queue, modal, askLogin, askMerge, askProfile, askTimer, openShareModal, drawScreens, keepHiddenFocus, now, newId,
  askNickname, askItemName, isTabVisible, reloadPage, goToDiscord, copyText, openPage, showAddress, readPage, requestIds, inquiryWidget,
}) {
  let loading = null;
  let shownOwner = null; // 화면에 보여주는 타이머의 주인. 공유받은 타이머면 보는 사람 (readWho)
  let askingMerge = false;
  let deniedEditKey = null; // 서버가 맞는 타이머가 없다고 답한 수정 키
  let usedSelected = false; // 캐릭터 추가를 기다리는 사이에 보고 있던 캐릭터를 썼는지
  let lateNotices = []; // 서버와 끊겨 알리지 못한 것. 다시 연결되면 알린다.

  const isMine = () => state.page.kind === 'mine';
  const readWho = () => (isMine() ? storage.readOwner() : storage.readViewer());

  // 주소를 바꾸고 그 타이머를 처음부터 보여준다.
  function goTo(page) {
    state.page = page;
    showAddress(page);
    shownOwner = readWho();
  }

  function draw() {
    state.loggedIn = storage.readLogin() !== null;
    state.hasSharedTimers = storage.readViewer() !== null;
    drawScreens();
  }

  function clearScreen() {
    modal.close(ACCOUNT_MODALS);
    state.clear();
    state.messages.clear();
    state.postponedMerge = null;
    state.hiding = false;
    state.justHidden = null;
    state.mode = 'loading';
    lateNotices = [];
    draw();
  }

  // 화면에 보이던 타이머(owner)가 이제 쓰는 타이머가 아닌지. 다른 탭에서 로그인하거나 로그아웃하면 바뀐다.
  // 타이머가 없던 화면이면 다른 탭에서 만든 타이머를 이어서 쓴다.
  const isOwnerChanged = (owner) => owner !== null && readWho() !== owner;

  function tellOwnerChanged() {
    modal.tell(ownerChangedNotice);
    return refreshAndAsk();
  }

  // ── 불러오기 ──

  // 저장과 겹쳐서 불러온 내용은 버리고, 저장이 모두 끝난 뒤 다시 불러온다 (T-14).
  async function loadLatest() {
    for (;;) {
      await queue.waitUntilEmpty();
      // 로그인하거나 로그아웃했으면 (다른 탭에서 했을 수도 있다) 보여주던 타이머를 치운다.
      if (readWho() !== shownOwner) {
        shownOwner = readWho();
        clearScreen();
      }
      const startedCount = queue.startedCount();
      const editKey = storage.readEditKey();
      const [content, error] = await load().then((loaded) => [loaded], (reason) => [null, reason]);
      if (queue.startedCount() !== startedCount || readWho() !== shownOwner) continue;

      // 내가 공유한 타이머면 내 타이머로 연다 (S-14).
      if (content?.mine) {
        goTo({ kind: 'mine' });
        showOwnCopy();
        draw();
        continue;
      }
      if (content && isMine()) showLoaded(content);
      else if (content) showShared(content);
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
    const { kind, code, address } = state.page;
    if (kind === 'invite') {
      if (!code) throw new Rejected({ code: 'invite_invalid' });
      if (storage.readLogin()) return api.current().joinTimer(code);
      const guestKey = storage.readGuestKey() ?? await requestIds.readGuestKey();
      const content = await api.current().joinTimer(code, guestKey);
      storage.saveGuestKey(guestKey); // 들어간 뒤에 적는다. 이 값이 있으면 공유받은 적이 있는 것으로 본다 (S-12).
      shownOwner = readWho();
      return content;
    }
    if (kind === 'shared') {
      // 로그인하지 않았고 초대 링크로 들어온 적도 없으면 볼 권한이 있을 수 없다.
      if (!address || storage.readViewer() === null) throw new Rejected({ code: 'no_permission' });
      return api.current().loadSharedTimer(address);
    }
    if (storage.readOldCharacters().length > 0) return importOldRecords();
    // 기다리는 사이에 화면의 내용이 바뀌어도, 보낸 변경 번호와 짝이 맞는 내용으로 채운다.
    const known = state.copy;
    return api.current().loadTimer(revisionsOf(known)).then((content) => ({ ...content, ...fillTodos(content, known) }));
  }

  // 서버를 쓰기 전의 기록을 서버로 옮긴다 (G-11). 옮기면 내 타이머의 최신 내용을 받는다.
  // 두 탭이 함께 옮겨도 같은 ID를 보내므로 서버는 한 번만 저장한다.
  async function importOldRecords() {
    const oldCharacters = storage.readOldCharacters();
    try {
      const ids = await requestIds.readCharacterIds(oldCharacters.map(({ number }) => number));
      const server = await prepareTimer(api.current());
      const content = await server.importCharacters(
        oldCharacters.map(({ number, nickname, records }) => ({
          createRequestId: ids[number],
          nickname: cutNickname(nickname) || `닉네임${number}`,
          records,
        })),
      );
      storage.finishImport();
      return content;
    } catch (cause) {
      throw ['no_permission', 'login_expired', 'update_required', 'storage_full'].includes(cause.code) ? cause : new ImportFailed('기존 기록을 옮기지 못함', { cause });
    }
  }

  // 최신 내용을 기다리는 동안 사본을 보여준다 (T-17).
  function showOwnCopy() {
    const copy = storage.readCopy();
    if (copy) state.load(copy);
  }

  // 최신 내용을 보여준다. 말없이 다른 캐릭터로 바뀌면 엉뚱한 캐릭터에 기록하거나 시간을 잘못 볼 수 있어서 알린다 (T-8).
  function showLatest(content) {
    const before = state.selected;
    state.load({ loadedAt: now(), ...content });
    if (before && !before.unsaved && state.selected?.id !== before.id) modal.tell(selectedGoneNotice(before, state.selected));
  }

  // events, todos: fillTodos의 결과. 언제나 모두 받는 응답(로그인, 합치기, 옮기기)에서는 그대로 꺼낸다.
  function showLoaded({ account, bosses, items, events, timer, todos = timer?.todos ?? null }) {
    showLatest({ account, bosses, items, events, todos, characters: timer?.characters ?? [] });
    if (storage.readMergeCount() === null) state.postponedMerge = null; // 다른 탭에서 골랐을 수 있다
    state.mode = 'ready';
    storage.saveCopy(state.copy);
  }

  function showShared({ address, name, bosses, items, timer }) {
    if (state.page.kind === 'invite') goTo({ kind: 'shared', address });
    showLatest({ name, bosses, items, characters: timer.characters });
    state.mode = 'view_only';
    storage.saveSharedCopy(address, state.copy);
  }

  function showLoadFailure(error, editKey) {
    if (error.code === 'update_required') return showUpdateRequired();
    if (!isMine() && ['no_permission', 'invite_invalid'].includes(error.code)) {
      if (state.page.address) storage.deleteSharedCopy(state.page.address);
      state.clear();
      state.mode = error.code === 'invite_invalid' ? 'invite_invalid' : 'not_shared';
      return;
    }
    if (error.code === 'no_permission' || error.code === 'login_expired') {
      if (error.code === 'login_expired') storage.deleteCopies();
      else storage.deleteCopy();
      state.clear();
      state.mode = error.code;
      deniedEditKey = editKey;
    } else {
      if (error instanceof ImportFailed) state.mode = 'import_failed';
      else state.mode = ['storage_full', 'too_many_requests'].includes(error.code) ? error.code : 'offline';
      // 공유받은 타이머는 권한이 없어졌을 수 있어서, 서버와 연결하지 못했을 때만 사본을 보여준다 (T-17).
      const copy = state.page.address && !state.hasContent ? storage.readSharedCopy(state.page.address) : null;
      if (copy) state.load(copy);
    }
  }

  function showUpdateRequired() {
    if (state.mode === 'update_required') return;
    state.mode = 'update_required';
    draw();
    modal.mustAccept({ ...updateRequiredNotice, yes: '새로고침' }).then(reloadPage);
  }

  // ── 저장 ──

  // 타이머가 없으면 만들고 수정 키를 받는다 (G-2, G-9). 캐릭터를 만들거나 기존 기록을 옮길 때 부른다.
  // 계정의 타이머는 서버가 알아서 만든다. 그 타이머에 요청을 보내는 server(server-api.js의 current)를 준다.
  async function prepareTimer(server) {
    if (server.owner !== null) return server;
    if (storage.readOwner() === null) {
      storage.saveEditKey(await createTimer(server));
      shownOwner = readWho();
    }
    return api.current();
  }

  // 새 타이머의 수정 키를 준다. 여러 탭이 함께 만들어도 같은 ID를 보내므로 같은 수정 키를 받는다.
  async function createTimer(server) {
    const create = async (id) => (await server.createTimer(id, storage.readIndexedDbError())).editKey;
    const id = await requestIds.readTimerId();
    try {
      return await create(id);
    } catch (error) {
      if (error.code !== 'no_permission') throw error;
      // 전에 이 ID로 만든 타이머는 계정으로 옮겨졌다.
      return create(await requestIds.replaceTimerId(id));
    }
  }

  // 서버에 캐릭터를 만든다. 만든 캐릭터의 ID와, 이어서 요청을 보낼 server를 준다.
  async function createCharacter(server, nickname, createRequestId = newId()) {
    const ready = await prepareTimer(server);
    const saved = await ready.createCharacter(createRequestId, nickname);
    state.confirmNewCharacter({ id: saved.characterId, createRequestId, nickname: saved.nickname });
    return { server: ready, id: saved.characterId };
  }

  // 서버에 저장하고, 실패하면 최신 내용을 불러온 뒤 알린다 (3.1). send는 저장이 확인되면 state를 바꾼다.
  // what: 무엇을 저장하는지 (notices.js의 target)
  async function save(characterId, what, send, showUnconfirmed = modal.tell) {
    if (isOwnerChanged(shownOwner)) return tellOwnerChanged();
    const server = api.current();
    try {
      await queue.add(characterId, async () => {
        await send(server);
        storage.saveCopy(state.copy);
      });
    } catch (error) {
      if (error instanceof OwnerChanged) return refresh();
      if (error instanceof Rejected) return handleRejected(error, what);
      // 서버에 보내기 전이나, 첫 타이머만 만들고 멈췄다. 저장된 기록은 없다.
      if (error instanceof StorageFull) return modal.tell(rejectedNotice(error, what));
      if (!(error instanceof Unconfirmed)) console.error(error);
      // 타이머를 처음 만드는 저장이었다면 불러올 기록이 없다.
      if (storage.readOwner() === null) showUnconfirmed(unconfirmedNotice(false, what));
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
  // entryNo: 저장하는 입장 번호. 모두 초기화면 null, 가리기나 다시 보이기면 'hidden'
  // what: 무엇을 저장하는지 (notices.js의 target)
  const saveOnCard = (character, boss, entryNo, what, send) => saveOnPart(character, cardId(character.id, boss.id), entryNo, what, send);

  // 카드나 아이템 칸 자리(part)의 저장. 끝날 때까지 그곳의 버튼을 누를 수 없게 한다. saving: state.saving에 둘 값
  async function saveOnPart(character, card, saving, what, send) {
    if (state.mode !== 'ready' || state.saving.has(card) || state.savingFirst) return;
    // 가림 설정 모드에서는 기록하거나 초기화하지 않는다 (docs/보스-카드-가리기 H-3). 아이템 칸도 같다.
    if (state.hiding && saving !== 'hidden') return;

    const { tab } = state;
    state.saving.set(card, saving);
    state.messages.delete(card);
    draw();
    await save(character.id, what, send, (notice) => {
      // 다른 캐릭터나, 사이트 안의 다른 탭이나, 브라우저의 다른 탭을 보고 있으면 카드의 안내를 보지 못한다.
      // 가림 설정 모드가 아니면 카드가 가려져 있을 수 있어서, 가리기의 안내는 카드에 두지 않는다.
      const isCardVisible = saving !== 'hidden' || state.hiding;
      if (isCardVisible && state.selected?.id === character.id && state.tab === tab && isTabVisible()) state.messages.set(card, notice);
      else modal.tell(notice);
    });
    state.saving.delete(card);
    draw();
  }

  // 저장하지 않은 첫 캐릭터면 먼저 서버에 만든다 (T-18). 그 캐릭터의 ID와 이어서 요청을 보낼 server를 준다.
  const saveFirst = (server, character) => (character.unsaved ? createCharacter(server, character.nickname) : { server, id: character.id });

  const recordBoss = (character, boss, entryNo, clearedAt) => saveOnCard(character, boss, entryNo, target.record(character, boss, entryNo), async (server) => {
    const { server: ready, id } = await saveFirst(server, character);
    const saved = await ready.saveRecord(id, boss.id, entryNo, clearedAt);
    state.confirmRecord(id, boss.id, entryNo, saved.clearedAt);
  });

  // 기간제 아이템 칸 자리의 저장 (docs/기간제-아이템). 아직 저장하지 않은 첫 캐릭터면 먼저 만든다 (T-18).
  // 칸을 가리는 동안에는 그 칸의 자리를 저장하지 않는다. 보스 카드에서 가리기와 기록이 서로 막는 것과 같다.
  async function saveOnSlot(character, item, slotNo, what, send) {
    if (state.saving.has(itemCardId(character.id, item.id))) return;
    await saveOnPart(character, itemSlotId(character.id, item.id, slotNo), slotNo, what, async (server) => {
      const { server: ready, id } = await saveFirst(server, character);
      await send(ready, id);
    });
  }

  // 종류마다 다른 요청과 화면 반영
  const HIDDEN_SAVES = {
    boss: { send: (server, ...hidden) => server.saveHidden(...hidden), confirm: state.confirmHidden },
    item: { send: (server, ...hidden) => server.saveHiddenItem(...hidden), confirm: state.confirmHiddenItem },
    event: { send: (server, ...hidden) => server.saveHiddenEvent(...hidden), confirm: (...hidden) => state.confirmHiddenEvent(...hidden) },
  };

  // 보스 카드, 아이템 칸, 이벤트를 가리거나 다시 보이게 한다. 서버가 확인한 뒤에 바꾼다 (docs/보스-카드-가리기 H-7).
  // 펫 칸은 한 번에 가린다 (docs/기간제-아이템 I-15). kind: boss, item, event   part: 보스, 아이템 칸, 이벤트
  async function saveHidden(kind, part, hidden) {
    if (!isMine()) return;
    const character = useSelected();
    // 자리를 저장하는 동안에는 칸을 가리지 않는다.
    if (kind === 'item' && Array.from({ length: part.slots }, (_, i) => itemSlotId(character.id, part.id, i + 1)).some((id) => state.saving.has(id))) return;
    const { send, confirm } = HIDDEN_SAVES[kind];
    let isSaved = false;
    await saveOnPart(character, partCardId(character.id, kind, part.id), 'hidden', target.hidden(character, part, hidden), async (server) => {
      const { server: ready, id } = await saveFirst(server, character);
      const saved = await send(ready, id, part.id, hidden);
      confirm(id, part.id, saved.hidden);
      const isUndone = state.justHidden?.characterId === id && state.justHidden.kind === kind && state.justHidden.part.id === part.id;
      // 모드에서는 가린 카드가 보여서 알리지 않는다. 응답을 기다리는 사이에 다른 캐릭터로 갔으면 그 캐릭터의 알림을 지우지 않는다.
      if (saved.hidden && !state.hiding && state.selected?.id === id) state.justHidden = { kind, part, characterId: id };
      else if (!saved.hidden && isUndone) state.justHidden = null;
      isSaved = true;
    });
    if (isSaved && !state.hiding) keepHiddenFocus(kind, part, hidden);
  }

  const useItem = (character, item, slotNo, option, usedAt) => saveOnSlot(character, item, slotNo, target.itemUse(character, slotLabelOf(item, slotNo), option), async (server, id) => {
    const saved = await server.useItem(id, item.id, slotNo, option.id, usedAt);
    state.confirmItemSlot(id, item.id, slotNo, { optionId: saved.optionId, usedAt: saved.usedAt });
  });

  // 묻는 창에 답한 뒤에 부른다. 창을 열어 둔 사이에 타이머가 바뀌었거나 서버와 끊겼으면 알린다.
  // owner: 창을 열 때의 shownOwner
  function isStillEditable(owner) {
    if (isOwnerChanged(owner)) {
      tellOwnerChanged();
      return false;
    }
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
    await save(change.id, what, async (server) => {
      await send(server);
      state.removeEarly(change);
      draw();
    });
    state.removeEarly(change);
    draw();
  }

  // ── 로그인 ──

  // 디스코드에서 돌아온 로그인을 마친다 (U-6). 로그인하지 못했으면 그 이유를 준다 (failure, notices.js의 loginFailedNotice).
  // share: 공유 모달을 이어서 열어야 하는지 (G-14)
  async function finishLogin({ code, cancelled, ...returned }) {
    // 이 브라우저가 시작한 로그인이 아니면 남이 만든 링크일 수 있다 (5.2).
    const returnTo = storage.finishLoginState(returned.state);
    if (!returnTo) return { failure: storage.readLogin() ? null : 'wrong_state', share: false };
    goTo(readPage(returnTo.page));
    return { failure: await sendLogin(code, cancelled), share: returnTo.share };
  }

  async function sendLogin(code, cancelled) {
    if (!code) return cancelled ? 'cancelled' : 'failed';

    const server = api.current();
    state.hasGuestTimer = server.editKey !== null;
    state.mode = 'logging_in';
    draw();
    try {
      const { token, askMerge: guest, ...content } = await server.logIn(code);
      storage.saveLogin(token, guest?.characterCount ?? null, server);
      shownOwner = readWho();
      if (isMine()) showLoaded(content);
      else state.mode = 'loading';
      return null;
    } catch (error) {
      state.mode = 'loading';
      if (error instanceof Rejected || error instanceof StorageFull) return error.code;
      if (!(error instanceof Unconfirmed)) console.error(error);
      return 'unconfirmed';
    }
  }

  // failure: 방금 로그인하지 못한 이유   forShare: 로그인한 뒤 공유 모달을 이어서 열지 (G-14)
  async function logIn({ failure = null, forShare = false } = {}) {
    if (!await askLogin(failure && loginFailedNotice(failure), forShare)) return;
    state.accountBusy = true;
    draw();
    try {
      // 예전 기록을 아직 옮기지 못했으면 먼저 옮긴다 (5.3).
      if (storage.readOldCharacters().length > 0 && !await importBeforeLogin()) return;
      await queue.waitUntilEmpty(); // 첫 타이머를 만드는 중에 떠나면 수정 키를 받지 못해 그 기록을 옮길 수 없다
    } finally {
      state.accountBusy = false; // 디스코드에서 뒤로 가기로 돌아와도 다시 누를 수 있게 한다
      draw();
    }
    const loginState = newId();
    try {
      // 쓸 수 없는 초대 링크로 돌아가면 또 같은 안내만 나오므로 내 타이머로 돌아간다.
      storage.saveLoginState(loginState, { page: state.mode === 'invite_invalid' ? '' : pagePath(state.page), share: forShare });
    } catch (error) {
      if (!(error instanceof StorageFull)) throw error;
      modal.tell(storageFullNotice);
      return;
    }
    goToDiscord(loginState);
  }

  // 옮겼으면 true를 주고, 옮기지 못했으면 알린다. 공유받은 타이머를 보는 중이면 화면은 그대로 둔다.
  async function importBeforeLogin() {
    let reason;
    if (isMine()) {
      if (await refresh()) return true;
      reason = state.mode;
    } else {
      try {
        await importOldRecords();
        return true;
      } catch (error) {
        reason = error.code;
      }
    }
    if (reason === 'update_required') showUpdateRequired();
    else modal.tell(reason === 'storage_full' ? storageFullNotice : importFirstNotice);
    return false;
  }

  function logOut() {
    storage.logOut();
    clearScreen();
    return refresh();
  }

  // 타이머 전체나 계정을 바꾸는 요청. 앞의 저장이 끝난 뒤에 보내고, 끝날 때까지 다른 저장을 막는다.
  async function saveAlone(send) {
    const server = api.current();
    state.mode = 'loading';
    state.accountBusy = true;
    draw();
    try {
      await queue.waitUntilEmpty();
      await queue.add('account', () => send(server));
    } finally {
      state.accountBusy = false;
    }
  }

  // ── 기록 합치기 (5.3) ──

  // 로그인할 때 이 브라우저와 계정에 모두 캐릭터가 있었으면 묻는다. 고를 때까지 열 때마다 다시 묻는다.
  // failure: 방금 보낸 것이 실패했으면 그 오류
  async function chooseMerge(failure = null) {
    const guest = storage.readMergeCount();
    if (askingMerge || state.mode !== 'ready' || guest === null) return;
    const sentChoice = storage.readMergeChoice();
    // 고른 답을 보냈지만 처리됐는지 모르는 채로 페이지를 닫았으면, 다시 묻지 않고 같은 답을 보낸다. 두 번 처리해도 결과가 같다.
    if (sentChoice !== null && failure === null) return sendMerge(sentChoice === 'merge');

    const account = state.savedCount;
    const tooMany = failure?.code === 'too_many_characters';
    // 이미 합쳤을 수도 있으면 계정의 캐릭터에 또 더해서 세지 않는다. 정말 넘으면 서버가 거절하면서 알려 준다.
    const counted = sentChoice === null ? countToDelete(account, guest) : 0;

    askingMerge = true;
    const owner = shownOwner;
    const answer = await askMerge(
      { guest, account, toDelete: tooMany ? failure.deleteCount : counted },
      failure && !tooMany ? accountFailedNotice(failure) : null,
    );
    askingMerge = false;
    if (answer === 'later') {
      state.postponedMerge = storage.readMergeCount();
      draw();
      return;
    }
    await sendMerge(answer === 'merge', owner);
  }

  // owner: 고를 때 보여주던 타이머의 주인
  async function sendMerge(merge, owner = shownOwner) {
    let failure = null;
    // 다른 탭에서 먼저 고르거나 로그아웃했으면 보내지 않는다.
    if (storage.readOwner() === owner && storage.readMergeCount() !== null) {
      try {
        storage.saveMergeChoice(merge);
        await saveAlone(async (server) => {
          const content = await server.mergeTimers(merge);
          storage.finishMerge(server.editKey);
          showLoaded(content);
        });
        draw();
        return;
      } catch (error) {
        if (error.code === 'update_required') return showUpdateRequired();
        if (error.code === 'too_many_characters') storage.forgetMergeChoice(); // 합치지 않은 것이 확실하다
        if (!(error instanceof OwnerChanged)) failure = error;
        if (!(error instanceof Rejected || error instanceof Unconfirmed || error instanceof OwnerChanged)) console.error(error);
      }
    }
    await refresh();
    await chooseMerge(failure);
  }

  // 불러온 뒤에 아직 고르지 않은 것이 있으면 묻는다.
  async function refreshAndAsk() {
    await refresh();
    if (state.postponedMerge === null) await chooseMerge();
  }

  // 모든 기기에서 로그아웃하거나 탈퇴한다. 끝나면 이 브라우저도 로그아웃한다.
  // unsureNotice: 처리됐는지 모르는데 로그인이 풀려 있을 때 알릴 말
  async function endAccount(send, unsureNotice) {
    try {
      await saveAlone(send);
    } catch (error) {
      if (error.code === 'update_required') return showUpdateRequired();
      if (!(error instanceof Rejected || error instanceof Unconfirmed || error instanceof OwnerChanged)) console.error(error);
      await refresh();
      if (error instanceof OwnerChanged) return;
      const isUnsure = error instanceof Unconfirmed && state.mode === 'login_expired';
      modal.tell((isUnsure && unsureNotice) || accountFailedNotice(error));
      return;
    }
    await logOut();
  }

  const shareActions = createShareActions({
    state, api, storage, queue, modal, askTimer, openShareModal, draw, refresh, tellOwnerChanged, showUpdateRequired, logIn, copyText, openPage,
  });
  const inquiryActions = createInquiryActions({ api, widget: inquiryWidget, newId, refresh, showUpdateRequired });

  return {
    // 페이지를 열 때. 최신 내용을 기다리는 동안 사본을 보여준다 (T-17).
    // page: 주소가 가리키는 타이머 (page-address.js)
    // loginReturn: 디스코드에서 돌아왔으면 그 내용 (discord-login.js). 아니면 null
    async open(page, loginReturn) {
      state.page = page;
      shownOwner = readWho();
      let failure = null;
      let share = false;
      if (loginReturn) {
        // 로그인하는 사이에 탭으로 돌아와도 따로 불러오지 않고 함께 기다린다.
        loading = finishLogin(loginReturn).finally(() => { loading = null; });
        ({ failure, share } = await loading);
      }
      if (state.mode === 'loading' && isMine()) showOwnCopy();
      draw();
      if (failure === 'update_required') return showUpdateRequired();
      if (failure) logIn({ failure, forShare: share });
      if (state.mode === 'loading') await refresh();
      await chooseMerge();
      if (share && !failure && state.postponedMerge === null) await shareActions.openShare();
    },

    // 탭으로 돌아올 때 (T-8)
    async returnToTab() {
      if (state.mode === 'update_required') return;
      state.messages.clear();
      await refreshAndAsk();
    },

    // 다른 탭이나 창에서 로그인하거나 로그아웃하면 바로 따라간다. 나란히 열어 둔 창은 returnToTab이 불리지 않는다.
    async followOwner() {
      if (readWho() === shownOwner || ['logging_in', 'update_required'].includes(state.mode)) return;
      clearScreen();
      await refreshAndAsk();
    },

    // 서버와 다시 연결됐거나 "다시 시도"를 누를 때 (T-10)
    async reconnect() {
      if (!['offline', 'import_failed', 'storage_full', 'too_many_requests'].includes(state.mode)) return;
      state.mode = 'loading';
      draw();
      await refreshAndAsk();
    },

    // 서버에 없는 타이머의 수정 키를 지우고 빈 타이머를 연다 (T-11).
    async startNewTimer() {
      if (!await modal.ask(startNewQuestion)) return;
      await loading; // 예전 수정 키로 불러오는 중이면 그 답이 새 타이머를 덮지 않게 기다린다
      if (state.mode !== 'no_permission') return;
      // 그 사이에 다른 탭에서 새 타이머를 만들었으면 그 키를 지우지 않고 그 타이머를 연다.
      if (storage.readEditKey() === deniedEditKey) storage.deleteEditKey();
      clearScreen();
      await refresh();
    },

    logIn: () => logIn(),
    logOut,
    ...shareActions,
    ...inquiryActions,

    async openProfile() {
      const questions = {
        log_out_everywhere: [logOutEverywhereQuestion, (server) => server.logOutEverywhere()],
        delete_account: [deleteAccountQuestion, (server) => server.deleteAccount(), deletionUnsureNotice],
      };
      const owner = shownOwner;
      for (;;) {
        const chosen = await askProfile(state.account);
        if (chosen === null) return;
        const [question, send, unsureNotice] = questions[chosen];
        const isSure = await modal.ask(question);
        // 창을 열어 둔 사이에 다른 탭에서 계정을 바꿨으면, 바꾼 계정을 탈퇴시키지 않는다.
        if (isOwnerChanged(owner)) return tellOwnerChanged();
        if (isSure) return endAccount(send, unsureNotice); // 취소하면 프로필로 돌아간다 (U-10)
      }
    },

    merge: () => sendMerge(true),
    chooseMerge: () => chooseMerge(),

    // tab: 'boss' 또는 'todo' (docs/할-일 D-1)
    selectTab(tab) {
      state.tab = tab;
      draw();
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
      const owner = shownOwner;
      const nickname = await modal.askNickname(newCharacterQuestion, unusedNickname(state.characters), isRightNickname);
      if (nickname === null || !isStillEditable(owner)) return;

      const first = state.selected.unsaved ? state.selected : null;
      state.adding = true;
      usedSelected = false;
      draw();
      const createRequestId = newId();
      await save(createRequestId, target.newCharacter(nickname), async (server) => {
        // 보이던 첫 캐릭터를 먼저 만든다. 그러지 않으면 캐릭터를 추가했는데 하나가 사라진다.
        const { server: ready } = first ? await createCharacter(server, first.nickname) : { server };
        await createCharacter(ready, nickname, createRequestId);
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
      const { id, nickname: before, unsaved } = useSelected();
      const nickname = askNickname(before)?.trim();
      if (!nickname || nickname === before) return;
      if (!isRightNickname(nickname)) return modal.tell({ kind: 'wrong_nickname', ...wrongInput.nickname });

      await saveEarly({ id, nickname }, target.nickname(before, nickname), async (server) => {
        if (unsaved) return createCharacter(server, nickname);
        const saved = await server.renameCharacter(id, nickname);
        state.confirmNickname(id, saved.nickname);
      });
    },

    async deleteCharacter() {
      if (state.mode !== 'ready' || !state.selected) return;
      const owner = shownOwner;
      const character = useSelected();
      if (!await modal.ask(deleteQuestion(character)) || !isStillEditable(owner)) return;

      await saveEarly({ id: character.id, deleted: true }, target.deletion(character), async (server) => {
        await server.deleteCharacter(character.id);
        state.confirmDelete(character.id);
      });
    },

    // 시각을 보내지 않으면 서버 시각으로 저장한다 (T-7). entryNo: 몇 번째 입장 기록인지 (B-3)
    recordNow: (boss, entryNo = 1) => recordBoss(useSelected(), boss, entryNo),

    // 입장마다 따로 도는 보스는 몇 번째 입장 기록에 넣을지도 고른다 (B-4).
    async recordAt(boss) {
      const owner = shownOwner;
      const character = useSelected();
      const times = entryTimesOf(character, boss);
      const entries = entrySlotsOf(boss) > 1 ? times.map((_, i) => entryChoice(i + 1)) : [];
      const answer = await modal.askTime(timeQuestion(boss), now(), { entries, entryNo: entryToFill(times, boss.cooldownMinutes, now()) });
      if (answer === null || !isStillEditable(owner)) return;
      // 창을 열어 둔 사이에 다른 탭이나 기기에서 캐릭터를 만들었으면, '닉네임' 캐릭터를 또 만들지 않는다.
      if (character.unsaved && !state.selected.unsaved) return modal.tell(firstMadeNotice);
      const wrong = findWrongTime(answer.time, boss.cooldownMinutes, now());
      if (wrong) return modal.tell({ kind: `wrong_time_${wrong}`, ...wrongInput[wrong] });
      return recordBoss(character, boss, answer.entryNo, answer.time);
    },

    // 가림 설정 모드를 켜고 끈다 (docs/보스-카드-가리기 H-2). 공유받은 타이머에서는 켜지 않는다 (H-11).
    // 수정할 수 없는 동안에는 켜지 않는다. 켜 두면 다시 연결된 뒤에 갑자기 기록 버튼이 듣지 않는다.
    toggleHiding() {
      if (!isMine() || (!state.hiding && state.mode !== 'ready')) return;
      state.hiding = !state.hiding;
      state.justHidden = null;
      draw();
    },

    // 가림 설정 모드에서 카드를 누르면 가리거나 다시 보이게 한다 (H-3).
    toggleHidden(kind, part) {
      if (!state.hiding) return;
      return saveHidden(kind, part, hiddenPartsOf(state.selected, kind, [part]).length === 0);
    },
    // 카드의 가리기 버튼 (H-19), 가린 항목 목록의 "다시 보이기" (H-4), 방금 가린 것 되돌리기 (H-20)
    hide: (kind, part) => saveHidden(kind, part, true),
    showAgain: (kind, part) => saveHidden(kind, part, false),
    undoHidden() {
      const { justHidden } = state;
      if (justHidden && justHidden.characterId === state.selected?.id) return saveHidden(justHidden.kind, justHidden.part, false);
    },
    // 알림을 보여줄 시간이 지났다. 그 사이에 다른 것을 가렸으면 그 알림은 그대로 둔다.
    forgetHidden(justHidden) {
      if (state.justHidden !== justHidden) return;
      state.justHidden = null;
      draw();
    },

    // ── 기간제 아이템 (docs/기간제-아이템) ──

    // 기간 버튼 하나로 지금 시각에 쓴 것으로 기록한다 (I-2).
    useItemNow: (item, slotNo, option) => useItem(useSelected(), item, slotNo, option),

    // 무엇을 썼는지와 시각을 고른다 (I-4).
    async useItemAt(item, slotNo) {
      const owner = shownOwner;
      const character = useSelected();
      const { option } = itemSlotOf(character, item, slotNo);
      const chosen = option ? item.options.indexOf(option) + 1 : 1;
      const answer = await modal.askTime(itemTimeQuestion(slotLabelOf(item, slotNo)), now(), { entries: item.options.map(({ name }) => name), entryNo: chosen });
      if (answer === null || !isStillEditable(owner)) return;
      if (character.unsaved && !state.selected.unsaved) return modal.tell(firstMadeNotice);
      const picked = item.options[answer.entryNo - 1];
      const wrong = findWrongTime(answer.time, picked.durationMinutes, now());
      const reason = wrong === 'future' ? 'future' : 'expired';
      if (wrong) return modal.tell({ kind: `wrong_time_${reason}`, ...wrongInput[reason] });
      return useItem(character, item, slotNo, picked, answer.time);
    },

    // 기록만 지우고 이름은 남긴다 (I-4, I-10).
    resetItem(item, slotNo) {
      const character = useSelected();
      return saveOnSlot(character, item, slotNo, target.itemUse(character, slotLabelOf(item, slotNo), null), async (server, id) => {
        await server.resetItem(id, item.id, slotNo);
        state.confirmItemSlot(id, item.id, slotNo, { optionId: null, usedAt: null });
      });
    },

    // 펫 이름 (I-9, I-10). 비우면 이름을 지우고 자리 번호로 보인다.
    async renameItemSlot(item, slotNo) {
      if (state.mode !== 'ready' || !state.selected) return;
      const character = useSelected();
      const label = slotLabelOf(item, slotNo);
      const before = itemSlotOf(character, item, slotNo).name ?? '';
      const answer = askItemName(label, before);
      if (answer === null || answer === undefined) return;
      const name = answer.trim();
      if (name === before) return;
      if (countLetters(name) > MAX_NICKNAME_LENGTH) return modal.tell({ kind: 'wrong_name', ...wrongInput.name });
      return saveOnSlot(character, item, slotNo, target.itemName(character, label), async (server, id) => {
        const saved = await server.nameItemSlot(id, item.id, slotNo, name);
        state.confirmItemSlot(id, item.id, slotNo, { name: saved.name });
      });
    },

    // entryNo가 null이면 그 보스의 입장 기록을 모두 지운다 (B-3, B-4).
    resetRecord(boss, entryNo = null) {
      const character = useSelected();
      return saveOnCard(character, boss, entryNo, target.record(character, boss, entryNo), async (server) => {
        await server.resetRecord(character.id, boss.id, entryNo);
        state.confirmRecord(character.id, boss.id, entryNo, null);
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

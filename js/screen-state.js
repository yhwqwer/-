// 지금 화면에 보여줄 내용. 두 가지를 더해서 만든다.
//   saved  서버가 확인해 준 내용. 브라우저에도 사본으로 남긴다.
//   early  서버가 확인하기 전에 먼저 보여주는 변경 (3.3). 저장에 실패하면 빼기만 하면 원래대로 돌아간다.

import { FIRST_NICKNAME, usableEvents, usableItems } from './timer-rules.js';

// 저장된 캐릭터가 하나도 없을 때 보여주는 캐릭터 (T-18). 이 캐릭터로 무엇을 하면 그때 서버에 만들고, 그 전에는 사본에도 남기지 않는다.
const FIRST_CHARACTER = { id: 'first', nickname: FIRST_NICKNAME, records: {}, extraRecords: {}, hiddenBosses: [], itemSlots: {}, hiddenItems: [], unsaved: true };

const EMPTY = { loadedAt: null, account: null, bosses: [], items: [], characters: [], events: null, todos: null }; // 공유받은 타이머면 name도 있다. events와 todos는 known-todos.js

export function createScreenState() {
  let saved = EMPTY;
  const early = new Set(); // { id, nickname } 또는 { id, deleted: true }
  let selected = { id: null, index: 0 }; // 보여줄 내용이 없으면 id가 null이다

  function characters() {
    const deleted = new Set([...early].filter((change) => change.deleted).map(({ id }) => id));
    const left = saved.characters.filter(({ id }) => !deleted.has(id));
    const shown = left.length === 0 && state.hasContent && state.page.kind === 'mine' ? [FIRST_CHARACTER] : left;
    const nicknames = new Map([...early].filter((change) => !change.deleted).map(({ id, nickname }) => [id, nickname]));
    return shown.map((character) => ({
      ...character,
      nickname: nicknames.get(character.id) ?? character.nickname,
      hiddenEvents: saved.todos?.byCharacter[character.id]?.hiddenEvents ?? [],
    }));
  }

  // 내용이 바뀔 때마다 부른다. 선택한 캐릭터가 사라졌으면 그 자리의 캐릭터를 선택한다.
  function keepSelection() {
    const shown = characters();
    const found = shown.findIndex(({ id }) => id === selected.id);
    const index = found === -1 ? Math.max(0, Math.min(selected.index, shown.length - 1)) : found;
    selected = { id: shown[index]?.id ?? null, index };
  }

  const changeCharacter = (id, change) => state.load({
    ...saved,
    characters: saved.characters.map((character) => (character.id === id ? change(character) : character)),
  });

  const state = {
    page: { kind: 'mine' }, // 지금 주소가 가리키는 타이머 (page-address.js)
    // loading: 최신 내용을 기다리는 중   ready: 수정할 수 있음
    // logging_in: 로그인하는 중   view_only: 공유받은 타이머를 보는 중
    // not_shared: 공유받은 타이머를 볼 권한이 없음   invite_invalid: 쓸 수 없는 초대 링크
    // 나머지는 수정할 수 없는 이유다. offline: 서버 장애   no_permission: 권한 없음   login_expired: 로그인이 풀림   import_failed: 기존 기록을 옮기지 못함   storage_full: 브라우저의 저장 공간이 부족함   storage_blocked: 브라우저가 저장을 막음   too_many_requests: 너무 많이 요청함   update_required: 새로고침 필요
    mode: 'loading',
    tab: 'boss', // 보고 있는 탭. 'boss'(보스 타이머) 또는 'todo'(할 일). 저장하지 않는다 (docs/할-일 D-1).
    adding: false, // 캐릭터를 추가하고 서버의 확인을 기다리는 중
    saving: new Map(), // 저장을 기다리는 보스 카드 (cardId) → 저장하는 입장 번호. 모두 초기화면 null. 아이템 칸의 자리(itemSlotId)도 있다
    messages: new Map(), // 보스 카드(cardId)나 아이템 칸의 자리(itemSlotId)에 보여줄 안내
    loggedIn: false,
    hasSharedTimers: false, // 공유받은 타이머가 있을 수 있는지
    waitingFor: null, // 'share'(공유 모달)나 'list'(타이머 목록)를 열려고 서버의 답을 기다리는 중
    accountBusy: false, // 로그인하러 가거나, 기록을 합치거나, 탈퇴하는 중. 로그인 버튼과 계정 메뉴를 누를 수 없다.
    hasGuestTimer: false, // 로그인하면서 옮길 타이머가 있는지
    postponedMerge: null, // 합치기를 미뤄 두고 캐릭터를 지우는 중이면 이 브라우저의 캐릭터 수 (5.3)
    justHidden: null, // 방금 가려서 되돌리기를 보여줄 것 { kind, part, characterId } (docs/보스-카드-가리기 H-20)
    hiding: false, // 가림 설정 모드를 켰는지. 저장하지 않고 이 탭에서만 켠다 (docs/보스-카드-가리기 H-2).

    get hasContent() { return saved.loadedAt !== null; },
    get loadedAt() { return saved.loadedAt; },
    get account() { return saved.account ?? null; }, // 디스코드 이름과 사진
    get sharedName() { return saved.name ?? null; }, // 공유받은 타이머의 이름
    get bosses() { return state.selected ? saved.bosses : []; },
    // 기간제 아이템 칸 (docs/기간제-아이템). 예전에 적은 사본에는 없다.
    get items() { return state.selected ? usableItems(saved.items) : []; },
    // 이벤트 (docs/할-일). 기한이 지난 것도 있다.
    get events() { return state.selected ? usableEvents(saved.events?.list) : []; },
    get hasEventList() { return Boolean(saved.events); }, // 서버에서 이벤트 목록을 받은 적이 있는지
    // 할 일 탭을 보여주는지. 공유받은 타이머에는 없다 (D-25).
    get showsTodo() { return state.tab === 'todo' && state.page.kind === 'mine' && state.selected !== null; },
    // 저장된 캐릭터가 없으면 아직 저장하지 않은 첫 캐릭터(unsaved) 하나다.
    get characters() { return characters(); },
    get savedCount() { return characters().filter(({ unsaved }) => !unsaved).length; },
    // 첫 캐릭터를 저장하는 중인지. 공유할 때도 서버가 만든다 (S-1). 끝날 때까지 다른 저장을 막는다. 함께 보내면 캐릭터가 두 개 생긴다.
    get savingFirst() { return state.savedCount === 0 && (state.adding || state.saving.size > 0 || early.size > 0 || state.waitingFor === 'share'); },
    // 선택한 캐릭터. 보여줄 내용이 없으면 null
    get selected() {
      const character = characters()[selected.index];
      return character ? { ...character, number: selected.index + 1 } : null;
    },
    get copy() { return saved; },

    // 서버나 사본에서 불러온 내용으로 바꾼다.
    load(content) {
      saved = content;
      keepSelection();
    },
    clear: () => state.load(EMPTY),

    select(id) {
      selected.id = id;
      keepSelection();
    },

    showEarly(change) {
      early.add(change);
      keepSelection();
    },
    removeEarly(change) {
      early.delete(change);
      keepSelection();
    },

    // ── 서버가 저장을 확인해 준 뒤에 부른다. 저장한 항목만 바꾼다 (T-14). ──

    confirmNewCharacter: (character) => state.load({ ...saved, characters: [...saved.characters, { ...character, records: {}, extraRecords: {}, hiddenBosses: [], itemSlots: {}, hiddenItems: [] }] }),
    confirmNickname: (id, nickname) => changeCharacter(id, (character) => ({ ...character, nickname })),
    confirmDelete: (id) => state.load({ ...saved, characters: saved.characters.filter((character) => character.id !== id) }),
    confirmHidden: (id, bossId, hidden) => changeCharacter(id, (character) => {
      const others = hiddenBossesOf(character).filter((hiddenId) => hiddenId !== bossId);
      return { ...character, hiddenBosses: hidden ? [...others, bossId] : others };
    }),
    confirmHiddenItem: (id, itemId, hidden) => changeCharacter(id, (character) => {
      const others = hiddenItemsOf(character).filter((hiddenId) => hiddenId !== itemId);
      return { ...character, hiddenItems: hidden ? [...others, itemId] : others };
    }),
    // 변경 번호를 비운다. 내용이 그 번호의 내용과 달라졌으므로, 다음에 불러올 때 모두 받는다.
    confirmHiddenEvent(id, eventId, hidden) {
      const { byCharacter = {} } = saved.todos ?? {};
      const others = (byCharacter[id]?.hiddenEvents ?? []).filter((hiddenId) => hiddenId !== eventId);
      const todo = { ...byCharacter[id], hiddenEvents: hidden ? [...others, eventId] : others };
      state.load({ ...saved, todos: { revision: null, byCharacter: { ...byCharacter, [id]: todo } } });
    },
    // clearedAt이 null이면 기록을 지운다. entryNo가 null이면 그 보스의 입장 기록을 모두 지운다.
    // 첫 번째 입장 기록은 records에, 두 번째부터는 extraRecords에 둔다. 서버가 주는 모양과 같다.
    confirmRecord: (id, bossId, entryNo, clearedAt) => changeCharacter(id, (character) => {
      const { [bossId]: first, ...records } = character.records;
      const { [bossId]: extra = {}, ...extraRecords } = character.extraRecords ?? {};
      const entries = entryNo === null ? {} : { 1: first, ...extra }; // 입장 번호 → 시각
      if (entryNo !== null) entries[entryNo] = clearedAt ?? undefined;
      const { 1: newFirst, ...rest } = entries;
      const newExtra = Object.fromEntries(Object.entries(rest).filter(([, time]) => time !== undefined));
      return {
        ...character,
        records: newFirst === undefined ? records : { ...records, [bossId]: newFirst },
        extraRecords: Object.keys(newExtra).length === 0 ? extraRecords : { ...extraRecords, [bossId]: newExtra },
      };
    }),
    // 아이템 칸 자리의 바뀐 값만 바꾼다. change: { optionId, usedAt } 또는 { name }. 기록도 이름도 없으면 자리를 뺀다. 서버가 주는 모양과 같다.
    confirmItemSlot: (id, itemId, slotNo, change) => changeCharacter(id, (character) => {
      const { [itemId]: slots = {}, ...itemSlots } = character.itemSlots ?? {};
      const { [slotNo]: slot = { name: null, optionId: null, usedAt: null }, ...others } = slots;
      const next = { ...slot, ...change };
      const kept = next.name === null && next.usedAt === null ? others : { ...others, [slotNo]: next };
      return { ...character, itemSlots: Object.keys(kept).length === 0 ? itemSlots : { ...itemSlots, [itemId]: kept } };
    }),
  };

  return state;
}

export const cardId = (characterId, bossId) => `${characterId}/${bossId}`;
export const itemSlotId = (characterId, itemId, slotNo) => `${characterId}/item/${itemId}/${slotNo}`;
// 아이템 칸 전체. 가리기를 저장할 때 쓴다.
export const itemCardId = (characterId, itemId) => `${characterId}/item/${itemId}`;
export const eventCardId = (characterId, eventId) => `${characterId}/event/${eventId}`;

// 캐릭터가 가린 보스의 id. 예전 사본이나 서버가 주지 않았으면 가린 보스가 없다.
// 보스 목록에 없는 id도 그대로 둔다. 그 보스가 다시 들어오면 가린 그대로다 (H-14).
export const hiddenBossesOf = (character) => (Array.isArray(character?.hiddenBosses) ? character.hiddenBosses : []);
// 캐릭터가 가린 아이템 칸의 id. 가린 보스와 같다 (docs/기간제-아이템 I-15).
export const hiddenItemsOf = (character) => (Array.isArray(character?.hiddenItems) ? character.hiddenItems : []);
// 캐릭터가 가린 이벤트의 id (docs/할-일 D-8)
export const hiddenEventsOf = (character) => (Array.isArray(character?.hiddenEvents) ? character.hiddenEvents : []);

// 가릴 수 있는 것의 종류. boss(보스), item(아이템 칸), event(이벤트)
const HIDDEN_KINDS = {
  boss: { idOf: cardId, hiddenOf: hiddenBossesOf },
  item: { idOf: itemCardId, hiddenOf: hiddenItemsOf },
  event: { idOf: eventCardId, hiddenOf: hiddenEventsOf },
};
// 가리기를 저장할 때 쓰는 카드의 id
export const partCardId = (characterId, kind, partId) => HIDDEN_KINDS[kind].idOf(characterId, partId);
// parts 중에 캐릭터가 가린 것
export const hiddenPartsOf = (character, kind, parts) => parts.filter(({ id }) => HIDDEN_KINDS[kind].hiddenOf(character).includes(id));

// 수정하는 버튼을 보여주는지. 최신 내용을 기다리는 동안에는 보이지만 누를 수 없다.
export const canEdit = ({ page, mode }) => page.kind === 'mine' && (mode === 'ready' || mode === 'loading');
// 화면을 가림 설정 모드로 보여주는지. 수정할 수 있는 내 타이머에서만 그렇다.
export const showsHiding = ({ hiding, page, mode }) => hiding && canEdit({ page, mode });

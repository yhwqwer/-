// 지금 화면에 보여줄 내용. 두 가지를 더해서 만든다.
//   saved  서버가 확인해 준 내용. 브라우저에도 사본으로 남긴다.
//   early  서버가 확인하기 전에 먼저 보여주는 변경 (3.3). 저장에 실패하면 빼기만 하면 원래대로 돌아간다.

const EMPTY = { loadedAt: null, account: null, bosses: [], characters: [] };

export function createScreenState() {
  let saved = EMPTY;
  const early = new Set(); // { id, nickname } 또는 { id, deleted: true }
  let selected = { id: null, index: 0 }; // 캐릭터가 없으면 id가 null이다

  function characters() {
    const shown = new Map(saved.characters.map((character) => [character.id, { ...character }]));
    for (const { id, nickname, deleted } of early) {
      if (deleted) shown.delete(id);
      else if (shown.has(id)) shown.get(id).nickname = nickname;
    }
    return [...shown.values()];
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
    // loading: 최신 내용을 기다리는 중   ready: 수정할 수 있음
    // logging_in: 로그인하는 중
    // 나머지는 수정할 수 없는 이유다. offline: 서버 장애   no_permission: 권한 없음   login_expired: 로그인이 풀림   import_failed: 기존 기록을 옮기지 못함   update_required: 새로고침 필요
    mode: 'loading',
    adding: false, // 캐릭터를 추가하고 서버의 확인을 기다리는 중
    saving: new Set(), // 저장을 기다리는 보스 카드 (cardId)
    messages: new Map(), // 보스 카드(cardId)에 보여줄 안내
    loggedIn: false,
    accountBusy: false, // 로그인하러 가거나, 기록을 합치거나, 탈퇴하는 중. 로그인 버튼과 계정 메뉴를 누를 수 없다.
    hasGuestTimer: false, // 로그인하면서 옮길 타이머가 있는지
    postponedMerge: null, // 합치기를 미뤄 두고 캐릭터를 지우는 중이면 이 브라우저의 캐릭터 수 (5.3)

    get hasContent() { return saved.loadedAt !== null; },
    get loadedAt() { return saved.loadedAt; },
    get account() { return saved.account ?? null; }, // 디스코드 이름과 사진
    get bosses() { return saved.bosses; },
    get characters() { return characters(); },
    // 선택한 캐릭터. 캐릭터가 없으면 null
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

    confirmNewCharacter: (character) => state.load({ ...saved, characters: [...saved.characters, { ...character, records: {} }] }),
    confirmNickname: (id, nickname) => changeCharacter(id, (character) => ({ ...character, nickname })),
    confirmDelete: (id) => state.load({ ...saved, characters: saved.characters.filter((character) => character.id !== id) }),
    // clearedAt이 null이면 기록을 지운다.
    confirmRecord: (id, bossId, clearedAt) => changeCharacter(id, (character) => {
      const { [bossId]: _, ...others } = character.records;
      return { ...character, records: clearedAt === null ? others : { ...others, [bossId]: clearedAt } };
    }),
  };

  return state;
}

export const cardId = (characterId, bossId) => `${characterId}/${bossId}`;

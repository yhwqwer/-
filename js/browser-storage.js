// 브라우저(localStorage)에 저장한 값을 읽고 쓴다.

import { cleanTodos } from './known-todos.js';

const EDIT_KEY = 'bossTimer.editKey'; // 이 타이머를 수정할 수 있는 키. 화면, 주소, 로그에 드러내지 않는다.
const GUEST_KEY = 'bossTimer.guestKey'; // 로그인하지 않고 공유받은 타이머를 볼 때 쓰는 읽기 키. 초대 링크로 들어간 적이 있을 때만 있다.
const LOGIN = 'bossTimer.login'; // { id, token }. id는 로그인할 때마다 새로 만들고, 토큰을 새로 받아도 그대로다.
const LOGIN_STATE = 'bossTimer.loginState'; // 디스코드로 보내면서 만든 무작위 값
const LOGIN_RETURN = 'bossTimer.loginReturn'; // 로그인한 뒤 돌아갈 곳. { page, share }
const MERGE_COUNT = 'bossTimer.mergeCount'; // 로그인했지만 아직 합칠지 고르지 않은 이 브라우저의 캐릭터 수 (5.3)
const MERGE_CHOICE = 'bossTimer.mergeChoice'; // 골라서 서버에 보냈지만 처리됐는지 확인하지 못한 답. 'merge' 또는 'drop'
const COPY = 'bossTimer.copy'; // 서버가 마지막으로 확인해 준 내용
const SHARED_COPY = 'bossTimer.shared.'; // 공유받은 타이머마다 하나. 뒤에 타이머 주소를 붙인다.
const INDEXED_DB_ERROR = 'bossTimer.indexedDbError'; // IndexedDB를 쓰지 못한 브라우저의 오류 이름. 있으면 요청 ID를 아래에 적는다.
const REQUEST_ID = 'bossTimer.requestId.'; // 뒤에 request-ids.js의 이름을 붙인다.

// 서버를 쓰기 전의 기록. 키 이름과 형식을 바꾸면 기존 유저의 기록을 옮기지 못한다. 옮긴 뒤에도 지우지 않는다.
const OLD_CHARACTER_COUNT = 18;
const oldNicknameKey = (number) => `nick_char${number}`;
const oldRecordPrefix = (number) => `boss_char${number}_`;
const IMPORTED = 'bossTimer.imported';

// 브라우저의 저장 공간이 부족해서 값을 적지 못했다.
export class StorageFull extends Error {
  code = 'storage_full';
}

// 유저가 쿠키와 사이트 데이터를 차단했으면 null을 준다. 읽기만 해도 오류를 내는 브라우저가 있다.
export function findStorage(window) {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createBrowserStorage(storage, newId) {
  function write(key, value) {
    try {
      storage.setItem(key, value);
    } catch (cause) {
      throw new StorageFull('브라우저에 저장하지 못함', { cause });
    }
  }

  function readJson(key) {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
  }

  function readContent(key) {
    const copy = readJson(key);
    return Array.isArray(copy?.bosses) && Array.isArray(copy.characters) ? copy : null;
  }
  function saveContent(key, copy) {
    try {
      write(key, JSON.stringify(copy));
    } catch (error) {
      console.error(error); // 저장 공간이 부족해도 서버에는 저장됐으므로 계속 쓸 수 있게 한다.
    }
  }
  // 내 타이머와 공유받은 타이머의 사본을 모두 지운다.
  function deleteCopies() {
    for (const key of Object.keys(storage)) if (key === COPY || key.startsWith(SHARED_COPY)) storage.removeItem(key);
  }

  function readOldRecords(number) {
    const prefix = oldRecordPrefix(number);
    const records = {};
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(prefix)) continue;
      const clearedAt = readJson(key)?.clearTime;
      if (Number.isSafeInteger(clearedAt) && clearedAt > 0) records[key.slice(prefix.length)] = clearedAt;
    }
    return records;
  }

  function readLogin() {
    const login = readJson(LOGIN);
    return login?.id && login.token ? login : null;
  }

  // 계정으로 옮겼으면 브라우저에 예전 타이머를 남기지 않는다 (U-2).
  // editKey: 서버에 보낸 수정 키. 기다리는 사이에 다른 탭에서 타이머를 만들었으면 그 키는 남긴다. 지우면 그 기록을 잃는다.
  function forgetGuestTimer(editKey) {
    if (storage.getItem(EDIT_KEY) === editKey) storage.removeItem(EDIT_KEY);
    for (const key of [MERGE_COUNT, MERGE_CHOICE]) storage.removeItem(key);
  }

  return {
    // 지금 어느 타이머를 쓰는지 구분하는 값. 로그인, 로그아웃, 새로 시작하기를 하면 바뀐다. 없으면 null
    readOwner: () => readLogin()?.id ?? storage.getItem(EDIT_KEY),

    // 공유받은 타이머를 누구로서 보는지 구분하는 값. 로그인하지 않았고 초대 링크로 들어온 적도 없으면 null
    readViewer: () => readLogin()?.id ?? storage.getItem(GUEST_KEY),
    readGuestKey: () => storage.getItem(GUEST_KEY),
    saveGuestKey: (guestKey) => write(GUEST_KEY, guestKey),

    readLogin,
    // guestCount: 합칠지 물어야 하면 이 브라우저의 캐릭터 수, 아니면 null
    // editKey, guestKey: 로그인하면서 보낸 수정 키와 읽기 키. 읽기 권한은 언제나 계정으로 옮겨진다 (U-4).
    saveLogin(token, guestCount, { editKey, guestKey }) {
      storage.removeItem(COPY); // 저장 공간을 비운다. 곧 계정의 사본을 저장한다.
      storage.removeItem(MERGE_CHOICE);
      if (guestCount !== null) write(MERGE_COUNT, String(guestCount));
      write(LOGIN, JSON.stringify({ id: newId(), token }));
      if (guestCount === null) forgetGuestTimer(editKey);
      if (storage.getItem(GUEST_KEY) === guestKey) storage.removeItem(GUEST_KEY);
    },
    // 기다리는 사이에 로그아웃했거나 다시 로그인했으면 저장하지 않는다.
    renewToken(id, token) {
      if (readLogin()?.id !== id) return;
      try {
        write(LOGIN, JSON.stringify({ id, token }));
      } catch (error) {
        console.error(error); // 예전 토큰도 아직 쓸 수 있다.
      }
    },
    // 아직 합칠지 고르지 않았으면 이 브라우저의 수정 키를 남긴다. 지우면 그 기록을 잃는다.
    logOut() {
      for (const key of [LOGIN, MERGE_COUNT, MERGE_CHOICE]) storage.removeItem(key);
      deleteCopies();
    },

    // returnTo: { page: 돌아갈 주소 (page-address.js의 pagePath), share: 공유 모달을 열지 }
    saveLoginState(state, returnTo) {
      write(LOGIN_RETURN, JSON.stringify(returnTo));
      write(LOGIN_STATE, state);
    },
    // 이 브라우저가 마지막으로 시작한 로그인이면 돌아갈 곳을 주고 지운다. 아니면 다른 탭에서 시작한 로그인일 수 있어 남기고 null을 준다.
    finishLoginState(state) {
      if (state === null || storage.getItem(LOGIN_STATE) !== state) return null;
      const returnTo = readJson(LOGIN_RETURN) ?? { page: '', share: false };
      for (const key of [LOGIN_STATE, LOGIN_RETURN]) storage.removeItem(key);
      return returnTo;
    },

    // 물을 것이 없으면 null
    readMergeCount() {
      const count = storage.getItem(MERGE_COUNT);
      return count === null || !readLogin() ? null : Number(count);
    },
    finishMerge: forgetGuestTimer,
    // 보내기 전에 적어 둔다. 답을 받지 못하고 페이지를 닫으면, 이미 합친 캐릭터를 다시 세어 잘못 안내할 수 있다.
    saveMergeChoice: (merge) => write(MERGE_CHOICE, merge ? 'merge' : 'drop'),
    readMergeChoice: () => storage.getItem(MERGE_CHOICE),
    forgetMergeChoice: () => storage.removeItem(MERGE_CHOICE),

    readEditKey: () => storage.getItem(EDIT_KEY),
    saveEditKey: (editKey) => write(EDIT_KEY, editKey),
    deleteEditKey: () => storage.removeItem(EDIT_KEY),

    readCopy() {
      const copy = readContent(COPY);
      return copy && cleanTodos(copy);
    },
    saveCopy: (copy) => saveContent(COPY, copy),
    deleteCopy: () => storage.removeItem(COPY),
    readSharedCopy: (address) => readContent(SHARED_COPY + address),
    saveSharedCopy: (address, copy) => saveContent(SHARED_COPY + address, copy),
    deleteSharedCopy: (address) => storage.removeItem(SHARED_COPY + address),
    deleteCopies,

    // 서버로 옮길 기존 캐릭터. 이미 옮겼거나 닉네임과 기록이 모두 없으면 빈 배열이다 (G-11).
    readOldCharacters() {
      if (storage.getItem(IMPORTED)) return [];
      return Array.from({ length: OLD_CHARACTER_COUNT }, (_, i) => i + 1)
        .map((number) => ({ number, nickname: storage.getItem(oldNicknameKey(number))?.trim() ?? '', records: readOldRecords(number) }))
        .filter(({ nickname, records }) => nickname !== '' || Object.keys(records).length > 0);
    },
    finishImport: () => write(IMPORTED, '1'),

    // request-ids.js가 쓴다. IndexedDB를 쓸 수 있으면 null
    readIndexedDbError: () => storage.getItem(INDEXED_DB_ERROR),
    saveIndexedDbError: (name) => write(INDEXED_DB_ERROR, name),
    readRequestId: (name) => storage.getItem(REQUEST_ID + name),
    saveRequestId: (name, id) => write(REQUEST_ID + name, id),
  };
}

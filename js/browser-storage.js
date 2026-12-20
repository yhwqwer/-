// 브라우저(localStorage)에 저장한 값을 읽고 쓴다.

const EDIT_KEY = 'bossTimer.editKey'; // 이 타이머를 수정할 수 있는 키. 화면, 주소, 로그에 드러내지 않는다.
const NEW_TIMER_ID = 'bossTimer.newTimerId'; // 만들기를 요청했지만 아직 수정 키를 받지 못한 타이머
const COPY = 'bossTimer.copy'; // 서버가 마지막으로 확인해 준 내용

// 서버를 쓰기 전의 기록. 키 이름과 형식을 바꾸면 기존 유저의 기록을 옮기지 못한다. 옮긴 뒤에도 지우지 않는다.
const OLD_CHARACTER_COUNT = 18;
const oldNicknameKey = (number) => `nick_char${number}`;
const oldRecordPrefix = (number) => `boss_char${number}_`;
const IMPORT_IDS = 'bossTimer.importIds'; // 옮길 캐릭터마다 만든 요청 ID. { "1": UUID }
const IMPORTED = 'bossTimer.imported';

export function createBrowserStorage(storage, newId) {
  function readJson(key) {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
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

  return {
    readEditKey: () => storage.getItem(EDIT_KEY),
    saveEditKey(editKey) {
      storage.setItem(EDIT_KEY, editKey);
      storage.removeItem(NEW_TIMER_ID);
    },
    deleteEditKey: () => storage.removeItem(EDIT_KEY),

    // 보내기 전에 적어 두고 타이머가 만들어질 때까지 같은 값을 쓴다. 새로 만들면 타이머가 두 개 생긴다 (3.2).
    readNewTimerId() {
      if (!storage.getItem(NEW_TIMER_ID)) storage.setItem(NEW_TIMER_ID, newId());
      return storage.getItem(NEW_TIMER_ID);
    },

    readCopy() {
      const copy = readJson(COPY);
      return Array.isArray(copy?.bosses) && Array.isArray(copy.characters) ? copy : null;
    },
    saveCopy(copy) {
      try {
        storage.setItem(COPY, JSON.stringify(copy));
      } catch (error) {
        console.error(error); // 저장 공간이 부족해도 서버에는 저장됐으므로 계속 쓸 수 있게 한다.
      }
    },
    deleteCopy: () => storage.removeItem(COPY),

    // 서버로 옮길 기존 캐릭터. 이미 옮겼거나 닉네임과 기록이 모두 없으면 빈 배열이다 (G-11).
    readOldCharacters() {
      if (storage.getItem(IMPORTED)) return [];
      return Array.from({ length: OLD_CHARACTER_COUNT }, (_, i) => i + 1)
        .map((number) => ({ number, nickname: storage.getItem(oldNicknameKey(number))?.trim() ?? '', records: readOldRecords(number) }))
        .filter(({ nickname, records }) => nickname !== '' || Object.keys(records).length > 0);
    },
    // 캐릭터마다 요청 ID를 만들어 적어 두고, 다 옮길 때까지 같은 값을 쓴다 (3.2).
    readImportIds(numbers) {
      const ids = readJson(IMPORT_IDS) ?? {};
      for (const number of numbers) ids[number] ??= newId();
      storage.setItem(IMPORT_IDS, JSON.stringify(ids));
      return ids;
    },
    finishImport() {
      storage.setItem(IMPORTED, '1');
      storage.removeItem(IMPORT_IDS);
    },
  };
}

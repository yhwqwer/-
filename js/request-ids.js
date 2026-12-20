// 여러 탭이 함께 보낼 수 있는 요청의 ID를 브라우저에 적어 두고, 모든 탭에 같은 값을 준다 (3.2).
// localStorage는 다른 탭이 적은 값이 늦게 보일 수 있어서 탭마다 다른 ID를 만들 수 있다. IndexedDB는 쓰는 작업을 하나씩 처리하므로 그럴 수 없다.
// 만든 ID는 지우지 않는다. 지우면 아직 모르는 탭이 새 ID를 만든다.
//
// IndexedDB가 오류를 내는 브라우저에서는 localStorage로 대신한다. 한 번 대신하면 계속 localStorage를 쓴다. 오가면 ID가 달라진다.
// 이때는 늦게 보이는 문제가 남는다. 드문 브라우저에서 드물게 생기는 일이라 받아들이기로 정했다 (10장).

import { StorageFull } from './browser-storage.js';

const IDS = 'requestIds';
const TIMER = 'timer';
const GUEST = 'guest';

// openDatabase: indexedDB.open
// lock: 다른 탭이 끝나기를 기다렸다가 함수를 실행한다 (navigator.locks)
export function createRequestIds({ openDatabase, storage, lock, newId }) {
  // 이름마다 적어 둔 ID를 준다. 없으면 새로 만든다. rejectedId와 같으면 버리고 새로 만든다.
  async function read(names, rejectedId) {
    const choose = (id) => (id && id !== rejectedId ? id : newId());
    if (storage.readIndexedDbError() === null) {
      try {
        return await readFromDatabase(names, choose);
      } catch (error) {
        if (error?.name === 'QuotaExceededError') throw new StorageFull('요청 ID를 적지 못함', { cause: error });
        storage.saveIndexedDbError(error?.name ?? 'UnknownError');
      }
    }
    return lock(() => {
      const ids = {};
      for (const name of names) {
        ids[name] = choose(storage.readRequestId(name));
        storage.saveRequestId(name, ids[name]);
      }
      return ids;
    });
  }

  const open = () => new Promise((resolve, reject) => {
    const opening = openDatabase('bossTimer', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(IDS);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => resolve(opening.result);
  });

  async function readFromDatabase(names, choose) {
    const database = await open();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(IDS, 'readwrite');
        const store = transaction.objectStore(IDS);
        const ids = {};
        for (const name of names) {
          const found = store.get(name);
          found.onsuccess = () => {
            ids[name] = choose(found.result);
            if (ids[name] !== found.result) store.put(ids[name], name);
          };
        }
        // 다 적힌 뒤에 준다. 그 전에 서버로 보내면, 적지 못했을 때 같은 ID로 다시 보낼 수 없다.
        transaction.oncomplete = () => resolve(ids);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }

  return {
    readTimerId: async () => (await read([TIMER]))[TIMER],
    // 서버가 받지 않는 ID를 바꾼다. 다른 탭이 이미 바꿨으면 그 ID를 준다.
    replaceTimerId: async (rejectedId) => (await read([TIMER], rejectedId))[TIMER],
    // 서버로 옮길 기존 캐릭터의 번호(number) → ID
    readCharacterIds: (numbers) => read(numbers),
    // 로그인하지 않고 공유받은 타이머를 볼 때 쓰는 읽기 키
    readGuestKey: async () => (await read([GUEST]))[GUEST],
  };
}

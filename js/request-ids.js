// 타이머와 캐릭터를 만들 때 보내는 요청 ID(createRequestId)를 브라우저에 적어 두고, 여러 탭에 같은 값을 준다 (3.2).
// localStorage는 다른 탭이 적은 값이 늦게 보일 수 있어서 탭마다 다른 ID를 만들 수 있다. IndexedDB는 쓰는 작업을 하나씩 처리하므로 그럴 수 없다.
// 만든 ID는 지우지 않는다. 지우면 아직 모르는 탭이 새 ID를 만든다.

const IDS = 'requestIds';
const TIMER = 'timer';

// openDatabase: indexedDB.open
export function createRequestIds({ openDatabase, newId }) {
  // 이름마다 적어 둔 ID를 준다. 없으면 새로 만든다. rejectedId와 같으면 버리고 새로 만든다.
  function read(names, rejectedId) {
    return new Promise((resolve, reject) => {
      const opening = openDatabase('bossTimer', 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(IDS);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const database = opening.result;
        const transaction = database.transaction(IDS, 'readwrite');
        const store = transaction.objectStore(IDS);
        const ids = {};
        for (const name of names) {
          const found = store.get(name);
          found.onsuccess = () => {
            ids[name] = found.result;
            if (!ids[name] || ids[name] === rejectedId) {
              ids[name] = newId();
              store.put(ids[name], name);
            }
          };
        }
        // 다 적힌 뒤에 준다. 그 전에 서버로 보내면, 적지 못했을 때 같은 ID로 다시 보낼 수 없다.
        transaction.oncomplete = () => {
          database.close();
          resolve(ids);
        };
        transaction.onabort = () => {
          database.close();
          reject(transaction.error);
        };
      };
    });
  }

  return {
    readTimerId: async () => (await read([TIMER]))[TIMER],
    // 서버가 받지 않는 ID를 바꾼다. 다른 탭이 이미 바꿨으면 그 ID를 준다.
    replaceTimerId: async (rejectedId) => (await read([TIMER], rejectedId))[TIMER],
    // 서버로 옮길 기존 캐릭터의 번호(number) → ID
    readCharacterIds: (numbers) => read(numbers),
  };
}

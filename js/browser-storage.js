// 브라우저(localStorage)에 저장된 닉네임과 보스 기록을 읽고 쓴다.
// 키 이름과 저장 형식을 바꾸면 기존 유저의 기록을 읽지 못한다.

const nicknameKey = (characterId) => `nick_${characterId}`;
const recordKey = (characterId, bossId) => `boss_${characterId}_${bossId}`;

export function createBrowserStorage(storage) {
  return {
    readNickname: (characterId) => storage.getItem(nicknameKey(characterId)),
    saveNickname: (characterId, nickname) => storage.setItem(nicknameKey(characterId), nickname),

    readRecord(characterId, bossId) {
      const saved = storage.getItem(recordKey(characterId, bossId));
      return saved ? JSON.parse(saved) : null;
    },
    saveRecord: (characterId, bossId, record) => storage.setItem(recordKey(characterId, bossId), JSON.stringify(record)),
    deleteRecord: (characterId, bossId) => storage.removeItem(recordKey(characterId, bossId)),
  };
}

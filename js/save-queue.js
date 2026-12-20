// 저장을 보내는 순서를 정한다. 같은 캐릭터의 저장은 앞의 저장이 끝난 뒤에 보낸다 (3.3).
// 예전 닉네임이 남거나, 지운 캐릭터가 뒤늦게 보낸 기록 때문에 되살아나는 일을 막는다.

export function createSaveQueue() {
  const lastSaves = new Map(); // 캐릭터 → 그 캐릭터의 마지막 저장
  let startedCount = 0;

  return {
    // 지금까지 시작한 저장의 수. 불러오는 사이에 이 값이 바뀌면 저장과 겹친 것이다 (T-14).
    startedCount: () => startedCount,

    add(characterId, send) {
      startedCount += 1;
      const previous = lastSaves.get(characterId) ?? Promise.resolve();
      const save = previous.then(send);
      const finished = save.catch(() => {}).then(() => {
        if (lastSaves.get(characterId) === finished) lastSaves.delete(characterId);
      });
      lastSaves.set(characterId, finished);
      return save;
    },

    async waitUntilEmpty() {
      while (lastSaves.size > 0) await Promise.all(lastSaves.values());
    },
  };
}

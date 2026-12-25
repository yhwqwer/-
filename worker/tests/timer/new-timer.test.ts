import { describe, expect, test } from 'vitest';
import { createTimer, logIn, savedData, send } from '../server';

describe('타이머 만들기와 불러오기', () => {
  test('103, 126: 같은 요청을 동시에, 나중에 다시 보내도 타이머는 하나이고 같은 수정 키를 준다', async () => {
    const id = crypto.randomUUID();
    const keys = await Promise.all([createTimer(id), createTimer(id), createTimer(id)]);
    keys.push(await createTimer(id));

    const { timers } = await savedData();
    const otherKey = await createTimer();

    expect(new Set(keys).size, '수정 키가 여러 개다: 첫 번째 타이머의 기록을 잃는다').toBe(1);
    expect(timers).toHaveLength(1);
    expect(otherKey).not.toBe(keys[0]);
  });

  test('168: 계정으로 옮겨진 타이머의 요청 ID로는 수정 키를 주지 않고 거절한다', async () => {
    const createRequestId = crypto.randomUUID();
    await logIn('123', await createTimer(createRequestId));

    const { code, content } = await send('POST /timer/new', { body: { createRequestId } });

    const { timers } = await savedData();

    expect(code, '사이트가 새 ID로 바꿔야 하는지 알 수 없다').toBe('no_permission');
    expect(JSON.stringify(content)).not.toContain('editKey');
    expect(timers).toHaveLength(1);
  });

  test('169: IndexedDB를 쓰지 못한 오류 이름을 남기고, 이상한 값이어도 타이머는 만든다', async () => {
    const errors = ['InvalidStateError', undefined, '<b>', 'x'.repeat(1000), { a: 1 }];
    for (const indexedDbError of errors) {
      const { content } = await send('POST /timer/new', { body: { createRequestId: crypto.randomUUID(), indexedDbError } });
      expect(content.editKey, '통계 때문에 타이머를 쓰지 못한다').toBeTruthy();
    }
    const saved = ['InvalidStateError', null, null, null, null];

    const { timers } = await savedData();

    expect(timers).toMatchObject(saved.map((indexed_db_error) => ({ indexed_db_error })));
  });

  test('처음 온 유저는 보스 목록만 받고, 아무것도 저장하지 않는다', async () => {
    const { content } = await send('GET /timer');

    const { timers } = await savedData();

    expect(content).toEqual({ account: null, timer: null, bosses: expect.any(Array), items: expect.any(Array), events: expect.any(Object) });
    expect(content.bosses.length).toBeGreaterThan(0);
    expect(timers).toEqual([]);
  });

  test('틀린 키로 불러오면 빈 타이머를 주지 않고 거절한다', async () => {
    const editKey = await createTimer();

    const wrongKey = await send('GET /timer', { editKey: crypto.randomUUID() });
    const wrongToken = await send('GET /timer', { editKey, token: 'x' });

    expect(wrongKey.code, '빈 타이머를 주면 유저는 기록이 모두 사라진 줄 안다').toBe('no_permission');
    expect(wrongToken.code).toBe('login_expired');
  });
});

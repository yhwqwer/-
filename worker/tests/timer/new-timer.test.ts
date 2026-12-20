import { describe, expect, test } from 'vitest';
import { createTimer, savedData, send } from '../server';

describe('타이머 만들기와 불러오기', () => {
  test('103, 126: 같은 요청을 동시에, 나중에 다시 보내도 타이머는 하나이고 같은 수정 키를 준다', async () => {
    const id = crypto.randomUUID();
    const keys = await Promise.all([createTimer(id), createTimer(id), createTimer(id)]);
    keys.push(await createTimer(id));

    expect(new Set(keys).size, '수정 키가 여러 개다: 첫 번째 타이머의 기록을 잃는다').toBe(1);
    expect((await savedData()).timers).toHaveLength(1);
    expect(await createTimer()).not.toBe(keys[0]);
  });

  test('처음 온 유저는 보스 목록만 받고, 아무것도 저장하지 않는다', async () => {
    const { content } = await send('GET /timer');
    expect(content).toEqual({ account: null, timer: null, bosses: expect.any(Array) });
    expect(content.bosses.length).toBeGreaterThan(0);
    expect((await savedData()).timers).toEqual([]);
  });

  test('틀린 키로 불러오면 빈 타이머를 주지 않고 거절한다', async () => {
    const editKey = await createTimer();
    expect((await send('GET /timer', { editKey: crypto.randomUUID() })).code, '빈 타이머를 주면 유저는 기록이 모두 사라진 줄 안다').toBe('no_permission');
    expect((await send('GET /timer', { editKey, headers: { Authorization: 'Bearer x' } })).code).toBe('login_expired');
  });
});

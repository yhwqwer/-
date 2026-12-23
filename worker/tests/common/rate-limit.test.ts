import { describe, expect, test } from 'vitest';
import { createCharacter, createTimer, fakeDiscord, fakeLimit, loadCharacters, logIn, savedData, send } from '../server';

// DB에 접근하면 실패하는 가짜 DB
const noDatabase = new Proxy({} as D1Database, {
  get() {
    throw new Error('DB에 접근했다');
  },
});
const over = () => fakeLimit(() => true);

describe('요청 수 제한', () => {
  test('156: 하나라도 넘으면 DB에 접근하지 않고 거절한다', async () => {
    const editKey = await createTimer();
    const save = { editKey, body: { characterId: 1, bossId: 'zakum' } };
    const create = { body: { createRequestId: crypto.randomUUID() } };

    const { token } = await logIn('1');
    const discordRequests = fakeDiscord({});

    const cases = [
      ['POST /timer/record', { ...save, env: { DB: noDatabase, TIMER_LIMIT: over() } }],
      ['POST /timer/record', { ...save, env: { DB: noDatabase, GUEST_IP_LIMIT: over() } }],
      ['POST /timer/new', { ...create, env: { DB: noDatabase, NEW_TIMER_LIMIT: over() } }],
      ['POST /timer/new', { ...create, env: { DB: noDatabase, GUEST_IP_LIMIT: over() } }],
      ['POST /timer/record', { ...save, token, env: { DB: noDatabase, TIMER_LIMIT: over() } }],
      ['POST /timer/record', { ...save, token, env: { DB: noDatabase, ACCOUNT_IP_LIMIT: over() } }],
      ['POST /account/delete', { token, env: { DB: noDatabase, ACCOUNT_IP_LIMIT: over() } }],
      ['POST /login', { body: { code: 'x' }, env: { DB: noDatabase, GUEST_IP_LIMIT: over() } }],
    ] as const;
    for (const [route, options] of cases) {
      const answer = await send(route, options);
      expect(answer, `${route}: 거절할 요청이 무료 DB 한도를 쓰면 안 된다`).toMatchObject({ code: 'too_many_requests' });
    }

    const { timers } = await savedData();

    expect(timers).toHaveLength(1);
    expect(discordRequests, '제한에 걸린 요청으로 디스코드에 물었다').toEqual([]);
  });

  test('157: 로그인한 유저는 비로그인 기준에 걸리지 않고, 틀린 토큰은 비로그인 기준으로 센다', async () => {
    const { token } = await logIn('1');
    const create = { body: { createRequestId: crypto.randomUUID(), nickname: '가' }, env: { GUEST_IP_LIMIT: over() } };

    const withToken = await send('POST /timer/character/new', { ...create, token });
    const withWrongToken = await send('POST /timer/character/new', { ...create, token: 'x.y.z' });

    expect(withToken.status, 'PC방처럼 IP를 함께 쓰면 로그인한 유저도 막힌다').toBe(200);
    expect(withWrongToken.code, '틀린 토큰을 보내면 비로그인 제한을 피할 수 있다').toBe('too_many_requests');
  });

  test('156: 한 타이머가 제한에 걸려도 다른 타이머와 불러오기는 된다', async () => {
    const [busy, other] = [await createTimer(), await createTimer()];
    const env = { TIMER_LIMIT: fakeLimit((key) => key === busy) };
    const characterId = await createCharacter(other);

    const limited = await send('POST /timer/character/delete', { editKey: busy, body: { characterId: 1 }, env });
    const othersSave = await send('POST /timer/record', { editKey: other, body: { characterId, bossId: 'zakum' }, env });

    expect(limited.code).toBe('too_many_requests');
    expect(othersSave.status).toBe(200);

    const [busyAccount, otherAccount] = [await logIn('1'), await logIn('2')];
    const keys = fakeLimit();
    for (const { token } of [busyAccount, otherAccount]) await send('POST /timer/character/delete', { token, body: { characterId: 1 }, env: { TIMER_LIMIT: keys } });
    expect(new Set(keys.keys).size, '모든 로그인 유저가 제한 하나를 함께 쓴다').toBe(2);

    const busyLoad = await send('GET /timer', { editKey: busy, env: { TIMER_LIMIT: over(), NEW_TIMER_LIMIT: over(), GUEST_IP_LIMIT: over() } });
    const otherCharacters = await loadCharacters(other);

    expect(busyLoad.status).toBe(200);
    expect(otherCharacters).toHaveLength(1);
  });

  test('158: IPv6는 앞 64비트가 같으면 같은 IP로 센다', async () => {
    const countedAs = async (ip: string) => {
      const limit = fakeLimit();
      await send('POST /timer/new', { headers: { 'CF-Connecting-IP': ip }, body: { createRequestId: crypto.randomUUID() }, env: { NEW_TIMER_LIMIT: limit } });
      return limit.keys[0];
    };
    const same = ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::9', '2001:0DB8:0001:0002:ffff::', '2001:db8:1:2:0:0:0:0'];
    const keys = await Promise.all(same.map(countedAs));

    expect(new Set(keys).size, '주소를 바꿔 가며 제한을 피할 수 있다').toBe(1);

    const different = ['2001:db8:1:2::9', '2001:db8:1:3::9', '2001:db8::1', '::1', '192.0.2.7', '192.0.2.8'];
    const all = await Promise.all(different.map(countedAs));

    expect(new Set(all).size, '서로 다른 IP를 하나로 셌다').toBe(different.length);
  });
});

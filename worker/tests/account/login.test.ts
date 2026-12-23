import { env } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vitest';
import { createCharacter, createTimer, fakeDiscord, fillTimer, loadCharacters, logIn, savedData, send } from '../server';

type Content = { timer: { characters: { nickname: string; records: object }[] } | null };
const nicknamesOf = (content: Content) => content.timer?.characters.map(({ nickname }) => nickname);

describe('디스코드 확인', () => {
  test('212: 디스코드가 준 코드가 없거나 틀리면 로그인할 수 없다', async () => {
    await fillTimer(await logIn('1'), ['가']);
    const before = await savedData();
    for (const body of [{ code: '지어낸 코드' }, { id: '1' }, { discordId: '1', code: '' }, { code: 1 }, {}]) {
      const answer = await send('POST /login', { body });
      expect(answer, '디스코드 ID만 알면 그 사람이 될 수 있다').toMatchObject({ code: 'invalid_input', field: 'code' });
    }

    const after = await savedData();

    expect(after).toEqual(before);

    fakeDiscord({ once: { id: '2', username: 'b' } });

    const first = await send('POST /login', { body: { code: 'once', id: '1' } });
    const again = await send('POST /login', { body: { code: 'once' } });

    expect(first.content.account.name).toBe('b');
    expect(again.code).toBe('invalid_input');
  });

  test('219: 디스코드가 요청을 제한하거나 장애가 나면 아무것도 바꾸지 않고, 한 번만 물은 뒤 알린다', async () => {
    const editKey = await createTimer();
    await fillTimer(editKey, ['가']);
    const before = await savedData();
    for (const status of [429, 500, 503]) {
      const requests = fakeDiscord({ c: { id: '1' } }, { status });
      const answer = await send('POST /login', { body: { code: 'c', editKey } });
      expect(answer.code, '유저가 기다려야 하는 것을 모르고 계속 누른다').toBe('discord_unavailable');
      expect(requests, '제한에 걸렸는데 또 물으면 더 오래 막힌다').toHaveLength(1);
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });

  test('서명 키를 잘못 넣었으면 디스코드에 묻거나 타이머를 옮기기 전에 멈춘다', async () => {
    const editKey = await createTimer();
    await fillTimer(editKey, ['가']);
    const before = await savedData();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const JWT_KEY of ['', btoa('short'), '깨진 키']) {
      const requests = fakeDiscord({ c: { id: '1', username: 'x' } });
      const answer = await send('POST /login', { body: { code: 'c', editKey }, env: { JWT_KEY } });
      expect(answer.status).toBe(500);
      expect(requests).toEqual([]);
    }

    const after = await savedData();

    expect(after, '로그인은 실패했는데 타이머는 옮겨져, 유저가 기록을 볼 수 없다').toEqual(before);
  });

  test('디스코드가 우리 서버의 설정을 거절하면 아무것도 바꾸지 않고, 로그를 남기고 오류로 답한다', async () => {
    const editKey = await createTimer();
    await fillTimer(editKey, ['가']);
    const before = await savedData();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeDiscord({ 'secret-code': { id: '1' } }, { status: 401 });

    const answer = await send('POST /login', { body: { code: 'secret-code', editKey } });

    const after = await savedData();

    expect(answer.status).toBe(500);
    expect(answer.code).toBeUndefined();
    expect(after).toEqual(before);

    const logged = log.mock.calls.flat().map((value) => (value as Error).stack).join();
    expect(logged).toContain('401');
    for (const secret of ['secret-code', editKey, env.DISCORD_CLIENT_SECRET]) expect(logged, '로그를 보는 사람이 유저의 코드나 키를 알게 된다').not.toContain(secret);
  });

  test('214: 설정한 주소로만 돌아오게 하고, 디스코드 토큰과 이메일은 저장하거나 돌려주지 않는다', async () => {
    const requests = fakeDiscord({ c: { id: '77', username: 'arrow', global_name: '활쏘는사람', avatar: 'a1b2', email: 'private@example.com' } });
    const { content } = await send('POST /login', { body: { code: 'c', redirect_uri: 'https://evil.example' } });

    expect(Object.fromEntries(requests[0]!.body)).toEqual({ grant_type: 'authorization_code', code: 'c', redirect_uri: env.SITE_URL });
    for (const { url, headers } of requests) {
      expect(url).toMatch(/^https:\/\/discord\.com\/api\//);
      expect(headers.get('User-Agent'), '디스코드가 요청을 막을 수 있다').toMatch(/^DiscordBot \(/);
    }
    expect(content.account).toEqual({ name: '활쏘는사람', avatarUrl: expect.stringMatching(/^https:\/\/cdn\.discordapp\.com\/avatars\/77\/a1b2\.png/) });
    const everything = JSON.stringify([content, await savedData()]);
    for (const secret of ['discord-token', 'private@example.com']) expect(everything).not.toContain(secret);
  });

  test('다시 로그인하면 이름과 사진을 갱신하고 같은 계정을 쓴다 (U-11)', async () => {
    fakeDiscord({ a: { id: '1', username: 'old', avatar: 'a1' }, b: { id: '1', username: 'new', global_name: null, avatar: null } });
    await send('POST /login', { body: { code: 'a' } });

    const { content } = await send('POST /login', { body: { code: 'b' } });

    const { accounts } = await savedData();

    expect(content.account).toEqual({ name: 'new', avatarUrl: null });
    expect(accounts).toHaveLength(1);
  });
});

describe('로그인할 때 타이머 옮기기', () => {
  test('201, 204, 206: 이 브라우저의 타이머를 그대로 계정으로 옮기고, 예전 수정 키는 쓸 수 없다', async () => {
    const editKey = await createTimer();
    await fillTimer(editKey, ['가', '나']);
    const characters = await loadCharacters(editKey);

    const moved = await logIn('1', editKey);

    const saved = await savedData();

    expect(moved).toMatchObject({ askMerge: null, timer: { characters } });
    expect(saved.timers).toHaveLength(1);

    // 로그인 응답을 받지 못한 브라우저는 예전 수정 키를 또 보낸다.
    const again = await logIn('1', editKey);
    const withOldKey = await send('GET /timer', { editKey });
    const saveWithOldKey = await send('POST /timer/record', { editKey, body: { characterId: characters[0]!.id, bossId: 'zakum' } });

    const after = await savedData();

    expect(again, '로그인 응답을 못 받으면 다시 로그인할 수 없다').toMatchObject({ askMerge: null, timer: { characters } });
    expect(withOldKey.code).toBe('no_permission');
    expect(saveWithOldKey.code).toBe('no_permission');
    expect(after).toEqual(saved);
  });

  test('다른 유저가 예전 수정 키를 보내도 계정의 타이머를 가져갈 수 없다', async () => {
    const editKey = await createTimer();
    await fillTimer(editKey, ['가']);
    const owner = await logIn('1', editKey);

    const other = await logIn('2', editKey);

    const ownerCharacters = await loadCharacters(owner);

    expect(other).toMatchObject({ askMerge: null, timer: null });
    expect(ownerCharacters).toHaveLength(1);
  });

  test('241: 한쪽에만 캐릭터가 있으면 묻지 않고, 있는 쪽을 계정의 타이머로 쓴다', async () => {
    // [계정의 캐릭터, 이 브라우저의 캐릭터]. 계정은 캐릭터를 하나 지운 타이머를 가지고 있다.
    const cases = [[[], ['가', '나']], [['가', '나'], []], [[], []]];
    for (const [i, [inAccount = [], inBrowser = []]] of cases.entries()) {
      const id = String(i + 1);
      const account = await logIn(id);
      const characterId = await createCharacter(account, '지울 캐릭터');
      await send('POST /timer/character/delete', { token: account.token, body: { characterId } });
      await fillTimer(account, inAccount);
      const editKey = await createTimer();
      await fillTimer(editKey, inBrowser);

      const after = await logIn(id, editKey);
      const withOldKey = await send('GET /timer', { editKey });
      expect(after.askMerge).toBeNull();
      expect(nicknamesOf(after)).toEqual([...inAccount, ...inBrowser]);
      for (const { records } of after.timer.characters) expect(records, '기록이 사라졌다').toHaveProperty('zakum');
      expect(withOldKey.code, '예전 기록이 브라우저에 남는다').toBe('no_permission');
    }
  });

  test('202: 양쪽에 모두 캐릭터가 있으면 바꾸지 않고 합칠지 묻게 한다', async () => {
    await fillTimer(await logIn('1'), ['계정']);
    const editKey = await createTimer();
    await fillTimer(editKey, ['가', '나']);
    const before = await savedData();

    const answer = await logIn('1', editKey);

    const after = await savedData();
    const browserCharacters = await loadCharacters(editKey);

    expect(answer.askMerge).toEqual({ characterCount: 2 });
    expect(nicknamesOf(answer)).toEqual(['계정']);
    expect(after).toEqual(before);
    expect(browserCharacters).toHaveLength(2);
  });

  test('205: 두 기기가 동시에 처음 로그인해도 계정은 하나이고 사라진 기록이 없다', async () => {
    const keys = [await createTimer(), await createTimer()];
    for (const editKey of keys) await fillTimer(editKey, ['가']);
    fakeDiscord({ a: { id: '1', username: 'x' }, b: { id: '1', username: 'x' } });
    const answers = await Promise.all(keys.map((editKey, i) => send('POST /login', { body: { code: 'ab'[i], editKey } })));

    const { accounts, timers, characters, records } = await savedData();

    expect(answers.map(({ content }) => content.askMerge).filter(Boolean)).toEqual([{ characterCount: 1 }]);
    expect([accounts.length, timers.length, characters.length, records.length]).toEqual([1, 2, 2, 2]);
  });

  test('수정 키가 없거나 쓸 수 없는 값이어도 로그인된다', async () => {
    for (const editKey of [undefined, 'x', crypto.randomUUID(), null, 3] as string[]) {
      const answer = await logIn('1', editKey);
      expect(answer, '브라우저의 키가 깨진 유저는 로그인할 수 없다').toMatchObject({ askMerge: null, timer: null });
    }
  });

  test('타이머가 없는 계정은 첫 캐릭터를 추가하거나 기존 기록을 옮길 때 타이머가 하나만 생긴다', async () => {
    const account = await logIn('1');

    const saveWithoutTimer = await send('POST /timer/record', { token: account.token, body: { characterId: 1, bossId: 'zakum' } });
    const ids = await Promise.all(['가', '나', '다'].map((nickname) => createCharacter(account, nickname)));

    expect(saveWithoutTimer.code).toBe('character_gone');
    expect(new Set(ids).size).toBe(3);

    const other = await logIn('2');
    const characters = [{ createRequestId: crypto.randomUUID(), nickname: '라', records: {} }];

    const { content } = await send('POST /timer/import', { token: other.token, body: { characters } });

    const { timers } = await savedData();

    expect(nicknamesOf(content)).toEqual(['라']);
    expect(timers).toHaveLength(2);
  });
});

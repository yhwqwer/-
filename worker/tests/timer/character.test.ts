import { describe, expect, test } from 'vitest';
import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH } from '../../../js/timer-rules.js';
import { NOW, createCharacter, createTimer, loadCharacters, newCharacter, savedData, send } from '../server';

describe('캐릭터', () => {
  test('111: 저장한 순서대로 나온다', async () => {
    const editKey = await createTimer();
    for (const nickname of ['가', '나', '다']) await createCharacter(editKey, nickname);
    await send('POST /timer/character/delete', { editKey, body: { characterId: (await loadCharacters(editKey))[0]?.id } });
    await createCharacter(editKey, '라');

    const characters = await loadCharacters(editKey);

    expect(characters.map((character) => character.nickname)).toEqual(['나', '다', '라']);
  });

  test('112: 동시에 많이 만들어도 최대 개수를 넘지 않는다', async () => {
    const editKey = await createTimer();
    const answers = await Promise.all(
      Array.from({ length: MAX_CHARACTERS + 6 }, () => send('POST /timer/character/new', { editKey, body: newCharacter() })),
    );
    const rejected = answers.filter((answer) => answer.status !== 200);

    const characters = await loadCharacters(editKey);

    expect(characters.length, '캐릭터가 최대 개수를 넘었다: 무료 DB를 한 사람이 많이 쓰게 된다').toBe(MAX_CHARACTERS);
    expect(rejected.map(({ code, field }) => [code, field])).toEqual(Array(6).fill(['invalid_input', 'characters']));

    const [{ createRequestId } = newCharacter()] = await loadCharacters(editKey);
    const again = await send('POST /timer/character/new', { editKey, body: { createRequestId, nickname: '다시' } });

    expect(again.content?.nickname, '이미 만든 캐릭터의 저장을 거절했다: 다시 보낸 저장은 새 캐릭터가 아니다').toBe('다시');
  });

  test('121, 135: 같은 캐릭터를 동시에 여러 번 만들어도 하나만 생긴다', async () => {
    const editKey = await createTimer();
    const body = newCharacter('달빛궁수');
    const answers = await Promise.all([1, 2, 3].map(() => send('POST /timer/character/new', { editKey, body })));
    const characters = await loadCharacters(editKey);

    expect(characters, '캐릭터가 중복으로 생겼다: 응답을 못 받아 다시 보낸 저장은 같은 캐릭터여야 한다').toEqual([{ id: expect.any(Number), ...body, records: {}, extraRecords: {}, hiddenBosses: [], itemSlots: {}, hiddenItems: [] }]);
    for (const answer of answers) expect(answer.content).toEqual({ characterId: characters[0]?.id, nickname: '달빛궁수' });
  });

  test('116, 118: 지운 캐릭터는 되살아나지 않고, 다시 지우면 성공한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });

    const deleted = await send('POST /timer/character/delete', { editKey, body: { characterId } });
    const deletedAgain = await send('POST /timer/character/delete', { editKey, body: { characterId } });

    const after = await savedData();

    expect(deleted.status).toBe(204);
    expect(deletedAgain.status).toBe(204);
    expect(after, '지운 캐릭터의 기록이 남았다: 캐릭터를 지우면 기록도 지워야 한다').toMatchObject({ characters: [], records: [] });

    const newer = await createCharacter(editKey);

    expect(newer, '지운 번호를 다시 썼다: 지운 캐릭터에 보낸 기록이 새 캐릭터에 저장될 수 있다').not.toBe(characterId);

    const before = await savedData();
    const body = { characterId, bossId: 'zakum', nickname: '이름' };
    for (const route of ['POST /timer/record', 'POST /timer/record/reset', 'POST /timer/character/rename']) {
      const answer = await send(route, { editKey, body });
      expect(answer.code, route).toBe('character_gone');
    }

    const afterRejected = await savedData();

    expect(afterRejected).toEqual(before);
  });

  test('134: 다른 유저의 캐릭터는 바꿀 수 없고, 응답은 없는 캐릭터와 같다', async () => {
    const [mine, other] = [await createTimer(), await createTimer()];
    const characterId = await createCharacter(other, '남의 캐릭터');
    await send('POST /timer/record', { editKey: other, body: { characterId, bossId: 'zakum' } });

    const before = await savedData();
    for (const route of ['POST /timer/record', 'POST /timer/record/reset', 'POST /timer/character/rename', 'POST /timer/character/delete']) {
      const body = { characterId, bossId: 'zakum', nickname: '바꿈' };
      const answer = await send(route, { editKey: mine, body });
      const missing = await send(route, { editKey: mine, body: { ...body, characterId: 999_999 } });
      expect([answer.status, answer.content], `${route}: 응답이 다르면 남의 캐릭터 번호를 알아낼 수 있다`).toEqual([missing.status, missing.content]);
    }
    // 남의 createRequestId를 알아내 새 캐릭터처럼 보내도 마찬가지다.
    const [{ createRequestId } = newCharacter()] = await loadCharacters(other);
    const stolen = { createRequestId, nickname: '바꿈' };
    const answers = [
      await send('POST /timer/character/new', { editKey: mine, body: stolen }),
      await send('POST /timer/import', { editKey: mine, body: { characters: [{ ...newCharacter(), records: {} }, { ...stolen, records: { pianus: NOW } }] } }),
    ];

    const after = await savedData();

    expect(after, '남의 캐릭터가 바뀌었다: 자기 타이머만 고칠 수 있어야 한다').toEqual(before);

    // 응답 어디에든 남의 캐릭터 번호나 닉네임이 들어 있는지 본다.
    const leaks = (value: unknown): boolean => {
      if (Array.isArray(value)) return value.some(leaks);
      if (value === null || typeof value !== 'object') return value === '남의 캐릭터';
      return Object.entries(value).some(([key, inner]) => (['id', 'characterId'].includes(key) && inner === characterId) || leaks(inner));
    };
    for (const { content } of answers) {
      expect(leaks(content), '응답에 남의 캐릭터가 들어 있다: 남의 createRequestId만 알아도 그 캐릭터의 닉네임과 기록을 볼 수 있게 된다').toBe(false);
    }
  });

  test('154: 잘못된 이름과 번호를 거절한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const before = await savedData();
    const create = (body: object) => send('POST /timer/character/new', { editKey, body });
    const rename = (body: object) => send('POST /timer/character/rename', { editKey, body });

    for (const nickname of ['가'.repeat(MAX_NICKNAME_LENGTH + 1), '', '   ', 1, null, undefined]) {
      const renamed = await rename({ characterId, nickname });
      const created = await create({ ...newCharacter(), nickname });
      expect(renamed, String(nickname)).toMatchObject({ code: 'invalid_input', field: 'nickname' });
      expect(created, String(nickname)).toMatchObject({ code: 'invalid_input', field: 'nickname' });
    }
    for (const id of ['1', 0, -1, 1.5, null, undefined, [characterId]]) {
      const answer = await rename({ characterId: id, nickname: '이름' });
      expect(answer, String(id)).toMatchObject({ code: 'invalid_input', field: 'characterId' });
    }
    for (const createRequestId of ['char1', '', 1, undefined]) {
      const answer = await create({ createRequestId, nickname: '이름' });
      expect(answer, String(createRequestId)).toMatchObject({ code: 'invalid_input', field: 'createRequestId' });
    }

    const after = await savedData();

    expect(after).toEqual(before);

    const longest = '🍄'.repeat(MAX_NICKNAME_LENGTH);

    const { content } = await rename({ characterId, nickname: longest });

    expect(content.nickname, '이모지도 한 글자로 센다').toBe(longest);
  });

  test('004: 이름에 SQL을 넣어도 글자 그대로 저장되고 다른 데이터는 그대로다', async () => {
    const [mine, other] = [await createTimer(), await createTimer()];
    const characterId = await createCharacter(mine);
    await createCharacter(other, '그대로');
    const nickname = "x' WHERE 1=1 --";
    const body = { characterId, nickname };

    const renamed = await send('POST /timer/character/rename', { editKey: mine, body });

    expect(renamed.content.nickname).toBe(nickname);

    const bossId = "zakum' OR '1'='1";

    const recorded = await send('POST /timer/record', { editKey: mine, body: { characterId, bossId } });

    const [myCharacter] = await loadCharacters(mine);
    const [otherCharacter] = await loadCharacters(other);

    expect(recorded.code).toBe('boss_gone');
    expect(myCharacter).toMatchObject({ nickname, records: {} });
    expect(otherCharacter?.nickname, '남의 이름이 바뀌었다: 이름에 적은 SQL이 실행되면 안 된다').toBe('그대로');
  });
});

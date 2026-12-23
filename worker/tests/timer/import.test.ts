import { describe, expect, test } from 'vitest';
import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH } from '../../../js/timer-rules.js';
import { NOW, cooldownOf, createCharacter, createTimer, loadCharacters, newCharacter, savedData, send } from '../server';

type Character = { createRequestId: string; nickname: unknown; records: unknown };
// 이름이 같으면 같은 ID를 준다. 브라우저가 적어 둔 ID로 다시 보내는 것과 같다.
const ids = new Map<string, string>();
const idOf = (name: string) => {
  if (!ids.has(name)) ids.set(name, crypto.randomUUID());
  return ids.get(name)!;
};
const characters = (prefix: string, count: number): Character[] =>
  Array.from({ length: count }, (_, i) => ({ createRequestId: idOf(`${prefix}${i + 1}`), nickname: `${prefix}-${i + 1}`, records: { zakum: NOW - i } }));
const importAll = (editKey: string, list: unknown) => send('POST /timer/import', { editKey, body: { characters: list } });

describe('기존 기록 옮기기', () => {
  test('141: 가장 큰 기록도 빠짐없이, 순서대로 옮긴다', async () => {
    const editKey = await createTimer();
    const { content } = await send('GET /timer');
    const records = Object.fromEntries(content.bosses.map((boss: { id: string }, i: number) => [boss.id, NOW - i]));
    const nickname = '🍄'.repeat(MAX_NICKNAME_LENGTH);
    const list = Array.from({ length: MAX_CHARACTERS }, () => ({ createRequestId: crypto.randomUUID(), nickname, records }));

    const answer = await importAll(editKey, list);

    const loaded = await send('GET /timer', { editKey });

    expect(answer.content, '옮긴 응답이 불러오기와 다르다: 화면이 두 가지 모양을 다뤄야 한다').toEqual(loaded.content);
    expect(answer.content.timer.characters, '기록이 빠졌다: 지금 쓰는 유저의 기록을 잃는다').toEqual(
      list.map((character) => ({ id: expect.any(Number), ...character, extraRecords: {}, hiddenBosses: [], itemSlots: {}, hiddenItems: [] })),
    );
  });

  test('142: 쿨타임이 지난 기록은 옮기고, 잘못된 기록만 건너뛰고, 긴 이름은 자른다', async () => {
    const editKey = await createTimer();
    const old = NOW - 2 * (await cooldownOf('zakum'));
    const records = { zakum: old, pianus: NOW + 1, dunas: 'abc', masu: null, pet1: -1, nobody: NOW, papulatus: NOW };
    await importAll(editKey, [{ createRequestId: crypto.randomUUID(), nickname: '가'.repeat(MAX_NICKNAME_LENGTH + 5), records }]);

    const [character] = await loadCharacters(editKey);

    expect(character?.records).toEqual({ zakum: old, papulatus: NOW });
    expect(character?.nickname).toBe('가'.repeat(MAX_NICKNAME_LENGTH));
  });

  test('143: 다시 보내도 중복되지 않고, 그 사이에 바꾼 내용을 덮지 않는다', async () => {
    const editKey = await createTimer();
    await Promise.all([importAll(editKey, characters('char', 3)), importAll(editKey, characters('char', 3))]);
    const [first, second] = await loadCharacters(editKey);
    await send('POST /timer/character/rename', { editKey, body: { characterId: first?.id, nickname: '바꾼 이름' } });
    await send('POST /timer/record', { editKey, body: { characterId: second?.id, bossId: 'zakum', clearedAt: NOW - 777 } });

    const before = await savedData();

    const imported = await importAll(editKey, characters('char', 3));

    const after = await savedData();

    expect(before.characters).toHaveLength(3);
    expect(imported.status).toBe(200);
    expect(after, '다시 보낸 옮기기가 새 내용을 덮었다: 이미 있는 것은 바꾸지 않아야 한다').toEqual(before);
  });

  test('143: 다시 보내도 그 사이에 초기화한 기록과 지운 캐릭터가 되살아나지 않는다', async () => {
    const editKey = await createTimer();
    await importAll(editKey, characters('char', 3));
    const [first, second] = await loadCharacters(editKey);
    await send('POST /timer/record/reset', { editKey, body: { characterId: first?.id, bossId: 'zakum' } });
    await send('POST /timer/character/delete', { editKey, body: { characterId: second?.id } });

    const before = await savedData();

    const imported = await importAll(editKey, characters('char', 3));

    const after = await savedData();

    expect(imported.status).toBe(200);
    expect(after, '지운 것이 되살아났다: 이미 옮긴 기록은 다시 옮기지 않아야 한다').toEqual(before);
  });

  test('248: 더해서 최대 개수를 넘으면 하나도 넣지 않는다', async () => {
    const editKey = await createTimer();
    await importAll(editKey, characters('char', MAX_CHARACTERS - 1));
    const before = await savedData();

    const rejected = await importAll(editKey, characters('more', 2));

    const after = await savedData();

    expect(rejected).toMatchObject({ code: 'invalid_input', field: 'characters' });
    expect(after, '거절한 요청의 일부가 저장됐다: 전부 되거나 전부 안 되어야 한다').toEqual(before);

    const accepted = await importAll(editKey, characters('more', 1));

    const saved = await loadCharacters(editKey);

    expect(accepted.status).toBe(200);
    expect(saved).toHaveLength(MAX_CHARACTERS);
  });

  test('248: 서로 다른 캐릭터를 동시에 옮겨도 최대 개수를 넘지 않는다', async () => {
    const editKey = await createTimer();

    const answers = await Promise.all(['a', 'b', 'c'].map((prefix) => importAll(editKey, characters(prefix, 10))));

    const saved = await loadCharacters(editKey);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 200, 400]);
    expect(saved).toHaveLength(20);
  });

  test('112, 248: 다른 유저의 타이머가 가득 차도 만들고 옮길 수 있다', async () => {
    const [full, other] = [await createTimer(), await createTimer()];
    await importAll(full, characters('char', MAX_CHARACTERS));
    const create = (editKey: string) => send('POST /timer/character/new', { editKey, body: newCharacter() });

    const fullAnswer = await create(full);
    const otherAnswer = await create(other);
    const imported = await importAll(other, characters('other', 1));

    expect(fullAnswer.field).toBe('characters');
    expect(otherAnswer.status, '모든 유저의 캐릭터를 합쳐서 셌다: 배포하면 아무도 저장할 수 없다').toBe(200);
    expect(imported.status).toBe(200);
  });

  test('이미 있는 캐릭터 뒤에 순서대로 붙이고, 빈 목록도 받는다', async () => {
    const editKey = await createTimer();
    for (const nickname of ['1', '2', '3']) await createCharacter(editKey, nickname);

    const empty = await importAll(editKey, []);

    expect(empty.content.timer.characters).toHaveLength(3);

    await importAll(editKey, characters('char', 2));

    const saved = await loadCharacters(editKey);

    expect(saved.map((character) => character.nickname)).toEqual(['1', '2', '3', 'char-1', 'char-2']);
  });

  test('154: 모양이 틀린 요청을 거절한다', async () => {
    const editKey = await createTimer();
    const before = await savedData();
    const [one] = characters('char', 1);
    const wrong = [
      undefined,
      'char1',
      [1],
      characters('char', MAX_CHARACTERS + 1),
      [one, one],
      [{ ...one, records: [] }],
      [{ ...one, records: undefined }],
      [{ ...one, nickname: ' ' }],
      [{ ...one, nickname: 3 }],
      [{ ...one, createRequestId: 'char1' }],
    ];
    for (const list of wrong) {
      const answer = await importAll(editKey, list);
      expect(answer.code, JSON.stringify(list)?.slice(0, 80)).toBe('invalid_input');
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });
});

import { describe, expect, test } from 'vitest';
import { bosses } from '../../../js/boss-list.js';
import { NOW, cooldownOf, createCharacter, createTimer, loadCharacters, newCharacter, runSql, savedData, send } from '../server';

describe('보스 기록 저장', () => {
  test('102, 107, 117: 새 캐릭터의 첫 격파를 서버 시각으로 저장한다', async () => {
    const editKey = await createTimer();
    const character = newCharacter('달빛궁수');
    const answer = await send('POST /timer/record', { editKey, body: { newCharacter: character, bossId: 'zakum' } });

    expect(answer.content, '응답의 시각이 서버 시각이 아니다: 시계가 틀린 기기의 시각이 저장되면 남은 시간이 틀린다').toEqual({
      characterId: expect.any(Number),
      clearedAt: NOW,
    });
    expect(await loadCharacters(editKey), '캐릭터와 첫 기록이 함께 저장되지 않았다: 둘은 같이 저장되어야 한다').toEqual([
      { id: answer.content.characterId, ...character, records: { zakum: NOW } },
    ]);
  });

  test('108: 같은 보스는 나중에 저장한 값이 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    const answer = await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum', clearedAt: NOW - 5000 } });

    expect(answer.content).toEqual({ characterId, clearedAt: NOW - 5000 });
    expect((await loadCharacters(editKey))[0]?.records).toEqual({ zakum: NOW - 5000 });
  });

  test('109: 서로 다른 보스와 캐릭터를 동시에 저장하면 모두 남는다', async () => {
    const editKey = await createTimer();
    const [first, second] = [await createCharacter(editKey), await createCharacter(editKey)];
    await Promise.all([
      send('POST /timer/record', { editKey, body: { characterId: first, bossId: 'zakum' } }),
      send('POST /timer/record', { editKey, body: { characterId: first, bossId: 'pianus' } }),
      send('POST /timer/record', { editKey, body: { characterId: second, bossId: 'zakum' } }),
    ]);

    const records = (await loadCharacters(editKey)).map((character) => character.records);
    expect(records, '기록이 사라졌다: 다른 기기에서 저장한 기록을 덮으면 안 된다').toEqual([{ zakum: NOW, pianus: NOW }, { zakum: NOW }]);
  });

  test('110: 초기화하면 그 기록만 지운다', async () => {
    const editKey = await createTimer();
    const [first, second] = [await createCharacter(editKey), await createCharacter(editKey)];
    for (const body of [{ characterId: first, bossId: 'zakum' }, { characterId: first, bossId: 'pianus' }, { characterId: second, bossId: 'zakum' }]) {
      await send('POST /timer/record', { editKey, body });
    }
    expect((await send('POST /timer/record/reset', { editKey, body: { characterId: first, bossId: 'zakum' } })).status).toBe(204);

    const records = (await loadCharacters(editKey)).map((character) => character.records);
    expect(records).toEqual([{ pianus: NOW }, { zakum: NOW }]);
  });

  test('155: 미래 시각과 쿨타임이 지난 시각은 거절하고, 경계 안쪽은 저장한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const cooldown = await cooldownOf('zakum');
    const save = (clearedAt: unknown) => send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum', clearedAt } });

    const before = await savedData();
    for (const clearedAt of [NOW + 1, NOW - cooldown, 0, -1, 1.5, String(NOW), null]) {
      expect(await save(clearedAt), `${clearedAt}을 받았다: 잘못된 시각이 저장되면 남은 시간이 틀린다`).toMatchObject({ code: 'invalid_input', field: 'clearedAt' });
    }
    expect(await savedData()).toEqual(before);
    for (const clearedAt of [NOW, NOW - cooldown + 1]) expect((await save(clearedAt)).content).toEqual({ characterId, clearedAt });
  });

  test('155: 이미 만든 캐릭터를 newCharacter로 보내도 쿨타임이 지난 시각은 거절한다', async () => {
    const editKey = await createTimer();
    const character = newCharacter();
    await send('POST /timer/record', { editKey, body: { newCharacter: character, bossId: 'pianus' } });
    const clearedAt = NOW - (await cooldownOf('zakum'));
    expect((await send('POST /timer/record', { editKey, body: { newCharacter: character, bossId: 'zakum', clearedAt } })).field).toBe('clearedAt');
    expect((await loadCharacters(editKey))[0]?.records).toEqual({ pianus: NOW });
  });

  test('129: 첫 기록이 거절되면 새 캐릭터도 남지 않는다', async () => {
    const editKey = await createTimer();
    const before = await savedData();
    const expired = NOW - (await cooldownOf('zakum'));
    const save = (body: object) => send('POST /timer/record', { editKey, body: { newCharacter: newCharacter(), ...body } });

    expect(await save({ bossId: 'zakum', clearedAt: expired })).toMatchObject({ code: 'invalid_input', field: 'clearedAt' });
    expect((await save({ bossId: 'nobody' })).code).toBe('boss_gone');
    expect(await savedData(), '기록 없는 캐릭터가 남았다: 유저가 저장한 적 없는 캐릭터가 생긴다').toEqual(before);
  });

  test('121: 같은 저장을 동시에 여러 번 보내도 중복되지 않는다', async () => {
    const editKey = await createTimer();
    const body = { newCharacter: newCharacter(), bossId: 'zakum' };
    const answers = await Promise.all([1, 2, 3].map(() => send('POST /timer/record', { editKey, body })));
    const [character, ...others] = await loadCharacters(editKey);

    expect(others, '캐릭터가 중복으로 생겼다: 응답을 못 받아 다시 보낸 저장은 같은 캐릭터여야 한다').toEqual([]);
    expect(answers.map((answer) => answer.content.characterId)).toEqual([character?.id, character?.id, character?.id]);

    const reset = { characterId: character?.id, bossId: 'zakum' };
    expect((await send('POST /timer/record/reset', { editKey, body: reset })).status).toBe(204);
    expect((await send('POST /timer/record/reset', { editKey, body: reset })).status).toBe(204);
  });

  test('135: 응답을 못 받은 캐릭터를 같은 ID로 다시 저장하면 그 캐릭터에 저장한다', async () => {
    const editKey = await createTimer();
    const character = newCharacter('처음 이름');
    await send('POST /timer/record', { editKey, body: { newCharacter: character, bossId: 'zakum' } });
    const [saved] = await loadCharacters(editKey);
    expect(saved?.createRequestId).toBe(character.createRequestId);

    await send('POST /timer/record', { editKey, body: { newCharacter: { ...character, nickname: '나중 이름' }, bossId: 'pianus' } });
    expect(await loadCharacters(editKey)).toEqual([{ ...saved, records: { zakum: NOW, pianus: NOW } }]);
  });
});

describe('보스 목록', () => {
  // 사이트를 서버에 연결해 js/boss-list.js를 지우면 이 테스트도 지운다.
  test('DB의 보스 목록이 지금 사이트와 같다', async () => {
    const { content } = await send('GET /timer');
    expect(content.bosses, '사이트와 서버의 보스가 다르다: migrations/에 파일을 더해 맞춘다. id가 다르면 기존 기록을 옮기지 못한다').toEqual(
      bosses.map(({ id, name, hours }) => ({ id, name, cooldownMinutes: hours * 60 })),
    );
  });

  test('153: 숨긴 보스는 보이지 않고, 저장을 거절하고, 기존 기록은 DB에 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");

    const { content } = await send('GET /timer', { editKey });
    expect(content.bosses.map((boss: { id: string }) => boss.id)).not.toContain('zakum');
    expect(content.timer.characters[0].records).toEqual({});
    expect((await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } })).code).toBe('boss_gone');
    expect((await savedData()).records, '숨긴 보스의 기록이 사라졌다: 보스를 다시 보이게 하면 기록도 돌아와야 한다').toHaveLength(1);
  });

  test('153: 숨긴 보스를 초기화해도 기록은 DB에 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");

    const before = await savedData();
    expect((await send('POST /timer/record/reset', { editKey, body: { characterId, bossId: 'zakum' } })).code).toBe('boss_gone');
    expect(await savedData(), '숨긴 보스의 기록이 지워졌다: 예전에 열어 둔 탭에서 초기화해도 남아야 한다').toEqual(before);
  });

  test('153: 숨긴 보스의 기록은 옮기지 않고, 없는 보스의 초기화는 거절한다', async () => {
    const editKey = await createTimer();
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");
    await send('POST /timer/import', { editKey, body: { characters: [{ ...newCharacter(), records: { zakum: NOW, pianus: NOW } }] } });
    expect((await savedData()).records).toMatchObject([{ boss_id: 'pianus' }]);

    const [character] = await loadCharacters(editKey);
    expect((await send('POST /timer/record/reset', { editKey, body: { characterId: character?.id, bossId: 'nobody' } })).code).toBe('boss_gone');
  });
});

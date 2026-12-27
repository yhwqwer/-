import { describe, expect, test } from 'vitest';
import { NOW, cooldownOf, createCharacter, createTimer, loadCharacters, newCharacter, runSql, savedData, send } from '../server';

describe('보스 기록 저장', () => {
  test('102, 107: 기록 버튼은 서버 시각으로 저장한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);

    const answer = await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });

    const [character] = await loadCharacters(editKey);

    expect(answer.content, '응답의 시각이 서버 시각이 아니다: 시계가 틀린 기기의 시각이 저장되면 남은 시간이 틀린다').toEqual({ characterId, entryNo: 1, clearedAt: NOW });
    expect(character?.records).toEqual({ zakum: NOW });
  });

  test('108: 같은 보스는 나중에 저장한 값이 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });

    const answer = await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum', clearedAt: NOW - 5000 } });

    const [character] = await loadCharacters(editKey);

    expect(answer.content).toEqual({ characterId, entryNo: 1, clearedAt: NOW - 5000 });
    expect(character?.records).toEqual({ zakum: NOW - 5000 });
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

    const resetAnswer = await send('POST /timer/record/reset', { editKey, body: { characterId: first, bossId: 'zakum' } });

    const records = (await loadCharacters(editKey)).map((character) => character.records);

    expect(resetAnswer.status).toBe(204);
    expect(records).toEqual([{ pianus: NOW }, { zakum: NOW }]);
  });

  test('155: 미래 시각과 쿨타임이 지난 시각은 거절하고, 경계 안쪽은 저장한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const cooldown = await cooldownOf('zakum');
    const save = (clearedAt: unknown) => send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum', clearedAt } });

    const before = await savedData();
    for (const clearedAt of [NOW + 1, NOW - cooldown, 0, -1, 1.5, String(NOW), null]) {
      const answer = await save(clearedAt);
      expect(answer, `${clearedAt}을 받았다: 잘못된 시각이 저장되면 남은 시간이 틀린다`).toMatchObject({ code: 'invalid_input', field: 'clearedAt' });
    }

    const after = await savedData();

    expect(after).toEqual(before);

    for (const clearedAt of [NOW, NOW - cooldown + 1]) {
      const answer = await save(clearedAt);
      expect(answer.content).toEqual({ characterId, entryNo: 1, clearedAt });
    }
  });

  test('121: 같은 기록을 여러 번 저장하거나 초기화해도 결과가 같다', async () => {
    const editKey = await createTimer();
    const body = { characterId: await createCharacter(editKey), bossId: 'zakum' };

    const answers = await Promise.all([1, 2, 3].map(() => send('POST /timer/record', { editKey, body })));

    const { records } = await savedData();

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(records).toHaveLength(1);

    for (const _ of [1, 2]) {
      const answer = await send('POST /timer/record/reset', { editKey, body });
      expect(answer.status).toBe(204);
    }

    const { records: recordsAfterReset } = await savedData();

    expect(recordsAfterReset).toEqual([]);
  });
});

describe('보스 목록', () => {
  // 서버를 쓰기 전의 사이트가 유저의 브라우저에 쓰던 보스 id. 바꾸지 않는다.
  const OLD_BOSS_IDS = [
    'papulatus', 'pianus', 'crimsonwood', 'spookyworld', 'zakum', 'bergamot', 'dunas', 'nibelung', 'masu',
    'bluemushmom', 'toadboss',
  ];  // 예전 펫 카드(pet1~3, premiumpet1~3)는 펫 칸으로 옮긴다 (기간제 아이템 801, 814)

  test('141: 지금까지 쓰던 보스의 id가 모두 DB에 있다', async () => {
    const { content } = await send('GET /timer');

    expect(content.bosses.map((boss: { id: string }) => boss.id), 'id가 다르다: 그 보스의 기존 기록을 서버로 옮기지 못한다').toEqual(
      expect.arrayContaining(OLD_BOSS_IDS),
    );
  });

  test('153: 숨긴 보스는 보이지 않고, 저장을 거절하고, 기존 기록은 DB에 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");

    const { content } = await send('GET /timer', { editKey });

    const recorded = await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });

    const { records } = await savedData();

    expect(content.bosses.map((boss: { id: string }) => boss.id)).not.toContain('zakum');
    expect(content.timer.characters[0].records).toEqual({});
    expect(recorded.code).toBe('boss_gone');
    expect(records, '숨긴 보스의 기록이 사라졌다: 보스를 다시 보이게 하면 기록도 돌아와야 한다').toHaveLength(1);
  });

  test('153: 숨긴 보스를 초기화해도 기록은 DB에 남는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");

    const before = await savedData();

    const resetAnswer = await send('POST /timer/record/reset', { editKey, body: { characterId, bossId: 'zakum' } });

    const after = await savedData();

    expect(resetAnswer.code).toBe('boss_gone');
    expect(after, '숨긴 보스의 기록이 지워졌다: 예전에 열어 둔 탭에서 초기화해도 남아야 한다').toEqual(before);
  });

  test('153: 숨긴 보스의 기록은 옮기지 않고, 없는 보스의 초기화는 거절한다', async () => {
    const editKey = await createTimer();
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");

    await send('POST /timer/import', { editKey, body: { characters: [{ ...newCharacter(), records: { zakum: NOW, pianus: NOW } }] } });

    const { records } = await savedData();

    expect(records).toMatchObject([{ boss_id: 'pianus' }]);

    const [character] = await loadCharacters(editKey);

    const resetAnswer = await send('POST /timer/record/reset', { editKey, body: { characterId: character?.id, bossId: 'nobody' } });

    expect(resetAnswer.code).toBe('boss_gone');
  });
});

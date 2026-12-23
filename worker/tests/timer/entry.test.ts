// 입장마다 따로 도는 보스와 보스 목록의 새 값. 시나리오 번호는 docs/보스-기록-개선/boss-record-test-scenarios.md에 있다.

import { applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import { NOW, cooldownOf, createCharacter, createTimer, loadCharacters, newCharacter, runSql, savedData, send } from '../server';

const record = (editKey: string, body: object) => send('POST /timer/record', { editKey, body });
const resetRecord = (editKey: string, body: object) => send('POST /timer/record/reset', { editKey, body });
type RecordRow = { entry_no: number; cleared_at: number };
const recordRows = async () => (await savedData()).records as RecordRow[];

async function timerWithCharacter() {
  const editKey = await createTimer();
  return { editKey, characterId: await createCharacter(editKey) };
}

describe('입장 기록', () => {
  test('601: 첫 번째와 두 번째 입장 기록이 따로 남는다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const first = await record(editKey, { characterId, bossId: 'zakum', entryNo: 1, clearedAt: NOW - 2000 });
    const second = await record(editKey, { characterId, bossId: 'zakum', entryNo: 2 });

    const [character] = await loadCharacters(editKey);

    expect(first.content).toEqual({ characterId, entryNo: 1, clearedAt: NOW - 2000 });
    expect(second.content).toEqual({ characterId, entryNo: 2, clearedAt: NOW });
    expect(character?.records, '두 번째 입장을 기록했더니 첫 번째가 바뀌었다: 입장마다 따로 기록해야 한다').toEqual({ zakum: NOW - 2000 });
    expect(character?.extraRecords).toEqual({ zakum: { 2: NOW } });
  });

  test('602: 서로 다른 입장 기록을 함께 저장하면 둘 다 남고, 같은 입장 기록은 하나만 남는다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await Promise.all([
      record(editKey, { characterId, bossId: 'zakum', entryNo: 1, clearedAt: NOW }),
      record(editKey, { characterId, bossId: 'zakum', entryNo: 2, clearedAt: NOW - 1000 }),
      record(editKey, { characterId, bossId: 'zakum', entryNo: 1, clearedAt: NOW - 2000 }),
    ]);

    const rows = await recordRows();

    expect(rows.map((row) => row.entry_no), '입장 기록이 사라지거나 늘었다: 다른 기기에서 저장한 입장 기록을 덮으면 안 된다').toEqual([1, 2]);
    expect(rows[1]).toMatchObject({ entry_no: 2, cleared_at: NOW - 1000 });
    expect([NOW, NOW - 2000]).toContain(rows[0]?.cleared_at);
  });

  test('121: 같은 입장 기록을 여러 번 보내도 입장이 늘지 않는다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const body = { characterId, bossId: 'zakum', entryNo: 1 };

    await Promise.all([1, 2, 3].map(() => record(editKey, body)));

    const rows = await recordRows();

    expect(rows, '같은 저장이 입장 두 번으로 세어졌다').toHaveLength(1);
  });

  test('603: 몇 번째 입장인지 보내지 않으면 첫 번째에 저장하고, 초기화는 모두 지운다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await record(editKey, { characterId, bossId: 'zakum', entryNo: 2 });
    await record(editKey, { characterId, bossId: 'pianus' });

    const withoutEntryNo = await record(editKey, { characterId, bossId: 'zakum', clearedAt: NOW - 3000 });
    const resetAll = await resetRecord(editKey, { characterId, bossId: 'zakum' });

    const [character] = await loadCharacters(editKey);

    expect(withoutEntryNo.content).toEqual({ characterId, entryNo: 1, clearedAt: NOW - 3000 });
    expect(resetAll.status).toBe(204);
    expect(character?.records, '모두 초기화가 다른 보스의 기록까지 지웠다').toEqual({ pianus: NOW });
    expect(character?.extraRecords).toEqual({});
  });

  test('110: 입장 하나만 초기화하면 다른 입장 기록은 그대로다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await record(editKey, { characterId, bossId: 'zakum', entryNo: 1, clearedAt: NOW - 2000 });
    await record(editKey, { characterId, bossId: 'zakum', entryNo: 2 });

    const resetFirst = await resetRecord(editKey, { characterId, bossId: 'zakum', entryNo: 1 });

    const [character] = await loadCharacters(editKey);

    expect(resetFirst.status).toBe(204);
    expect(character?.records).toEqual({});
    expect(character?.extraRecords, '첫 번째 입장을 지웠더니 두 번째도 지워졌다').toEqual({ zakum: { 2: NOW } });
  });

  test('604: 둘 수 없는 입장 번호는 거절한다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const before = await savedData();
    for (const entryNo of [0, -1, 1.5, '2', null, 3]) {
      const answer = await record(editKey, { characterId, bossId: 'zakum', entryNo });
      expect(answer, `입장 번호 ${entryNo}을 받았다: 없는 입장에 기록이 생긴다`).toMatchObject({ code: 'invalid_input', field: 'entryNo' });
    }
    for (const entryNo of [2, 3]) {
      const recorded = await record(editKey, { characterId, bossId: 'horntail', entryNo });
      const resetOne = await resetRecord(editKey, { characterId, bossId: 'horntail', entryNo });
      expect(recorded, '입장 기록이 하나인 보스에 두 번째 입장 기록을 받았다').toMatchObject({ code: 'invalid_input', field: 'entryNo' });
      expect(resetOne).toMatchObject({ code: 'invalid_input', field: 'entryNo' });
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });

  test('155: 두 번째 입장 기록도 미래 시각과 쿨타임이 지난 시각은 거절한다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const cooldown = await cooldownOf('zakum');
    for (const clearedAt of [NOW + 1, NOW - cooldown]) {
      const answer = await record(editKey, { characterId, bossId: 'zakum', entryNo: 2, clearedAt });
      expect(answer).toMatchObject({ code: 'invalid_input', field: 'clearedAt' });
    }

    const rows = await recordRows();

    expect(rows).toEqual([]);
  });

  test('605: 입장 기록 수를 줄이면 넘치는 기록은 숨기기만 하고, 다시 늘리면 보인다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await record(editKey, { characterId, bossId: 'zakum', entryNo: 1, clearedAt: NOW - 2000 });
    await record(editKey, { characterId, bossId: 'zakum', entryNo: 2 });

    await runSql("UPDATE bosses SET entry_slots = 1 WHERE id = 'zakum'");

    const [whileHidden] = await loadCharacters(editKey);
    const before = await recordRows();

    const recordSecond = await record(editKey, { characterId, bossId: 'zakum', entryNo: 2 });
    const resetSecond = await resetRecord(editKey, { characterId, bossId: 'zakum', entryNo: 2 });
    const resetAll = await resetRecord(editKey, { characterId, bossId: 'zakum' });

    const after = await recordRows();

    expect(whileHidden?.extraRecords, '숨겨야 할 입장 기록이 보인다').toEqual({});
    expect(recordSecond).toMatchObject({ code: 'invalid_input', field: 'entryNo' });
    expect(resetSecond).toMatchObject({ code: 'invalid_input', field: 'entryNo' });
    expect(resetAll.status).toBe(204);
    expect(after, '숨긴 입장 기록이 지워졌다: 입장 기록 수를 다시 늘리면 돌아와야 한다').toEqual(
      before.filter((row) => row.entry_no === 2),
    );

    await runSql("UPDATE bosses SET entry_slots = 2 WHERE id = 'zakum'");

    const [shownAgain] = await loadCharacters(editKey);

    expect(shownAgain?.extraRecords).toEqual({ zakum: { 2: NOW } });
  });

  test('608: 예전 사이트의 기록은 첫 번째 입장 기록으로 옮긴다', async () => {
    const editKey = await createTimer();
    const records = { zakum: NOW - 1000, crimsonwood: NOW - 2000 };
    await send('POST /timer/import', { editKey, body: { characters: [{ ...newCharacter(), records, extraRecords: { zakum: { 2: NOW } } }] } });

    const [character] = await loadCharacters(editKey);

    expect(character?.records).toEqual(records);
    expect(character?.extraRecords, '예전 사이트에는 두 번째 입장 기록이 없다').toEqual({});
  });
});

describe('보스 목록의 새 값', () => {
  test('607: 따로 정한 보스만 기록 버튼 문구와 시각 이름이 있다', async () => {
    const { content } = await send('GET /timer');
    type Boss = { id: string; entrySlots: number; buttonText: string | null; timeLabel: string | null };
    const bosses = new Map((content.bosses as Boss[]).map((boss) => [boss.id, boss]));

    expect(bosses.get('pianus')).toMatchObject({ buttonText: '⚔️ 피아누스의 비늘 수령 완료', timeLabel: '수령 시각' });
    expect(bosses.get('bluemushmom')).toMatchObject({ buttonText: '⚔️ 퀘스트 보상 수령 완료', timeLabel: '수령 시각' });
    expect(bosses.get('crackpiece')).toMatchObject({ buttonText: '⚔️ 조각 수령 완료', timeLabel: '수령 시각' });
    const others = [...bosses.values()].filter(({ id }) => !['pianus', 'bluemushmom', 'crackpiece'].includes(id));
    expect(others.length).toBeGreaterThan(0);
    for (const boss of others) expect(boss, `${boss.id}: 기본 문구를 써야 한다`).toMatchObject({ buttonText: null, timeLabel: null });
  });

  test('609: 지금 보스는 모두 사이트에 있는 그림을 쓰고, 같은 그림을 쓸 보스만 같은 그림을 쓴다', async () => {
    const { content } = await send('GET /timer');
    type Boss = { id: string; name: string; image: string | null };
    const bosses = new Map((content.bosses as Boss[]).map((boss) => [boss.id, boss]));
    const imageOf = (id: string) => bosses.get(id)?.image;
    const now = ['crackpiece', 'papulatus', 'pianus', 'crimsonwood', 'spookyworld', 'zakum', 'chaoszakum', 'horntail', 'bergamot', 'dunas', 'nibelung',
      'masu', 'bluemushmom', 'toadboss'];

    for (const id of now) expect(imageOf(id), `${id}에 그림이 없다`).toEqual(expect.any(String));
    // 그림 없이 데이터로 더한 보스는 이모지를 보여준다 (B-15). 그림 이름이 있으면 사이트가 쓸 수 있는 이름이고 파일이 있어야 한다.
    for (const { id, image } of bosses.values()) {
      if (image === null) continue;
      expect(image, `${id}: 사이트는 이 그림 이름을 쓰지 않는다`).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(env.SITE_BOSS_IMAGES, `${id}의 그림 파일이 사이트에 없다`).toContain(`${image}.png`);
    }
    expect(imageOf('chaoszakum'), '카오스자쿰은 일반자쿰과 구분되는 그림이어야 한다').not.toBe(imageOf('zakum'));
    expect(bosses.get('masu')?.name).toBe('이름없는마수 👹');
  });

  test('610: 차원 균열의 조각은 보스 목록 맨 앞에 있고, 하루에 한 번 받는다', async () => {
    const { content } = await send('GET /timer');

    expect(content.bosses[0]).toMatchObject({ id: 'crackpiece', name: '차원 균열의 조각 🌀', cooldownMinutes: 1440, entrySlots: 1, image: 'crackpiece' });
  });

  test('606: 마이그레이션 뒤에도 기록이 그대로이고, 새 보스가 제자리에 있다', async () => {
    // 이번 마이그레이션 전의 DB에 기록을 넣어 두고, 나머지를 적용한다.
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.filter(({ name }) => name < '0005'));
    await runSql("INSERT INTO timers (id, edit_key, created_at) VALUES (1, 'key', 1)");
    await runSql("INSERT INTO characters (id, timer_id, create_request_id, nickname, sort_order) VALUES (1, 1, 'a', '가', 1), (2, 1, 'b', '나', 2)");
    await runSql(`INSERT INTO boss_records (character_id, boss_id, cleared_at) VALUES (1, 'zakum', ${NOW}), (1, 'crimsonwood', ${NOW - 1}), (2, 'pianus', ${NOW - 2})`);

    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

    const rows = await recordRows();
    const { content } = await send('GET /timer');

    expect(rows, '마이그레이션에서 기록이 바뀌었다: 기존 기록은 모두 첫 번째 입장 기록이어야 한다').toEqual([
      { character_id: 1, boss_id: 'crimsonwood', entry_no: 1, cleared_at: NOW - 1 },
      { character_id: 1, boss_id: 'zakum', entry_no: 1, cleared_at: NOW },
      { character_id: 2, boss_id: 'pianus', entry_no: 1, cleared_at: NOW - 2 },
    ]);
    const ids: string[] = content.bosses.map((boss: { id: string }) => boss.id);
    expect(ids.slice(ids.indexOf('zakum'), ids.indexOf('zakum') + 3)).toEqual(['zakum', 'chaoszakum', 'horntail']);
    const twoEntries = content.bosses.filter((boss: { entrySlots: number }) => boss.entrySlots === 2).map((boss: { id: string }) => boss.id);
    expect(twoEntries.sort()).toEqual(['chaoszakum', 'crimsonwood', 'zakum']);
    expect(content.bosses.find((boss: { id: string }) => boss.id === 'chaoszakum').cooldownMinutes).toBe(7 * 24 * 60);
    expect(content.bosses.find((boss: { id: string }) => boss.id === 'horntail').cooldownMinutes).toBe(24 * 60);
  });
});

// 기간제 아이템. 시나리오 번호는 docs/기간제-아이템/expiring-items-test-scenarios.md에 있다.

import { applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import { MAX_NICKNAME_LENGTH } from '../../../js/timer-rules.js';
import { MINUTE, NOW, createCharacter, createTimer, loadCharacters, logIn, newCharacter, runSql, savedData, send } from '../server';

const DAY = 24 * 60 * MINUTE;
type Owner = string | { token: string };
const keyOf = (owner: Owner) => (typeof owner === 'string' ? { editKey: owner } : { token: owner.token });

const use = (owner: Owner, body: object) => send('POST /timer/item/use', { ...keyOf(owner), body });
const resetItem = (owner: Owner, body: object) => send('POST /timer/item/reset', { ...keyOf(owner), body });
const nameSlot = (owner: Owner, body: object) => send('POST /timer/item/name', { ...keyOf(owner), body });
const hide = (owner: Owner, body: object) => send('POST /timer/hidden', { ...keyOf(owner), body });
const hiddenItemsOf = async (owner: Owner, index = 0) => (await loadCharacters(owner))[index]?.hiddenItems;
const slotsOf = async (owner: Owner, index = 0) => (await loadCharacters(owner))[index]?.itemSlots;

async function timerWithCharacter() {
  const editKey = await createTimer();
  return { editKey, characterId: await createCharacter(editKey) };
}

type Item = { id: string; slots: number; namedSlots: boolean; image: string | null; options: { id: string; durationMinutes: number; image: string | null }[] };
const itemsOf = async () => (await send('GET /timer')).content.items as Item[];

describe('기존 기록 옮기기', () => {
  test('801: 예전 펫 카드의 기록은 펫 칸으로 옮기고, 같은 번호에 둘 다 있으면 나중에 쓴 쪽이 남는다', async () => {
    // 이번 마이그레이션 전의 DB에 기록을 넣어 두고, 나머지를 적용한다.
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.filter(({ name }) => name < '0008'));
    const editKey = crypto.randomUUID();
    await runSql(`INSERT INTO timers (id, edit_key, created_at) VALUES (1, '${editKey}', 1)`);
    await runSql("INSERT INTO characters (id, timer_id, create_request_id, nickname, sort_order) VALUES (1, 1, 'a', '가', 1), (2, 1, 'b', '나', 2)");
    await runSql(`INSERT INTO boss_records (character_id, boss_id, entry_no, cleared_at) VALUES
      (1, 'pet1', 1, ${NOW - 5 * DAY}), (1, 'premiumpet1', 1, ${NOW - 2 * DAY}),
      (1, 'pet2', 1, ${NOW - 3 * DAY}), (1, 'premiumpet3', 1, ${NOW - 4 * DAY}),
      (2, 'pet1', 1, ${NOW - DAY}), (2, 'premiumpet1', 1, ${NOW - 6 * DAY}), (2, 'zakum', 1, ${NOW}),
      (2, 'pet2', 1, ${NOW - DAY}), (2, 'premiumpet2', 1, ${NOW - DAY}), (2, 'pet3', 2, ${NOW})`);
    const recordRows = async () => (await env.DB.prepare('SELECT * FROM boss_records ORDER BY character_id, boss_id').all()).results;
    const recordsBefore = await recordRows();

    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

    const [first, second] = await loadCharacters(editKey);
    const { content } = await send('GET /timer');
    const recordsAfter = await recordRows();

    expect(first?.itemSlots, '예전 펫 기록을 잃었다').toEqual({
      pet: {
        1: { name: null, optionId: 'premium-water', usedAt: NOW - 2 * DAY },
        2: { name: null, optionId: 'water', usedAt: NOW - 3 * DAY },
        3: { name: null, optionId: 'premium-water', usedAt: NOW - 4 * DAY },
      },
    });
    expect(second?.itemSlots, '다른 캐릭터의 기록과 섞였거나, 두 번째 입장 기록을 옮겼다').toEqual({
      pet: {
        1: { name: null, optionId: 'water', usedAt: NOW - DAY },
        2: { name: null, optionId: 'premium-water', usedAt: NOW - DAY }, // 시각까지 같으면 프리미엄
      },
    });
    expect(second?.records).toEqual({ zakum: NOW });
    expect(content.bosses.map((boss: { id: string }) => boss.id).filter((id: string) => id.includes('pet')), '펫 카드가 보스 목록에 남았다').toEqual([]);
    expect(recordsAfter, '예전 기록 행은 지우지 않는다').toEqual(recordsBefore);
  });
});

describe('아이템 칸 목록', () => {
  test('처음 넣는 아이템: 펫은 세 자리에 이름을 붙이고, 반지는 30일과 90일, 펜던트는 30일만 있다', async () => {
    const items = new Map((await itemsOf()).map((item) => [item.id, item]));
    expect(items.get('pet')).toMatchObject({ slots: 3, namedSlots: true, options: [{ id: 'water', durationMinutes: 30 * 24 * 60 }, { id: 'premium-water', durationMinutes: 90 * 24 * 60 }] });
    expect(items.get('msw-ring')).toMatchObject({ slots: 1, namedSlots: false, options: [{ durationMinutes: 30 * 24 * 60 }, { durationMinutes: 90 * 24 * 60 }] });
    expect(items.get('pendant-slot')).toMatchObject({ slots: 1, namedSlots: false, options: [{ durationMinutes: 30 * 24 * 60 }] });
  });

  test('아이템과 선택지의 그림은 모두 사이트에 있다', async () => {
    for (const item of await itemsOf()) {
      for (const image of [item.image, ...item.options.map((option) => option.image)]) {
        if (image === null) continue;
        expect(image, `${item.id}: 사이트는 이 그림 이름을 쓰지 않는다`).toMatch(/^[a-z0-9-]{1,40}$/);
        expect(env.SITE_ITEM_IMAGES, `${item.id}의 그림 ${image}.png가 사이트에 없다`).toContain(`${image}.png`);
      }
    }
  });

  test('802: 사용 중인 칸과 선택지만 순서대로 오고, 기록이나 이름이 있는 자리만 온다', async () => {
    await runSql("INSERT INTO items (id, name, slots, sort_order, is_active) VALUES ('old', '옛 아이템', 1, 5, 0), ('empty', '선택지 없음', 1, 6, 1)");
    await runSql("INSERT INTO item_options (item_id, id, name, duration_minutes, sort_order) VALUES ('old', '30d', '30일권', 43200, 1)");
    await runSql("INSERT INTO item_options (item_id, id, name, duration_minutes, sort_order, is_active) VALUES ('empty', '30d', '30일권', 43200, 1, 0), ('pet', 'gone', '옛 물', 100, 3, 0)");

    const items = await itemsOf();

    expect(items.map((item) => item.id), '쓸 수 없는 칸이 왔다').toEqual(['pet', 'msw-ring', 'pendant-slot']);
    expect(items[0]?.options.map((option) => option.id), '쓸 수 없는 선택지가 왔다').toEqual(['water', 'premium-water']);

    const { editKey, characterId } = await timerWithCharacter();

    const emptySlots = await slotsOf(editKey);

    expect(emptySlots).toEqual({});

    await use(editKey, { characterId, itemId: 'pet', slotNo: 2, optionId: 'water' });

    const slots = await slotsOf(editKey);

    expect(slots).toEqual({ pet: { 2: { name: null, optionId: 'water', usedAt: NOW } } });
  });
});

describe('사용 기록', () => {
  test('803: 자리마다 따로 남고, 같은 자리는 덮어쓰고, 이름은 그대로다', async () => {
    const { editKey, characterId } = await timerWithCharacter();

    const first = await use(editKey, { characterId, itemId: 'pet', slotNo: 1, optionId: 'water', usedAt: NOW - DAY });

    expect(first.content).toEqual({ characterId, itemId: 'pet', slotNo: 1, optionId: 'water', usedAt: NOW - DAY });

    await use(editKey, { characterId, itemId: 'pet', slotNo: 2, optionId: 'premium-water' });
    await nameSlot(editKey, { characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' });
    await use(editKey, { characterId, itemId: 'pet', slotNo: 1, optionId: 'premium-water' });
    await use(editKey, { characterId, itemId: 'msw-ring', slotNo: 1, optionId: '90d' });

    const slots = await slotsOf(editKey);

    expect(slots).toEqual({
      pet: {
        1: { name: '흰둥이', optionId: 'premium-water', usedAt: NOW },
        2: { name: null, optionId: 'premium-water', usedAt: NOW },
      },
      'msw-ring': { 1: { name: null, optionId: '90d', usedAt: NOW } },
    });
  });

  test('804: 미래 시각과 이미 끝났을 시각은 거절하고, 끝나기 전인 시각은 저장한다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const body = { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' };
    const before = await savedData();
    for (const usedAt of [NOW + 1, NOW - 30 * DAY, NOW - 40 * DAY, 'abc', -1]) {
      const answer = await use(editKey, { ...body, usedAt });
      expect(answer, `${usedAt}`).toMatchObject({ code: 'invalid_input', field: 'usedAt' });
    }

    const after = await savedData();

    expect(after).toEqual(before);

    const lastMinute = NOW - 30 * DAY + MINUTE;

    const accepted = await use(editKey, { ...body, usedAt: lastMinute });
    const longer = await use(editKey, { ...body, optionId: 'premium-water', usedAt: NOW - 40 * DAY });

    expect(accepted.content.usedAt).toBe(lastMinute);
    expect(longer.status, '90일권은 40일 전에 썼어도 아직 끝나지 않았다').toBe(200);
  });

  test('805: 없거나 사용하지 않는 칸과 선택지, 다른 칸의 선택지, 없는 자리는 거절한다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await runSql("INSERT INTO items (id, name, slots, sort_order, is_active) VALUES ('old', '옛 아이템', 1, 5, 0)");
    await runSql("INSERT INTO item_options (item_id, id, name, duration_minutes, sort_order) VALUES ('old', '30d', '30일권', 43200, 1)");
    await runSql("INSERT INTO item_options (item_id, id, name, duration_minutes, sort_order, is_active) VALUES ('pet', 'gone', '옛 물', 43200, 3, 0)");
    const before = await savedData();
    const body = { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' };

    for (const wrong of [{ itemId: 'nothing' }, { itemId: 'old', optionId: '30d' }, { optionId: 'gone' }, { optionId: '30d' }, { optionId: 'nothing' }]) {
      const answer = await use(editKey, { ...body, ...wrong });
      expect(answer.code, JSON.stringify(wrong)).toBe('item_gone');
    }
    for (const slotNo of [0, 4, 'abc', 1.5]) {
      const answer = await use(editKey, { ...body, slotNo });
      expect(answer, `${slotNo}`).toMatchObject({ code: 'invalid_input', field: 'slotNo' });
    }

    const wrongSlot = await use(editKey, { ...body, itemId: 'msw-ring', slotNo: 2, optionId: '30d' });

    const after = await savedData();

    expect(wrongSlot).toMatchObject({ code: 'invalid_input', field: 'slotNo' });
    expect(after).toEqual(before);
  });

  test('810: 기간을 바꾸면 바뀐 기간이 오고, 사용하지 않게 해도 기록과 이름은 남아서 다시 쓰면 보인다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await use(editKey, { characterId, itemId: 'msw-ring', slotNo: 1, optionId: '30d' });
    await use(editKey, { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' });
    await nameSlot(editKey, { characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' });

    await runSql("UPDATE item_options SET duration_minutes = 100 WHERE item_id = 'msw-ring' AND id = '30d'");

    const items = await itemsOf();

    expect(items.find((item) => item.id === 'msw-ring')?.options[0]?.durationMinutes).toBe(100);

    const slots = await slotsOf(editKey);
    await runSql("UPDATE items SET is_active = 0 WHERE id = 'pet'");
    await runSql("UPDATE item_options SET is_active = 0 WHERE item_id = 'msw-ring'");

    const activeItems = await itemsOf();
    const renamed = await nameSlot(editKey, { characterId, itemId: 'pet', slotNo: 1, name: '바꿈' });

    expect(activeItems.map((item) => item.id)).toEqual(['pendant-slot']);
    expect(renamed.code).toBe('item_gone');

    await runSql("UPDATE items SET is_active = 1 WHERE id = 'pet'");
    await runSql("UPDATE item_options SET is_active = 1 WHERE item_id = 'msw-ring'");

    const slotsAgain = await slotsOf(editKey);

    expect(slotsAgain, '다시 쓰게 했더니 기록이나 이름이 사라졌다').toEqual(slots);
  });
});

describe('기록 지우기와 이름', () => {
  test('807: 기록을 지우면 이름만 남고, 이름이 없으면 자리가 빠진다. 지울 것이 없어도 성공이다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await use(editKey, { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' });
    await use(editKey, { characterId, itemId: 'pet', slotNo: 2, optionId: 'water' });
    await nameSlot(editKey, { characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' });

    for (const slotNo of [1, 2, 2, 3]) {
      const answer = await resetItem(editKey, { characterId, itemId: 'pet', slotNo });
      expect(answer.status).toBe(204);
    }

    const slots = await slotsOf(editKey);

    expect(slots).toEqual({ pet: { 1: { name: '흰둥이', optionId: null, usedAt: null } } });

    await runSql("UPDATE items SET is_active = 0 WHERE id = 'msw-ring'");

    const resetInactive = await resetItem(editKey, { characterId, itemId: 'msw-ring', slotNo: 1 });
    const resetUnknown = await resetItem(editKey, { characterId, itemId: 'nothing', slotNo: 9 });

    expect(resetInactive.status, '사용하지 않는 칸도 지우기는 성공이다').toBe(204);
    expect(resetUnknown.status).toBe(204);
  });

  test('808: 이름은 공백을 빼고 저장하고, 빈 이름은 지우고, 긴 이름과 이름이 없는 칸은 거절한다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const pet = (slotNo: number, name: unknown) => nameSlot(editKey, { characterId, itemId: 'pet', slotNo, name });

    const named = await pet(1, '  흰둥이 ');
    const longest = await pet(2, '🐶'.repeat(MAX_NICKNAME_LENGTH));

    expect(named.content).toEqual({ characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' });
    expect(longest.status).toBe(200);

    await use(editKey, { characterId, itemId: 'pet', slotNo: 2, optionId: 'water' });
    const before = await savedData();
    for (const name of ['🐶'.repeat(MAX_NICKNAME_LENGTH + 1), 3, null]) {
      const answer = await pet(1, name);
      expect(answer, `${name}`).toMatchObject({ code: 'invalid_input', field: 'name' });
    }

    const wrongItem = await nameSlot(editKey, { characterId, itemId: 'msw-ring', slotNo: 1, name: '반지' });
    const wrongSlot = await pet(4, '넷째');
    const unknownItem = await nameSlot(editKey, { characterId, itemId: 'nothing', slotNo: 1, name: '가' });

    const after = await savedData();

    expect(wrongItem).toMatchObject({ code: 'invalid_input', field: 'itemId' });
    expect(wrongSlot).toMatchObject({ code: 'invalid_input', field: 'slotNo' });
    expect(unknownItem.code).toBe('item_gone');
    expect(after).toEqual(before);

    const cleared = await pet(1, '  ');
    const clearedSecond = await pet(2, '');
    const clearedThird = await pet(3, '');

    const slots = await slotsOf(editKey);

    expect(cleared.content).toEqual({ characterId, itemId: 'pet', slotNo: 1, name: null });
    expect(clearedSecond.status).toBe(200);
    expect(clearedThird.status, '이름이 없는 자리의 이름을 지워도 성공이다').toBe(200);
    expect(slots, '기록도 이름도 없는 자리가 남았거나, 이름을 지웠더니 기록이 사라졌다').toEqual({
      pet: { 2: { name: null, optionId: 'water', usedAt: NOW } },
    });
  });

  test('809: 같은 자리에 한쪽은 기록하고 다른 쪽은 이름을 바꿔도 둘 다 남는다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    const slot = { characterId, itemId: 'pet', slotNo: 1 };

    await Promise.all([use(editKey, { ...slot, optionId: 'water' }), nameSlot(editKey, { ...slot, name: '흰둥이' })]);

    const slots = await slotsOf(editKey);

    expect(slots).toEqual({ pet: { 1: { name: '흰둥이', optionId: 'water', usedAt: NOW } } });

    await Promise.all([resetItem(editKey, slot), nameSlot(editKey, { ...slot, name: '까망이' })]);

    const slotsAfterReset = await slotsOf(editKey);

    expect(slotsAfterReset, '기록을 지우는 사이에 바꾼 이름이 사라졌다').toEqual({ pet: { 1: { name: '까망이', optionId: null, usedAt: null } } });
  });
});

describe('아이템 칸 가리기', () => {
  test('811: 아이템 칸을 가리고 다시 보이게 한다. 같은 요청을 두 번 보내도 결과가 같다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await createCharacter(editKey, '별빛법사');
    await use(editKey, { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' });
    for (let i = 0; i < 2; i += 1) {
      const answer = await hide(editKey, { characterId, itemId: 'pet', hidden: true });
      expect(answer.content).toEqual({ characterId, itemId: 'pet', hidden: true });
    }
    await hide(editKey, { characterId, itemId: 'msw-ring', hidden: true });

    const hiddenItems = await hiddenItemsOf(editKey);
    const otherHiddenItems = await hiddenItemsOf(editKey, 1);
    const slots = await slotsOf(editKey);

    expect(hiddenItems?.toSorted()).toEqual(['msw-ring', 'pet']);
    expect(otherHiddenItems, '한 캐릭터에서 가렸는데 다른 캐릭터에도 가려졌다').toEqual([]);
    expect(slots?.pet?.[1]?.optionId, '가렸더니 기록이 사라졌다').toBe('water');

    for (let i = 0; i < 2; i += 1) {
      const answer = await hide(editKey, { characterId, itemId: 'pet', hidden: false });
      expect(answer.content).toEqual({ characterId, itemId: 'pet', hidden: false });
    }

    const hiddenItemsAfter = await hiddenItemsOf(editKey);
    const [character] = await loadCharacters(editKey);

    expect(hiddenItemsAfter).toEqual(['msw-ring']);
    expect(character?.hiddenBosses, '아이템 칸을 가렸는데 보스가 가려졌다').toEqual([]);
  });

  test('811: 보스와 아이템 칸 중 정확히 하나만 보내야 하고, 사용하지 않는 칸은 가릴 수 없다', async () => {
    const { editKey, characterId } = await timerWithCharacter();
    await hide(editKey, { characterId, itemId: 'pendant-slot', hidden: true });
    await runSql("UPDATE items SET is_active = 0 WHERE id IN ('msw-ring', 'pendant-slot')");
    const before = await savedData();
    for (const target of [{ bossId: 'zakum', itemId: 'pet' }, {}]) {
      const answer = await hide(editKey, { characterId, ...target, hidden: true });
      expect(answer, JSON.stringify(target)).toMatchObject({ code: 'invalid_input', field: 'bossId' });
    }

    const empty = await hide(editKey, { characterId, itemId: '', hidden: true });
    const inactive = await hide(editKey, { characterId, itemId: 'msw-ring', hidden: true });
    const unknown = await hide(editKey, { characterId, itemId: 'nothing', hidden: true });

    const after = await savedData();

    expect(empty).toMatchObject({ code: 'invalid_input', field: 'itemId' });
    expect(inactive.code).toBe('item_gone');
    expect(unknown.code).toBe('item_gone');
    expect(after).toEqual(before);

    const stillHidden = await hiddenItemsOf(editKey);

    expect(stillHidden, '사용하지 않는 칸도 가린 상태는 남는다').toEqual(['pendant-slot']);

    const shownAgain = await hide(editKey, { characterId, itemId: 'pendant-slot', hidden: false });

    const hiddenItems = await hiddenItemsOf(editKey);

    expect(shownAgain.status, '사용하지 않는 칸도 다시 보이게 할 수 있다').toBe(200);
    expect(hiddenItems).toEqual([]);
  });
});

describe('남의 캐릭터와 캐릭터의 일', () => {
  test('806: 남의 캐릭터나 지운 캐릭터의 자리는 바꿀 수 없다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    await createCharacter(me, '내 캐릭터');
    const othersCharacter = await createCharacter(other, '남의 캐릭터');
    await use(other, { characterId: othersCharacter, itemId: 'pet', slotNo: 1, optionId: 'water' });
    await nameSlot(other, { characterId: othersCharacter, itemId: 'pet', slotNo: 2, name: '남의 펫' });
    await hide(other, { characterId: othersCharacter, itemId: 'msw-ring', hidden: true });
    const deleted = await createCharacter(me, '지울 캐릭터');
    await send('POST /timer/character/delete', { token: me.token, body: { characterId: deleted } });
    const before = await savedData();

    for (const characterId of [othersCharacter, deleted]) {
      const slot = { characterId, itemId: 'pet', slotNo: 1 };
      const used = await use(me, { ...slot, optionId: 'water' });
      const named = await nameSlot(me, { ...slot, name: '가로챔' });
      const cleared = await nameSlot(me, { ...slot, slotNo: 2, name: '' });
      const resetAnswer = await resetItem(me, slot);
      expect(used.code, '번호만 알면 남의 기록을 바꿀 수 있다').toBe('character_gone');
      expect(named.code).toBe('character_gone');
      expect(cleared.code).toBe('character_gone');
      expect(resetAnswer.code).toBe('character_gone');
      for (const hidden of [true, false]) {
        const answer = await hide(me, { characterId, itemId: 'pet', hidden });
        expect(answer.code).toBe('character_gone');
      }
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });

  test('812: 캐릭터를 지우거나 탈퇴하면 그 캐릭터의 자리도 지워진다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    const [mine, kept, others] = [await createCharacter(me, '가'), await createCharacter(me, '나'), await createCharacter(other, '다')];
    for (const [owner, characterId] of [[me, mine], [me, kept], [other, others]] as const) {
      await use(owner, { characterId, itemId: 'pet', slotNo: 1, optionId: 'water' });
      await nameSlot(owner, { characterId, itemId: 'pet', slotNo: 2, name: '흰둥이' });
      await hide(owner, { characterId, itemId: 'pet', hidden: true });
    }
    const owners = (rows: unknown[]) => new Set(rows.map((row) => (row as { character_id: number }).character_id));

    await send('POST /timer/character/delete', { token: me.token, body: { characterId: mine } });

    const { itemSlots, hiddenItems } = await savedData();

    expect(owners(itemSlots)).toEqual(new Set([kept, others]));
    expect(owners(hiddenItems), '지운 캐릭터의 가린 칸이 남았다').toEqual(new Set([kept, others]));

    await send('POST /account/delete', { token: me.token });

    const { itemSlots: slotsLeft, hiddenItems: hiddenLeft } = await savedData();

    expect(owners(slotsLeft), '탈퇴한 유저의 자리가 남았거나 남의 자리를 지웠다').toEqual(new Set([others]));
    expect(owners(hiddenLeft)).toEqual(new Set([others]));
  });

  test('813: 로그인하며 합치면 이 브라우저의 기록과 펫 이름이 그대로 온다', async () => {
    const account = await logIn('1');
    await createCharacter(account, '계정 캐릭터');
    const { editKey, characterId } = await timerWithCharacter();
    await use(editKey, { characterId, itemId: 'pet', slotNo: 3, optionId: 'premium-water', usedAt: NOW - DAY });
    await nameSlot(editKey, { characterId, itemId: 'pet', slotNo: 3, name: '까망이' });
    await use(editKey, { characterId, itemId: 'pendant-slot', slotNo: 1, optionId: '30d' });
    await hide(editKey, { characterId, itemId: 'msw-ring', hidden: true });
    const slots = await slotsOf(editKey);

    const { content } = await send('POST /account/merge', { token: account.token, body: { editKey, merge: true } });

    expect(content.timer.characters[1].itemSlots, '합쳤더니 아이템 기록을 잃었다').toEqual(slots);
    expect(content.timer.characters[1].hiddenItems, '합쳤더니 가린 칸이 다시 보인다').toEqual(['msw-ring']);
  });

  test('814: 예전 사이트의 펫 기록은 펫 칸으로 옮기고, 아이템 칸 내용은 받지 않는다', async () => {
    const editKey = await createTimer();
    const records = { zakum: NOW, pet1: NOW - 3 * DAY, premiumpet1: NOW - DAY, pet2: NOW - 100 * DAY, premiumpet3: NOW - 2 * DAY };
    const itemSlots = { pet: { 1: { name: '몰래', optionId: 'water', usedAt: NOW } } };
    const { content } = await send('POST /timer/import', { editKey, body: { characters: [{ ...newCharacter(), records, itemSlots, hiddenItems: ['pet'] }] } });

    const [character] = content.timer.characters;
    expect(character.hiddenItems, '예전 사이트에는 가리기가 없다').toEqual([]);
    expect(character.records, '펫 기록이 보스 기록으로 남았다').toEqual({ zakum: NOW });
    expect(character.itemSlots, '펫 기록을 잃었다: 기간이 지난 기록도 옮긴다').toEqual({
      pet: {
        1: { name: null, optionId: 'premium-water', usedAt: NOW - DAY },
        2: { name: null, optionId: 'water', usedAt: NOW - 100 * DAY },
        3: { name: null, optionId: 'premium-water', usedAt: NOW - 2 * DAY },
      },
    });
  });

  test('814: 같은 기록을 다시 옮겨도 펫 칸은 그대로이고 성공한다', async () => {
    const editKey = await createTimer();
    const body = { characters: [{ ...newCharacter(), records: { pet1: NOW - DAY } }] };

    const imported = await send('POST /timer/import', { editKey, body });
    const saved = await savedData();

    const again = await send('POST /timer/import', { editKey, body });

    const after = await savedData();

    expect(imported.status).toBe(200);
    expect(again.status, '응답을 못 받아 다시 보낸 옮기기가 실패하면 기존 기록을 옮기지 못한 채 멈춘다').toBe(200);
    expect(after).toEqual(saved);
  });

  test('815: 공유받은 사람은 아이템 칸과 자리를 보지만, 바꿀 수 없다', async () => {
    const owner = await logIn('1');
    const characterId = await createCharacter(owner, '달빛궁수');
    await use(owner, { characterId, itemId: 'pet', slotNo: 2, optionId: 'premium-water' });
    await nameSlot(owner, { characterId, itemId: 'pet', slotNo: 2, name: '흰둥이' });
    await hide(owner, { characterId, itemId: 'pendant-slot', hidden: true });
    const { inviteUrl } = (await send('POST /share', { token: owner.token })).content;
    const viewer = await logIn('2');
    const { address } = (await send('POST /shared/join', { token: viewer.token, body: { inviteCode: new URL(inviteUrl).searchParams.get('code') } })).content;

    const { content } = await send(`GET /shared/${address}`, { token: viewer.token });

    const fromTimer = await send('GET /timer');

    expect(content.items).toEqual(fromTimer.content.items);
    expect(content.timer.characters[0].itemSlots).toEqual({ pet: { 2: { name: '흰둥이', optionId: 'premium-water', usedAt: NOW } } });
    expect(content.timer.characters[0].hiddenItems, '주인이 가린 칸이 보는 사람에게 보인다').toEqual(['pendant-slot']);

    const before = await savedData();
    const slot = { characterId, itemId: 'pet', slotNo: 2 };

    const used = await use(viewer, { ...slot, optionId: 'water' });
    const named = await nameSlot(viewer, { ...slot, name: '가로챔' });
    const resetAnswer = await resetItem(viewer, slot);
    const shown = await hide(viewer, { characterId, itemId: 'pendant-slot', hidden: false });

    const after = await savedData();

    expect(used.code).toBe('character_gone');
    expect(named.code).toBe('character_gone');
    expect(resetAnswer.code).toBe('character_gone');
    expect(shown.code).toBe('character_gone');
    expect(after, '볼 수만 있어야 하는 사람이 기록을 바꿨다').toEqual(before);
  });
});

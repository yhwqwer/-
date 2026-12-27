// 캐릭터마다 가린 보스. 시나리오 번호는 docs/보스-카드-가리기/hide-cards-test-scenarios.md에 있다.

import { describe, expect, test } from 'vitest';
import { createCharacter, createTimer, fillTimer, loadCharacters, logIn, runSql, savedData, send } from '../server';

type Owner = string | { token: string };
const keyOf = (owner: Owner) => (typeof owner === 'string' ? { editKey: owner } : { token: owner.token });
const setHidden = (owner: Owner, characterId: number, bossId: string, hidden: unknown) =>
  send('POST /timer/hidden', { ...keyOf(owner), body: { characterId, bossId, hidden } });
const hiddenOf = async (owner: Owner) => Object.fromEntries((await loadCharacters(owner)).map(({ nickname, hiddenBosses }) => [nickname, hiddenBosses]));

describe('가리기와 다시 보이기', () => {
  test('701: 가린 캐릭터에만 가린 보스가 오고, 다시 보이면 빠진다. 가려도 기록은 그대로다', async () => {
    const editKey = await createTimer();
    const first = await createCharacter(editKey, '가');
    await createCharacter(editKey, '나');
    await send('POST /timer/record', { editKey, body: { characterId: first, bossId: 'masu' } });
    const { records } = await savedData();

    const hidden = await setHidden(editKey, first, 'masu', true);

    const hiddenByName = await hiddenOf(editKey);
    const { records: recordsAfterHiding } = await savedData();
    const [character] = await loadCharacters(editKey);

    expect(hidden.content).toEqual({ characterId: first, bossId: 'masu', hidden: true });
    expect(hiddenByName, '한 캐릭터에서 가린 보스가 다른 캐릭터에도 가려졌다').toEqual({ 가: ['masu'], 나: [] });
    expect(recordsAfterHiding, '가리면서 기록을 바꿨다 (H-6)').toEqual(records);
    expect(character?.records.masu, '가린 보스의 기록을 불러오지 않는다').toBeDefined();

    // 새로 더한 보스는 가리지 않은 채로 보인다 (H-13).
    await runSql("INSERT INTO bosses (id, name, cooldown_minutes, sort_order) VALUES ('newboss', '새 보스', 60, 999)");

    const withNewBoss = await hiddenOf(editKey);

    expect(withNewBoss).toEqual({ 가: ['masu'], 나: [] });

    const shown = await setHidden(editKey, first, 'masu', false);

    const hiddenAfterShow = await hiddenOf(editKey);
    const { records: recordsAfterShow } = await savedData();

    expect(shown.content).toEqual({ characterId: first, bossId: 'masu', hidden: false });
    expect(hiddenAfterShow).toEqual({ 가: [], 나: [] });
    expect(recordsAfterShow).toEqual(records);
  });

  test('702: 같은 요청을 두 번 보내도 결과가 같다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);

    for (let i = 0; i < 2; i++) {
      const answer = await setHidden(editKey, characterId, 'masu', true);
      expect(answer.status).toBe(200);
    }

    const { hidden } = await savedData();

    expect(hidden).toHaveLength(1);

    const shown = await setHidden(editKey, characterId, 'pianus', false);

    const [character] = await loadCharacters(editKey);

    expect(shown.status, '보이는 보스를 다시 보이게 하는 것은 성공이어야 한다').toBe(200);
    expect(character?.hiddenBosses).toEqual(['masu']);
  });

  test('703: 남의 캐릭터나 지운 캐릭터는 가리지도 다시 보이게 하지도 못한다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    await fillTimer(me, ['내 캐릭터']);
    const othersCharacter = await createCharacter(other, '남의 캐릭터');
    await setHidden(other, othersCharacter, 'pianus', true);
    const deleted = await createCharacter(me, '지울 캐릭터');
    await send('POST /timer/character/delete', { token: me.token, body: { characterId: deleted } });
    const otherBrowser = await createTimer();
    await createCharacter(otherBrowser, '다른 브라우저');
    const before = await savedData();

    // 가리기는 아직 가리지 않은 보스로, 다시 보이기는 가린 보스로 보내야 바뀐 것이 있는지 알 수 있다.
    for (const [bossId, hidden] of [['zakum', true], ['pianus', false]] as const) {
      const onOthers = await setHidden(me, othersCharacter, bossId, hidden);
      const onDeleted = await setHidden(me, deleted, bossId, hidden);
      expect(onOthers.code, '번호만 알면 남의 카드를 바꿀 수 있다').toBe('character_gone');
      expect(onDeleted.code).toBe('character_gone');
    }

    const withEditKey = await setHidden(otherBrowser, othersCharacter, 'zakum', true);

    const after = await savedData();

    expect(withEditKey.code, '수정 키로 남의 캐릭터를 바꿀 수 있다').toBe('character_gone');
    expect(after).toEqual(before);
  });

  test('704: 목록에 없거나 사용하지 않는 보스는 가릴 수 없고, 잘못된 값은 거절한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'masu'");
    const before = await savedData();

    const unknown = await setHidden(editKey, characterId, 'nope', true);
    const inactive = await setHidden(editKey, characterId, 'masu', true);

    expect(unknown.code).toBe('boss_gone');
    expect(inactive.code).toBe('boss_gone');

    for (const hidden of [undefined, 'true', 1, null]) {
      const answer = await setHidden(editKey, characterId, 'pianus', hidden);
      expect(answer, `hidden: ${JSON.stringify(hidden)}`).toMatchObject({ code: 'invalid_input', field: 'hidden' });
    }

    const after = await savedData();

    expect(after).toEqual(before);

    const shownAgain = await setHidden(editKey, characterId, 'masu', false);

    expect(shownAgain.status, '사용하지 않는 보스를 다시 보이게 하는 것은 성공이어야 한다').toBe(200);
  });

  test('705: 보스가 목록에서 빠져도 가린 상태는 남고, 다시 들어오면 가린 그대로다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await setHidden(editKey, characterId, 'masu', true);

    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'masu'");

    const { hidden } = await savedData();

    expect(hidden, '보스가 빠졌다고 가린 상태를 지웠다').toHaveLength(1);

    await runSql("UPDATE bosses SET is_active = 1 WHERE id = 'masu'");

    const [character] = await loadCharacters(editKey);

    expect(character?.hiddenBosses).toEqual(['masu']);
  });
});

describe('캐릭터와 함께', () => {
  test('706: 캐릭터를 지우거나 탈퇴하면 가린 보스도 지워진다', async () => {
    const me = await logIn('1');
    const [first, second] = [await createCharacter(me, '가'), await createCharacter(me, '나')];
    await setHidden(me, first, 'masu', true);
    await setHidden(me, second, 'masu', true);

    await send('POST /timer/character/delete', { token: me.token, body: { characterId: first } });

    const { hidden } = await savedData();

    expect(hidden).toEqual([{ character_id: second, boss_id: 'masu' }]);

    await send('POST /account/delete', { token: me.token });

    const { hidden: hiddenAfterLeaving } = await savedData();

    expect(hiddenAfterLeaving).toEqual([]);
  });

  test('707: 로그인하며 합친 캐릭터는 가린 보스를 그대로 가져온다', async () => {
    const account = await logIn('1');
    await fillTimer(account, ['계정']);
    const editKey = await createTimer();
    const inBrowser = await createCharacter(editKey, '브라우저');
    await setHidden(editKey, inBrowser, 'masu', true);

    await send('POST /account/merge', { token: account.token, body: { editKey, merge: true } });

    const hiddenByName = await hiddenOf(account);

    expect(hiddenByName).toEqual({ 계정: [], 브라우저: ['masu'] });
  });

  test('708: 예전 사이트의 기록을 옮길 때 가린 보스는 받지 않는다', async () => {
    const editKey = await createTimer();
    const character = { createRequestId: crypto.randomUUID(), nickname: '가', records: {}, hiddenBosses: ['masu'] };

    const imported = await send('POST /timer/import', { editKey, body: { characters: [character] } });

    const hiddenByName = await hiddenOf(editKey);

    expect(imported.status).toBe(200);
    expect(hiddenByName).toEqual({ 가: [] });
  });
});

describe('공유받은 타이머', () => {
  test('709: 공유받은 사람도 주인이 가린 보스를 받고, 가리기는 바꿀 수 없다', async () => {
    const owner = await logIn('1');
    const characterId = await createCharacter(owner, '달빛궁수');
    await setHidden(owner, characterId, 'masu', true);
    const { inviteUrl } = (await send('POST /share', { token: owner.token })).content;
    const viewer = await logIn('2');
    const inviteCode = new URL(inviteUrl).searchParams.get('code');
    const { address } = (await send('POST /shared/join', { token: viewer.token, body: { inviteCode } })).content;

    const { content } = await send(`GET /shared/${address}`, { token: viewer.token });

    expect(content.timer.characters).toMatchObject([{ nickname: '달빛궁수', hiddenBosses: ['masu'] }]);

    const before = await savedData();

    const shown = await setHidden(viewer, characterId, 'masu', false);
    const hidden = await setHidden(viewer, characterId, 'zakum', true);

    const after = await savedData();

    expect(shown.code, '공유받은 사람이 주인의 카드를 바꿀 수 있다').toBe('character_gone');
    expect(hidden.code, '공유받은 사람이 주인의 카드를 가릴 수 있다').toBe('character_gone');
    expect(after).toEqual(before);
  });
});

import { describe, expect, test } from 'vitest';
import { MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { createTimer, fillTimer, loadCharacters, logIn, savedData, send } from '../server';

const names = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

// 계정과 이 브라우저에 캐릭터를 만든다. 양쪽 모두 캐릭터마다 기록이 하나씩 있다.
async function prepare(inAccount: string[], inBrowser: string[]) {
  const account = await logIn('1');
  await fillTimer(account, inAccount);
  const editKey = await createTimer();
  await fillTimer(editKey, inBrowser);
  const merge = (choice: unknown = true, key = editKey) => send('POST /account/merge', { token: account.token, body: { editKey: key, merge: choice } });
  return { account, editKey, merge };
}

describe('기록 합치기', () => {
  test('203, 243: 합치면 양쪽의 캐릭터와 기록이 모두 남고, 두 번 보내도 결과가 같다', async () => {
    const inAccount = ['같은이름', ...names('계정', MAX_CHARACTERS - 3)];
    const inBrowser = ['같은이름', '나'];
    const { editKey, merge } = await prepare(inAccount, inBrowser);

    const { status, content } = await merge();

    const saved = await savedData();

    expect(status).toBe(200);
    expect(content.timer.characters.map(({ nickname }: { nickname: string }) => nickname)).toEqual([...inAccount, ...inBrowser]);
    for (const { records } of content.timer.characters) expect(records, '기록이 사라졌다').toHaveProperty('zakum');
    expect(saved.timers).toHaveLength(1);

    const repeated = [await merge(true), await merge(false)];

    const savedAfterRepeat = await savedData();
    const withOldKey = await send('GET /timer', { editKey });

    for (const answer of repeated) expect(answer.content).toEqual(content);
    expect(savedAfterRepeat).toEqual(saved);
    expect(withOldKey.code).toBe('no_permission');
  });

  test('210, 243: 합치지 않으면 이 브라우저의 기록만 지워진다', async () => {
    const { account, editKey, merge } = await prepare(['계정'], ['가', '나']);
    const before = await loadCharacters(account);

    const answers = [await merge(false), await merge(false)];

    const { timers, characters, records } = await savedData();
    const withOldKey = await send('GET /timer', { editKey });

    for (const { content } of answers) expect(content.timer.characters).toEqual(before);
    expect([timers.length, characters.length, records.length]).toEqual([1, 1, 1]);
    expect(withOldKey.code).toBe('no_permission');
  });

  test('246: 최대 개수를 넘으면 하나도 합치지 않고, 지워야 하는 개수를 알려준다', async () => {
    const { account, merge } = await prepare(names('계정', MAX_CHARACTERS - 4), names('가', 10));
    const before = await savedData();

    const answers = await Promise.all([merge(), merge(), merge()]);

    const after = await savedData();

    for (const answer of answers) expect(answer).toMatchObject({ code: 'too_many_characters', deleteCount: 6 });
    expect(after).toEqual(before);

    const ids = (await loadCharacters(account)).map(({ id }) => id);
    const deleteFromAccount = (characterId?: number) => send('POST /timer/character/delete', { token: account.token, body: { characterId } });
    for (const id of ids.slice(0, 5)) await deleteFromAccount(id);

    const oneOver = await merge();

    expect(oneOver.deleteCount).toBe(1);

    await deleteFromAccount(ids[5]);

    const merged = await merge();

    expect(merged.content.timer.characters).toHaveLength(MAX_CHARACTERS);
  });

  test('246: 두 브라우저에서 동시에 합쳐도 최대 개수를 넘지 않는다', async () => {
    const { account, merge, editKey } = await prepare(names('계정', MAX_CHARACTERS - 10), names('가', 8));
    const otherKey = await createTimer();
    await fillTimer(otherKey, names('나', 8));

    const answers = await Promise.all([merge(true, editKey), merge(true, otherKey)]);

    const inAccount = await loadCharacters(account);
    const { characters } = await savedData();

    expect(answers.map(({ code }) => code ?? '합침').sort(), '둘 중 하나만 합쳐야 최대 개수를 넘지 않는다').toEqual(['too_many_characters', '합침'].sort());
    expect(inAccount).toHaveLength(MAX_CHARACTERS - 2);
    expect(characters, '합치지 못한 캐릭터가 사라졌다').toHaveLength(MAX_CHARACTERS + 6);
  });

  test('244: 수정 키가 틀리거나 무엇을 골랐는지 알 수 없으면 어느 타이머도 바뀌지 않는다', async () => {
    const { merge } = await prepare(['계정'], ['가']);
    const before = await savedData();
    for (const choice of [null, 'false', 0]) {
      const answer = await merge(choice);
      expect(answer.field, '고르지 않았는데 기록을 지울 수 있다').toBe('merge');
    }
    for (const choice of [true, false]) {
      for (const key of [null, '', 'x'] as string[]) {
        const answer = await merge(choice, key);
        expect(answer.field, '합치지 않았는데 성공으로 답하면 사이트가 수정 키를 지워 기록을 잃는다').toBe('editKey');
      }
      const withUnknownKey = await merge(choice, crypto.randomUUID());
      expect(withUnknownKey.status).toBe(200);
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });
});

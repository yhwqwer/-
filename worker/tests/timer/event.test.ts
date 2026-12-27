// 할 일 탭의 이벤트. 시나리오 번호는 docs/할-일/todo-test-scenarios.md에 있다.

import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import { createCharacter, createTimer, fillTimer, logIn, NOW, runSql, savedData, send } from '../server';

type Owner = string | { token: string };
const keyOf = (owner: Owner) => (typeof owner === 'string' ? { editKey: owner } : { token: owner.token });

const DUE = NOW + 10 * 24 * 60 * 60_000;
const addEvent = (id: string, name = id) => runSql(`INSERT INTO events (id, name, icon, due_at) VALUES ('${id}', '${name}', 'bulb', ${DUE})`);
const setHidden = (owner: Owner, characterId: number, eventId = 'newyear', hidden: unknown = true) =>
  send('POST /timer/hidden', { ...keyOf(owner), body: { characterId, eventId, hidden } });

// 할 일만 꺼낸다. known: 사이트가 이미 가진 변경 번호. 사이트는 받은 번호를 그대로 돌려보낸다.
type Known = { events?: string; todos?: string };
async function load(owner: Owner, known: Known = {}, DB = env.DB) {
  const headers = { ...(known.events && { 'X-Event-Revision': known.events }), ...(known.todos && { 'X-Todo-Revision': known.todos }) };
  const { content } = await send('GET /timer', { ...keyOf(owner), headers, env: { DB } });
  const { events, timer } = content;
  return { events: events.list, todos: timer.todos.byCharacter, characters: timer.characters, known: { events: events.revision, todos: timer.todos.revision } };
}

// 첫 번째로 DB를 읽은 직후에 change가 일어나는 DB
function changedAfterFirstRead(change: () => Promise<unknown>) {
  let isFirst = true;
  return new Proxy(env.DB, {
    get(target, name) {
      if (name !== 'batch') return Reflect.get(target, name).bind(target);
      return async (statements: D1PreparedStatement[]) => {
        const results = await target.batch(statements);
        if (isFirst) {
          isFirst = false;
          await change();
        }
        return results;
      };
    },
  });
}

// GET /timer 한 번에 DB가 읽은 행의 수
async function rowsReadBy(editKey: string, known: Known) {
  let rows = 0;
  const DB = new Proxy(env.DB, {
    get(target, name) {
      if (name !== 'batch') return Reflect.get(target, name).bind(target);
      return async (statements: D1PreparedStatement[]) => {
        const results = await target.batch(statements);
        for (const { meta } of results) rows += meta.rows_read;
        return results;
      };
    },
  });
  const headers = { ...(known.events && { 'X-Event-Revision': known.events }), ...(known.todos && { 'X-Todo-Revision': known.todos }) };
  await send('GET /timer', { editKey, headers, env: { DB } });
  return rows;
}

const hiddenOnly = (...hiddenEvents: string[]) => ({ hiddenEvents });

describe('이벤트 목록', () => {
  test('924: 운영자가 이벤트를 더하고 바꾸고 빼면 예전 번호로도 새 목록이 오고, 가린 것은 그대로라고 온다', async () => {
    const editKey = await createTimer();
    const empty = await load(editKey);

    await addEvent('newyear', '새해');

    const added = await load(editKey, empty.known);

    expect(empty.events).toEqual([]);
    expect(added.events).toEqual([{ id: 'newyear', name: '새해', icon: 'bulb', dueAt: DUE, noticeUrl: null }]);

    await runSql(`UPDATE events SET due_at = ${DUE + 1} WHERE id = 'newyear'`);

    const changed = await load(editKey, added.known);

    expect(changed.events, '운영자가 기한을 바꿨는데 유저에게 예전 기한이 보인다').toMatchObject([{ dueAt: DUE + 1 }]);

    await runSql("UPDATE events SET is_active = 0 WHERE id = 'newyear'");

    const removed = await load(editKey, changed.known);

    expect(removed.events, '내린 이벤트가 유저에게 계속 보인다').toEqual([]);

    await runSql("DELETE FROM events WHERE id = 'newyear'");

    const deleted = await load(editKey, removed.known);

    expect(deleted.events).toEqual([]);
    for (const { todos } of [added, changed, removed, deleted]) expect(todos, '이벤트만 바뀌었는데 할 일까지 다시 읽었다').toBeNull();
  });

  test('915: 공지의 주소를 나중에 넣어도 유저에게 가고, https 주소가 아니면 넣을 수 없다', async () => {
    const editKey = await createTimer();
    await addEvent('newyear');
    const { known } = await load(editKey);
    const setNotice = (url: string) => runSql(`UPDATE events SET notice_url = '${url}' WHERE id = 'newyear'`);

    await setNotice('https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn');

    for (const wrong of ['javascript:alert(1)', 'http://maple.land', 'maple.land', '']) {
      await expect(setNotice(wrong), `공지로 쓸 수 없는 주소가 저장된다: ${wrong}`).rejects.toThrow();
    }
    expect((await load(editKey, known)).events).toMatchObject([{ noticeUrl: 'https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn' }]);
  });

  test('924: 아직 타이머가 없는 유저도 이벤트를 받는다', async () => {
    await addEvent('newyear');

    const { content } = await send('GET /timer');

    expect(content.timer).toBeNull();
    expect(content.events.list).toMatchObject([{ id: 'newyear' }]);
  });
});

describe('이벤트 가리기', () => {
  test('909: 이벤트는 그 캐릭터에서만 가려지고, 같은 요청을 두 번 보내도 결과가 같다', async () => {
    await addEvent('newyear');
    const editKey = await createTimer();
    const [first] = [await createCharacter(editKey, '가'), await createCharacter(editKey, '나')];

    const hidden = [await setHidden(editKey, first), await setHidden(editKey, first)].map(({ content }) => content);

    const afterHiding = await load(editKey);

    for (const content of hidden) expect(content).toEqual({ characterId: first, eventId: 'newyear', hidden: true });
    expect(afterHiding.todos).toEqual({ [first]: hiddenOnly('newyear') });

    const shown = [await setHidden(editKey, first, 'newyear', false), await setHidden(editKey, first, 'newyear', false)].map(({ content }) => content);

    const afterShowing = await load(editKey);

    for (const content of shown) expect(content).toEqual({ characterId: first, eventId: 'newyear', hidden: false });
    expect(afterShowing.todos).toEqual({});
  });

  test('909: 목록에 없는 이벤트는 가릴 수 없고, 가린 뒤에 빠진 이벤트는 다시 보이게 할 수 있다', async () => {
    await addEvent('newyear');
    await addEvent('ended');
    await runSql("UPDATE events SET is_active = 0 WHERE id = 'ended'");
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await setHidden(editKey, characterId, 'newyear');
    const before = await savedData();

    const answers = [await setHidden(editKey, characterId, 'nope'), await setHidden(editKey, characterId, 'ended')];

    const after = await savedData();

    for (const { code } of answers) expect(code).toBe('event_gone');
    expect(after).toEqual(before);

    await runSql("UPDATE events SET is_active = 0 WHERE id = 'newyear'");

    const shown = await setHidden(editKey, characterId, 'newyear', false);

    const { hiddenEvents } = await savedData();

    expect(shown.status).toBe(200);
    expect(hiddenEvents).toEqual([]);
  });

  test('909: 보스, 아이템 칸, 이벤트 중 정확히 하나를 보내야 하고, 잘못된 값은 거절한다', async () => {
    await addEvent('newyear');
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const before = await savedData();

    for (const [target, field] of [
      [{ eventId: 'newyear', bossId: 'zakum' }, 'bossId'],
      [{ eventId: 'newyear', itemId: 'pet' }, 'bossId'],
      [{ eventId: 'newyear', itemId: 'pet', bossId: 'zakum' }, 'bossId'],
      [{}, 'bossId'],
      [{ eventId: '' }, 'eventId'],
      [{ eventId: 1 }, 'eventId'],
      [{ eventId: 'newyear', hidden: 'true' }, 'hidden'],
    ] as const) {
      const answer = await send('POST /timer/hidden', { editKey, body: { characterId, hidden: true, ...target } });
      expect(answer, JSON.stringify(target)).toMatchObject({ code: 'invalid_input', field });
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });

  test('910: 다른 유저의 캐릭터나 지운 캐릭터에서는 가리지도 다시 보이게 하지도 못한다', async () => {
    await addEvent('newyear');
    await addEvent('spring');
    const [me, other] = [await logIn('1'), await logIn('2')];
    const [deleted, othersCharacter] = [await createCharacter(me, '지울 캐릭터'), await createCharacter(other, '남의 캐릭터')];
    await setHidden(other, othersCharacter, 'newyear');
    await send('POST /timer/character/delete', { token: me.token, body: { characterId: deleted } });
    const editKey = await createTimer();
    const before = await savedData();

    // 가리기는 아직 가리지 않은 이벤트로, 다시 보이기는 가린 이벤트로 보내야 바뀐 것이 있는지 알 수 있다.
    for (const [eventId, hidden] of [['spring', true], ['newyear', false]] as const) {
      const answers = [
        await setHidden(me, othersCharacter, eventId, hidden),
        await setHidden(me, deleted, eventId, hidden),
        await setHidden(editKey, othersCharacter, eventId, hidden),
      ];
      for (const { code } of answers) expect(code, '번호만 알면 남의 할 일을 바꿀 수 있다').toBe('character_gone');
    }

    const after = await savedData();

    expect(after).toEqual(before);
  });

  test('912: 캐릭터를 지우거나 탈퇴하면 가린 이벤트도 지워진다', async () => {
    await addEvent('newyear');
    const me = await logIn('1');
    const [first, second] = [await createCharacter(me, '가'), await createCharacter(me, '나')];
    await setHidden(me, first, 'newyear');
    await setHidden(me, second, 'newyear');

    await send('POST /timer/character/delete', { token: me.token, body: { characterId: first } });

    const { hiddenEvents } = await savedData();

    expect(hiddenEvents).toEqual([{ character_id: second, event_id: 'newyear' }]);

    await send('POST /account/delete', { token: me.token });

    const { hiddenEvents: afterLeaving } = await savedData();

    expect(afterLeaving).toEqual([]);
  });
});

describe('공유받은 타이머', () => {
  test('911: 공유받은 사람에게는 이벤트, 가린 이벤트, 변경 번호를 보내지 않는다', async () => {
    await addEvent('newyear');
    const owner = await logIn('1');
    const characterId = await createCharacter(owner);
    await setHidden(owner, characterId, 'newyear');
    const { inviteUrl } = (await send('POST /share', { token: owner.token })).content;
    const viewer = await logIn('2');

    const joined = (await send('POST /shared/join', { token: viewer.token, body: { inviteCode: new URL(inviteUrl).searchParams.get('code') } })).content;
    const opened = (await send(`GET /shared/${joined.address}`, { token: viewer.token })).content;

    const { known } = await load(owner);

    for (const content of [joined, opened]) {
      expect(content.timer.characters).toHaveLength(1);
      expect(content).not.toHaveProperty('events');
      expect(content.timer).not.toHaveProperty('todos');
      for (const secret of ['newyear', known.events, known.todos]) expect(JSON.stringify(content), '주인의 할 일이 공유받은 사람에게 보인다').not.toContain(secret);
    }
  });
});

describe('변경 번호', () => {
  test('921: 번호가 같으면 그대로라고 답하고 보스 기록은 보낸다. 번호가 없으면 모두 보낸다', async () => {
    await addEvent('newyear');
    const editKey = await createTimer();
    await fillTimer(editKey, ['가']);
    const [{ id }] = (await load(editKey)).characters;
    const untouched = await load(editKey);

    const beforeSaving = await load(editKey, untouched.known);

    expect(beforeSaving, '할 일을 저장한 적이 없는 유저에게 매번 모두 보낸다').toMatchObject({ events: null, todos: null, known: untouched.known });

    await setHidden(editKey, id, 'newyear');
    const first = await load(editKey);

    const same = await load(editKey, first.known);
    const without = await load(editKey);

    expect(same).toMatchObject({ events: null, todos: null, known: first.known });
    expect(same.characters[0].records, '할 일이 그대로라고 보스 기록까지 빠졌다').toHaveProperty('zakum');
    expect(without).toEqual(first);
    expect(without.events).toHaveLength(1);
    expect(without.todos).toEqual({ [id]: hiddenOnly('newyear') });
  });

  test('925: 번호가 같으면 이벤트와 가린 이벤트가 많아도 그 행을 읽지 않는다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const few = (await load(editKey)).known;
    const rowsBefore = await rowsReadBy(editKey, few);
    const events = Array.from({ length: 50 }, (_, i) => `event-${i}`);
    for (const id of events) await addEvent(id);
    await runSql(`INSERT INTO hidden_events (character_id, event_id) SELECT ${characterId}, id FROM events`);
    const { known } = await load(editKey);

    const rowsWhenSame = await rowsReadBy(editKey, known);
    const rowsWhenUnknown = await rowsReadBy(editKey, {});

    expect(rowsWhenSame - rowsBefore, '바뀐 것이 없는데 모두 읽어서 하루 무료 한도를 쓴다').toBeLessThan(events.length);
    expect(rowsWhenUnknown - rowsBefore, '읽은 행을 제대로 세지 못했다').toBeGreaterThanOrEqual(events.length * 2);
  });

  test('922: 가리거나 다시 보이게 할 때마다 예전 번호로도 바뀐 내용이 온다', async () => {
    await addEvent('newyear');
    await addEvent('spring');
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    let { known } = await load(editKey);

    for (const [eventId, hidden, expected] of [
      ['newyear', true, { [characterId]: hiddenOnly('newyear') }],
      ['spring', true, { [characterId]: hiddenOnly('newyear', 'spring') }],
      ['newyear', false, { [characterId]: hiddenOnly('spring') }],
      ['spring', false, {}],
    ] as const) {
      await setHidden(editKey, characterId, eventId, hidden);

      const loaded = await load(editKey, known);

      expect(loaded.todos, `다른 기기에서 ${eventId}를 바꾼 것이 보이지 않는다`).toEqual(expected);
      expect(loaded.events, '가리기만 했는데 이벤트 목록까지 다시 읽었다').toBeNull();
      known = loaded.known;
    }
  });

  test('927: 불러오는 도중에 내용이 바뀌어도, 늦어도 다음에 불러올 때는 바뀐 내용이 보인다', async () => {
    await addEvent('newyear');
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const DB = changedAfterFirstRead(async () => {
      await setHidden(editKey, characterId, 'newyear');
      await addEvent('spring');
    });

    const first = await load(editKey, {}, DB);
    const next = await load(editKey, first.known);

    // null이면 사이트는 앞서 받은 내용을 계속 보여준다.
    expect(next.todos ?? first.todos, '도중에 가린 이벤트가 새로고침해도 보이지 않는다').toEqual({ [characterId]: hiddenOnly('newyear') });
    expect((next.events ?? first.events).map(({ id }: { id: string }) => id).sort(), '도중에 더한 이벤트가 새로고침해도 보이지 않는다').toEqual(['newyear', 'spring']);
  });

  test.each([
    ['양쪽에 캐릭터가 있어 합치기를 고르면', ['계정']],
    ['계정에 캐릭터가 없어 로그인하며 바로 합쳐지면', []],
  ])('923: %s, 계정의 예전 번호로도 옮겨 온 캐릭터의 가린 이벤트가 온다', async (_, inAccount) => {
    await addEvent('newyear');
    const otherDevice = await logIn('1');
    await createCharacter(otherDevice, '지울 캐릭터').then((characterId) => send('POST /timer/character/delete', { token: otherDevice.token, body: { characterId } }));
    await fillTimer(otherDevice, inAccount);
    const { known } = await load(otherDevice);
    const editKey = await createTimer();
    const inBrowser = await createCharacter(editKey, '브라우저');
    await setHidden(editKey, inBrowser, 'newyear');

    const login = await logIn('1', editKey);
    const answer = login.askMerge ? (await send('POST /account/merge', { token: login.token, body: { editKey, merge: true } })).content : login;

    const loaded = await load(otherDevice, known);

    expect(answer.timer.todos.byCharacter, '합친 응답에 가린 이벤트가 없다').toEqual({ [inBrowser]: hiddenOnly('newyear') });
    expect(answer.events.list).toHaveLength(1);
    expect(loaded.todos, '다른 기기에서 합친 캐릭터의 가린 이벤트가 보이지 않는다').toEqual({ [inBrowser]: hiddenOnly('newyear') });
  });

  test('926: 형식이 다르거나 모르는 번호를 보내면 모두 보낸다', async () => {
    await addEvent('newyear');
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await setHidden(editKey, characterId, 'newyear');
    const { known } = await load(editKey);
    const otherFormat = (revision: string) => revision.replace(/^\d+:/, '0:');

    for (const wrong of [
      { events: otherFormat(known.events), todos: otherFormat(known.todos) },
      { events: known.todos, todos: known.events },
      { events: 'x', todos: 'x' },
    ]) {
      const loaded = await load(editKey, wrong);
      expect(loaded.events, JSON.stringify(wrong)).toHaveLength(1);
      expect(loaded.todos, JSON.stringify(wrong)).toEqual({ [characterId]: hiddenOnly('newyear') });
    }
  });
});

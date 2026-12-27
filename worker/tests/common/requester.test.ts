import { describe, expect, test } from 'vitest';
import { routes } from '../../src/routes';
import { createCharacter, createTimer, fillTimer, loadCharacters, logIn, newCharacter, savedData, send } from '../server';

// 키 없이도 되는 API. 여기에 더할 때는 그 API의 권한을 따로 확인하는 테스트를 쓴다.
const WITHOUT_KEY = ['POST /timer/new', 'POST /login'];

// 주소마다 올바른 내용. 새 API를 더하면 여기에도 더해야 테스트가 통과한다.
const rightBody = (characterId: number, guestEditKey: string): Record<string, object[]> => ({
  'POST /timer/import': [{ characters: [{ ...newCharacter(), records: {} }] }],
  'POST /timer/record': [{ characterId, bossId: 'zakum' }],
  'POST /timer/record/reset': [{ characterId, bossId: 'zakum' }],
  'POST /timer/hidden': [{ characterId, bossId: 'zakum', hidden: true }, { characterId, bossId: 'zakum', hidden: false }, { characterId, itemId: 'pet', hidden: true }, { characterId, itemId: 'pet', hidden: false }],
  'POST /timer/item/use': [{ characterId, itemId: 'pet', slotNo: 1, optionId: 'water' }],
  'POST /timer/item/reset': [{ characterId, itemId: 'pet', slotNo: 1 }],
  'POST /timer/item/name': [{ characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' }, { characterId, itemId: 'pet', slotNo: 1, name: '' }],
  'POST /timer/character/new': [newCharacter()],
  'POST /timer/character/rename': [{ characterId, nickname: '바꿈' }],
  'POST /timer/character/delete': [{ characterId }],
  'POST /account/merge': [{ editKey: guestEditKey, merge: true }, { editKey: guestEditKey, merge: false }],
  'POST /account/logout-all': [{}],
  'POST /account/delete': [{}],
  'POST /share': [{}, { characterId }],
  'POST /share/new-invite': [{}, { characterId }],
  'POST /share/reset': [{}, { characterId }],
  'POST /shared/join': [{ inviteCode: 'A'.repeat(22) }],
  'POST /shared/remove': [{ address: 'A'.repeat(22) }],
  'POST /inquiry': [{ requestId: crypto.randomUUID(), text: '문의' }],
});

const routesToCheck = Object.keys(routes)
  .filter((route) => route.startsWith('POST '))
  .map((route) => route.replace('/api/v1', ''))
  .filter((route) => !WITHOUT_KEY.includes(route));

describe('누가 보냈는지 확인', () => {
  test('005, 106, 244: 저장하는 모든 API는 키가 없거나 틀리면 거절한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    await send('POST /timer/item/name', { editKey, body: { characterId, itemId: 'pet', slotNo: 1, name: '흰둥이' } });
    const before = await savedData();

    expect(routesToCheck.length).toBeGreaterThan(0);

    for (const route of routesToCheck) {
      const bodies = rightBody(characterId, editKey)[route];
      expect(bodies, `${route}: 이 테스트에 올바른 내용을 더해야 권한 검사를 확인할 수 있다`).toBeDefined();
      for (const body of bodies ?? []) {
        const rejected = /^POST \/(account|share|inquiry)\b/.test(route) ? { code: 'login_expired' } : { code: 'no_permission' };
        for (const wrongKey of [undefined, '', crypto.randomUUID(), "x' OR 1=1 --", editKey.toUpperCase() + '0']) {
          const answer = await send(route, { editKey: wrongKey, body });
          expect(answer, `${route}에 키 "${wrongKey}": 주인이 아닌 사람이 타이머를 바꿀 수 있다`).toMatchObject(rejected);
        }
        const withToken = await send(route, { editKey, body, token: 'x.y.z' });
        expect(withToken, `${route}에 틀린 로그인 토큰`).toMatchObject({ code: 'login_expired' });
      }
    }

    const after = await savedData();

    expect(after, '거절한 요청이 DB를 바꿨다').toEqual(before);
  });

  test('134, 218: 정상적으로 로그인해도 다른 유저의 타이머를 읽거나 바꿀 수 없다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    await fillTimer(me, ['내 캐릭터']);
    await fillTimer(other, ['남의 캐릭터']);
    const characterId = (await loadCharacters(other))[0]!.id;
    const before = await savedData();

    for (const route of ['POST /timer/record', 'POST /timer/record/reset', 'POST /timer/hidden', 'POST /timer/character/rename']) {
      const body = rightBody(characterId, '')[route]?.[0];
      const answer = await send(route, { token: me.token, body });
      expect(answer.code, `${route}: 번호만 알면 남의 기록을 바꿀 수 있다`).toBe('character_gone');
    }

    await send('POST /timer/character/delete', { token: me.token, body: { characterId } });

    const after = await savedData();
    const myCharacters = await loadCharacters(me);

    expect(after).toEqual(before);
    expect(myCharacters).toMatchObject([{ nickname: '내 캐릭터' }]);
  });

  test('222: 모든 기기에서 로그아웃한 토큰은 어떤 요청에도 쓸 수 없다', async () => {
    const me = await logIn('1');
    const characterId = await createCharacter(me);
    const editKey = await createTimer();
    await createCharacter(editKey);
    const emptyTimerKey = await createTimer();

    const logout = await send('POST /account/logout-all', { token: me.token });

    const before = await savedData();

    expect(logout.status).toBe(204);

    for (const route of routesToCheck) {
      for (const body of rightBody(characterId, editKey)[route] ?? []) {
        const answer = await send(route, { token: me.token, body });
        expect(answer.code, `${route}: 훔친 로그인을 끊을 수 없다`).toBe('login_expired');
      }
    }

    await send('POST /account/merge', { token: me.token, body: { editKey: emptyTimerKey, merge: true } });

    const withOldToken = await send('GET /timer', { token: me.token });
    const after = await savedData();

    expect(withOldToken.code).toBe('login_expired');
    expect(after).toEqual(before);
  });
});

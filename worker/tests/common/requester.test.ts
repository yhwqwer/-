import { describe, expect, test } from 'vitest';
import { routes } from '../../src/routes';
import { createCharacter, createTimer, newCharacter, savedData, send } from '../server';

// 키 없이도 되는 API. 여기에 더할 때는 그 API의 권한을 따로 확인하는 테스트를 쓴다.
const WITHOUT_KEY = ['POST /timer/new'];

// 주소마다 올바른 내용. 새 API를 더하면 여기에도 더해야 테스트가 통과한다.
const rightBody = (characterId: number): Record<string, object[]> => ({
  'POST /timer/import': [{ characters: [{ ...newCharacter(), records: {} }] }],
  'POST /timer/record': [{ characterId, bossId: 'zakum' }, { newCharacter: newCharacter(), bossId: 'zakum' }],
  'POST /timer/record/reset': [{ characterId, bossId: 'zakum' }],
  'POST /timer/character/rename': [{ characterId, nickname: '바꿈' }, { newCharacter: newCharacter() }],
  'POST /timer/character/delete': [{ characterId }],
});

describe('누가 보냈는지 확인', () => {
  test('005, 106: 저장하는 모든 API는 키가 없거나 틀리면 거절한다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    await send('POST /timer/record', { editKey, body: { characterId, bossId: 'zakum' } });
    const before = await savedData();

    const routesToCheck = Object.keys(routes)
      .filter((route) => route.startsWith('POST '))
      .map((route) => route.replace('/api/v1', ''))
      .filter((route) => !WITHOUT_KEY.includes(route));
    expect(routesToCheck.length).toBeGreaterThan(0);

    for (const route of routesToCheck) {
      const bodies = rightBody(characterId)[route];
      expect(bodies, `${route}: 이 테스트에 올바른 내용을 더해야 권한 검사를 확인할 수 있다`).toBeDefined();
      for (const body of bodies ?? []) {
        for (const wrongKey of [undefined, '', crypto.randomUUID(), "x' OR 1=1 --", editKey.toUpperCase() + '0']) {
          const answer = await send(route, { editKey: wrongKey, body });
          expect(answer, `${route}에 키 "${wrongKey}": 주인이 아닌 사람이 타이머를 바꿀 수 있다`).toMatchObject({ status: 403, code: 'no_permission' });
        }
        const withToken = await send(route, { editKey, body, headers: { Authorization: 'Bearer x.y.z' } });
        expect(withToken, `${route}에 틀린 로그인 토큰`).toMatchObject({ status: 401, code: 'login_expired' });
      }
    }
    expect(await savedData(), '거절한 요청이 DB를 바꿨다').toEqual(before);
  });
});

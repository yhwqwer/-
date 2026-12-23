import { describe, expect, test } from 'vitest';
import { createTimer, fillTimer, loadCharacters, logIn, savedData, send } from '../server';

describe('모든 기기에서 로그아웃과 탈퇴', () => {
  test('222: 다른 계정은 그대로이고, 다시 로그인하면 기록이 나온다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    await fillTimer(me, ['가']);
    await fillTimer(other, ['나']);

    const logout = await send('POST /account/logout-all', { token: me.token });

    const otherCharacters = await loadCharacters(other);
    const meAgain = await logIn('1');
    const myCharacters = await loadCharacters(meAgain);
    const withOldToken = await send('GET /timer', { token: me.token });

    expect(logout.status).toBe(204);
    expect(otherCharacters).toHaveLength(1);
    expect(myCharacters).toMatchObject([{ nickname: '가' }]);
    expect(withOldToken.code, '다시 로그인하면 훔친 토큰이 되살아난다').toBe('login_expired');
  });

  test('223, 224: 탈퇴하면 모두 지워지고, 다시 가입해도 예전 기록과 토큰이 되살아나지 않는다', async () => {
    const [me, other, guest] = [await logIn('1'), await logIn('2'), await createTimer()];
    for (const owner of [me, other, guest]) await fillTimer(owner, ['가']);

    const deletion = await send('POST /account/delete', { token: me.token });

    const { accounts, timers, characters, records } = await savedData();
    const afterDeletion = await send('GET /timer', { token: me.token });

    expect(deletion.status).toBe(204);
    expect([accounts.length, timers.length, characters.length, records.length], '탈퇴한 유저의 기록이 남았거나 다른 유저의 기록을 지웠다').toEqual([1, 2, 2, 2]);
    expect(afterDeletion.code).toBe('login_expired');

    const meAgain = await logIn('1');

    const withOldToken = await send('GET /timer', { token: me.token });

    expect(meAgain.timer).toBeNull();
    expect(withOldToken.code, '탈퇴하기 전에 훔친 토큰으로 새 계정을 볼 수 있다').toBe('login_expired');
  });
});

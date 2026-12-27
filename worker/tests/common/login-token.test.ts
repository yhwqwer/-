import { env } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vitest';
import { issueToken, RENEW_AFTER, TOKEN_LIFETIME } from '../../src/common/login-token';
import { logIn, NOW, send } from '../server';

const BASE64URL = { alphabet: 'base64url', omitPadding: true } as const;
const encode = (value: object) => new TextEncoder().encode(JSON.stringify(value)).toBase64(BASE64URL);
const read = (part = '') => JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(part, { alphabet: 'base64url' })));

async function sign(header: object, claims: object, key = env.JWT_KEY, hash = 'SHA-256') {
  const text = `${encode(header)}.${encode(claims)}`;
  const cryptoKey = await crypto.subtle.importKey('raw', Uint8Array.fromBase64(key), { name: 'HMAC', hash }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(text));
  return `${text}.${new Uint8Array(signature).toBase64(BASE64URL)}`;
}

describe('로그인 토큰', () => {
  test('215: 위조한 토큰을 모두 거절한다', async () => {
    const { token } = await logIn('1');
    const [header, claims, signature] = token.split('.');
    const [rightHeader, rightClaims] = [read(header), read(claims)];

    const resigned = await sign(rightHeader, rightClaims);
    const rightAnswer = await send('GET /timer', { token: resigned });

    expect(rightAnswer.status, '올바르게 서명한 토큰은 되어야 아래 검사가 의미 있다').toBe(200);

    const otherKey = crypto.getRandomValues(new Uint8Array(32)).toBase64();
    const none = encode({ alg: 'none', typ: 'JWT' });
    const forged = {
      '내용을 바꿈': `${header}.${encode({ ...rightClaims, sub: 'someone' })}.${signature}`,
      '다른 키로 서명': await sign(rightHeader, rightClaims, otherKey),
      'none': `${none}.${claims}.`,
      'none에 예전 서명': `${none}.${claims}.${signature}`,
      '다른 알고리즘': await sign({ alg: 'HS512', typ: 'JWT' }, rightClaims, env.JWT_KEY, 'SHA-512'),
      '서명 없음': `${header}.${claims}`,
      '조각이 많음': `${token}.x`,
      '깨진 글자': `${header}.%%%.${signature}`,
      '틀린 발급자': await sign(rightHeader, { ...rightClaims, iss: 'x' }),
      '틀린 대상': await sign(rightHeader, { ...rightClaims, aud: 'x' }),
      '버전 없음': await sign(rightHeader, { ...rightClaims, ver: undefined }),
      '버전이 글자': await sign(rightHeader, { ...rightClaims, ver: '1' }),
      '만료 시각 없음': await sign(rightHeader, { ...rightClaims, exp: undefined }),
      '빈 토큰': '',
    };
    for (const [how, wrong] of Object.entries(forged)) {
      const answer = await send('GET /timer', { token: wrong });
      expect(answer.code, `${how}: 다른 유저로 로그인할 수 있다`).toBe('login_expired');
    }
  });

  test('216: 유효 기간이 끝나기 직전까지 쓸 수 있다', async () => {
    const { token } = await logIn('1');

    vi.setSystemTime(NOW + TOKEN_LIFETIME - 1);
    const beforeExpiry = await send('GET /timer', { token });

    expect(beforeExpiry.status).toBe(200);

    vi.setSystemTime(NOW + TOKEN_LIFETIME);
    const expired = await send('GET /timer', { token });

    expect(expired.code).toBe('login_expired');
  });

  test('217, 222: 때가 된 토큰만 새것으로 바꿔 준다', async () => {
    const { token } = await logIn('1');
    const newToken = async (route: string, body?: object) => (await send(route, { token, body })).headers.get('X-New-Token');

    vi.setSystemTime(NOW + RENEW_AFTER - 1);
    const tooEarly = await newToken('GET /timer');

    expect(tooEarly).toBeNull();

    vi.setSystemTime(NOW + RENEW_AFTER);
    const renewedOnSave = await newToken('POST /timer/character/new', { createRequestId: crypto.randomUUID(), nickname: '가' });
    const renewed = await newToken('GET /timer') ?? '';

    expect(renewedOnSave).not.toBeNull();

    vi.setSystemTime(NOW + TOKEN_LIFETIME);
    const { status, headers } = await send('GET /timer', { token: renewed });

    expect(status, '계속 쓰는 유저의 로그인이 풀린다').toBe(200);
    expect(headers.get('Access-Control-Expose-Headers'), '사이트가 새 토큰을 읽지 못해 90일 뒤에 로그인이 풀린다').toContain('X-New-Token');

    vi.setSystemTime(NOW + RENEW_AFTER);
    const tokenOnLogout = await newToken('POST /account/logout-all');

    const tokenAfterLogout = await newToken('GET /timer');
    const withRenewed = await send('GET /timer', { token: renewed });

    expect(tokenOnLogout, '로그아웃했는데 새 토큰을 줬다').toBeNull();
    expect(tokenAfterLogout, '끊은 토큰을 새것으로 바꿔 줬다').toBeNull();
    expect(withRenewed.code, '바꿔 준 토큰은 끊기지 않았다').toBe('login_expired');
  });

  test('서명 키가 짧거나 없으면 토큰을 발급하지 않는다', async () => {
    for (const JWT_KEY of ['', btoa('short'), undefined] as string[]) {
      await expect(issueToken({ ...env, JWT_KEY }, { accountId: 'x', tokenVersion: 1 }, NOW), '짐작할 수 있는 키로 서명했다').rejects.toThrow();
    }
  });
});

// 로그인 토큰(AT)을 발급하고 확인한다 (5.2). 형식은 JWT, 서명은 HS256이다.

export type Login = { accountId: string; tokenVersion: number };

const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;
export const TOKEN_LIFETIME = 90 * DAY;
export const RENEW_AFTER = DAY;

const ISSUER = 'maple-boss-timer';
const AUDIENCE = 'maple-boss-timer-api';
const MIN_KEY_BYTES = 32;

const BASE64URL = { alphabet: 'base64url', omitPadding: true } as const;
const encode = (value: object) => new TextEncoder().encode(JSON.stringify(value)).toBase64(BASE64URL);
const decode = (text: string) => Uint8Array.fromBase64(text, { alphabet: 'base64url' });

// 우리가 발급한 토큰의 첫 부분은 언제나 같다. 다르면 거절해서, 토큰에 적힌 서명 방식을 따르는 일이 없게 한다.
const HEADER = encode({ alg: 'HS256', typ: 'JWT' });

// 서명 키를 쓸 수 없으면 오류를 던진다. 저장한 뒤에 토큰을 발급하지 못하는 일이 없도록, 저장하기 전에 부른다.
export async function checkTokenKey(env: Env) {
  await readKey(env);
}

export async function issueToken(env: Env, { accountId, tokenVersion }: Login, now: number) {
  const issuedAt = Math.floor(now / SECOND);
  const claims = encode({
    iss: ISSUER,
    aud: AUDIENCE,
    sub: accountId,
    ver: tokenVersion,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME / SECOND,
  });
  const signature = await crypto.subtle.sign('HMAC', await readKey(env), signedText(claims));
  return `${HEADER}.${claims}.${new Uint8Array(signature).toBase64(BASE64URL)}`;
}

// 서명과 유효 기간이 맞지 않으면 null이다. 모든 기기에서 로그아웃했는지(토큰 버전)는 DB에서 따로 확인한다.
export async function readToken(env: Env, token: string, now: number): Promise<(Login & { issuedAt: number }) | null> {
  const [header, claims, signature, ...rest] = token.split('.');
  if (header !== HEADER || !claims || !signature || rest.length > 0) return null;

  const key = await readKey(env);
  try {
    if (!await crypto.subtle.verify('HMAC', key, decode(signature), signedText(claims))) return null;
    const { iss, aud, sub, ver, iat, exp } = JSON.parse(new TextDecoder().decode(decode(claims)));
    const isRight = iss === ISSUER && aud === AUDIENCE && typeof sub === 'string'
      && [ver, iat, exp].every(Number.isSafeInteger) && now < exp * SECOND;
    return isRight ? { accountId: sub, tokenVersion: ver, issuedAt: iat * SECOND } : null;
  } catch {
    return null; // 글자가 깨져 읽을 수 없다
  }
}

// 발급한 지 하루가 지났으면 새 토큰을 준다 (L-2). 토큰 버전은 그대로라서, 로그아웃한 토큰이 되살아나지 않는다.
export async function renewToken(env: Env, token: string, now: number) {
  const login = await readToken(env, token, now);
  return login && now - login.issuedAt >= RENEW_AFTER ? issueToken(env, login, now) : null;
}

const signedText = (claims: string) => new TextEncoder().encode(`${HEADER}.${claims}`);

// JWT_KEY는 무작위 32바이트 이상을 base64로 적은 것이다. 짧은 키는 짐작할 수 있어 쓰지 않는다.
async function readKey(env: Env) {
  const bytes = Uint8Array.fromBase64(env.JWT_KEY ?? '');
  if (bytes.length < MIN_KEY_BYTES) throw new Error(`JWT_KEY는 ${MIN_KEY_BYTES}바이트 이상이어야 한다`);
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

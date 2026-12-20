// 요청 수 제한. 기준은 wrangler.jsonc에 있다. 횟수를 정확히 세지는 못한다.

import { Rejection } from './rejection';

// key: 수정 키, 또는 공유받은 사람의 읽기 키
export async function checkGuestLimit(request: Request, env: Env, key: string) {
  await count(env.GUEST_IP_LIMIT, clientNetwork(request));
  await count(env.TIMER_LIMIT, key);
}

export async function checkAccountLimit(request: Request, env: Env, accountId: string) {
  await count(env.ACCOUNT_IP_LIMIT, clientNetwork(request));
  await count(env.TIMER_LIMIT, accountId);
}

export async function checkNewTimerLimit(request: Request, env: Env) {
  await count(env.GUEST_IP_LIMIT, clientNetwork(request));
  await count(env.NEW_TIMER_LIMIT, clientNetwork(request));
}

// 로그인이 끝나기 전에는 누구인지 모르므로 비로그인 기준으로 센다.
export async function checkLoginLimit(request: Request, env: Env) {
  await count(env.GUEST_IP_LIMIT, clientNetwork(request));
}

async function count(limiter: RateLimit, key: string) {
  const { success } = await limiter.limit({ key });
  if (!success) throw new Rejection('too_many_requests');
}

// IPv6는 한 사람이 많은 주소를 쓸 수 있어, 앞 64비트가 같으면 같은 IP로 본다.
function clientNetwork(request: Request) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!ip.includes(':')) return ip;

  // "::"는 0이 이어지는 부분을 줄여 쓴 것이다. 주소는 모두 여덟 묶음이고, 앞 네 묶음이 64비트다.
  const [front = '', back] = ip.split('::');
  const groups = front === '' ? [] : front.split(':');
  if (back !== undefined) {
    const last = back === '' ? [] : back.split(':');
    while (groups.length + last.length < 8) groups.push('0');
    groups.push(...last);
  }
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':');
}

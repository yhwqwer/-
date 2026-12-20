// 디스코드에 누구인지 묻는다 (5.2). 디스코드가 준 토큰은 여기서만 쓰고 버린다.
// 공식 문서: https://docs.discord.com/developers/topics/oauth2

import { Rejection } from '../common/rejection';

const API = 'https://discord.com/api/v10';

export type DiscordUser = { id: string; name: string; avatarUrl: string | null };

// code: 로그인을 마친 유저의 브라우저가 받아 온 일회용 코드. 우리 앱에 준 코드가 아니면 디스코드가 거절한다.
export async function askDiscord(env: Env, code: string): Promise<DiscordUser> {
  const token = await ask(env, '/oauth2/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${env.DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: env.SITE_URL }),
  });
  const user = await ask(env, '/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
  if (!/^\d+$/.test(user.id ?? '')) throw new Error('디스코드가 알 수 없는 답을 보냈다');
  return {
    id: user.id!,
    name: user.global_name || user.username || '',
    avatarUrl: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : null,
  };
}

type Answer = Partial<Record<'access_token' | 'error' | 'id' | 'username' | 'global_name' | 'avatar', string>>;

async function ask(env: Env, path: string, init: { method?: string; headers: Record<string, string>; body?: URLSearchParams }): Promise<Answer> {
  // 이 형식의 User-Agent가 없으면 디스코드가 막을 수 있다: https://docs.discord.com/developers/reference#user-agent
  const response = await fetch(API + path, { ...init, headers: { ...init.headers, 'User-Agent': `DiscordBot (${env.SITE_URL}, 1)` } });
  const answer = await response.json<Answer>().catch((): Answer => ({}));
  if (response.ok) return answer;
  // 이미 썼거나 만료됐거나 지어낸 코드다.
  if (answer.error === 'invalid_grant') throw new Rejection('invalid_input', { field: 'code' });
  // 디스코드의 요청 수 제한에 걸렸거나 디스코드에 장애가 있다. 기다리면 풀린다.
  if (response.status === 429 || response.status >= 500) throw new Rejection('discord_unavailable');
  throw new Error(`디스코드가 ${path}에 ${response.status}로 답했다`);
}

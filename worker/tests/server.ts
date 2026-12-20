// 서버에 요청을 보내고 DB에 남은 것을 읽는 방법을 모아 둔다.

import { env } from 'cloudflare:workers';
import worker from '../src/index';

export const NOW = Date.UTC(2026, 11, 20, 3, 0, 0);
export const MINUTE = 60_000;

// 요청 수 제한은 Cloudflare의 기능이므로 흉내 낸다. 기본은 언제나 통과다.
export function fakeLimit(isOver: (key: string) => boolean = () => false) {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key = '' }: RateLimitOptions) {
      keys.push(key);
      return { success: !isOver(key) };
    },
  };
}

type Options = { editKey?: string; body?: unknown; rawBody?: string; headers?: Record<string, string>; env?: Partial<Env> };
// 테스트에서 응답의 모양을 일일이 적지 않으려고 느슨하게 둔다.
type Answer = { status: number; code?: string; field?: string; headers: Headers; content: any };

// route는 'POST /timer/record'처럼 쓴다.
export async function send(route: string, { editKey, body, rawBody, headers, env: changedEnv }: Options = {}): Promise<Answer> {
  const [method = '', path = ''] = route.split(' ');
  const request = new Request(`https://api.example/api/v1${path}`, {
    method,
    headers: { 'CF-Connecting-IP': '192.0.2.1', ...(editKey !== undefined && { 'X-Edit-Key': editKey }), ...headers },
    body: method === 'POST' ? (rawBody ?? JSON.stringify(body ?? {})) : undefined,
  }) as Parameters<typeof worker.fetch>[0];

  const limits = { TIMER_LIMIT: fakeLimit(), NEW_TIMER_LIMIT: fakeLimit(), GUEST_IP_LIMIT: fakeLimit() };
  const response = await worker.fetch(request, { ...env, ...limits, ...changedEnv });
  const text = await response.text();
  const content = text === '' ? null : JSON.parse(text);
  return { status: response.status, code: content?.error?.code, field: content?.error?.field, headers: response.headers, content };
}

export async function createTimer(createRequestId: string = crypto.randomUUID()): Promise<string> {
  return (await send('POST /timer/new', { body: { createRequestId } })).content.editKey;
}

export const newCharacter = (nickname = '닉네임1', createRequestId: string = crypto.randomUUID()) => ({ createRequestId, nickname });

// 새 캐릭터를 저장하고 번호를 돌려준다.
export async function createCharacter(editKey: string, nickname = '닉네임1'): Promise<number> {
  return (await send('POST /timer/character/rename', { editKey, body: { newCharacter: newCharacter(nickname) } })).content.characterId;
}

export async function loadCharacters(editKey: string) {
  const { content } = await send('GET /timer', { editKey });
  return content.timer.characters as { id: number; createRequestId: string; nickname: string; records: Record<string, number> }[];
}

// DB에 저장된 유저의 데이터 전체. 요청 전후를 비교해 아무것도 바뀌지 않았는지 확인한다.
export async function savedData() {
  const [timers, characters, records] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM timers ORDER BY id'),
    env.DB.prepare('SELECT * FROM characters ORDER BY id'),
    env.DB.prepare('SELECT * FROM boss_records ORDER BY character_id, boss_id'),
  ]);
  return { timers: timers!.results, characters: characters!.results, records: records!.results };
}

export async function runSql(text: string) {
  await env.DB.prepare(text).run();
}

export async function cooldownOf(bossId: string) {
  const { content } = await send('GET /timer');
  return content.bosses.find((boss: { id: string }) => boss.id === bossId).cooldownMinutes * MINUTE;
}

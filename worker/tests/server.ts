// 서버에 요청을 보내고 DB에 남은 것을 읽는 방법을 모아 둔다.

import { env } from 'cloudflare:workers';
import { vi } from 'vitest';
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

type Person = { id: string; username?: string; global_name?: string | null; avatar?: string | null; email?: string };

// 디스코드를 흉내 낸다. people은 일회용 코드마다 그 코드를 받은 사람이다. 코드는 한 번만 쓸 수 있다.
export function fakeDiscord(people: Record<string, Person>, { status = 200 } = {}) {
  const codes = new Map(Object.entries(people));
  const tokens = new Map<string, Person>();
  const requests: { url: string; headers: Headers; body: URLSearchParams }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as string, init as RequestInit);
    const body = new URLSearchParams(await request.text());
    requests.push({ url: request.url, headers: request.headers, body });
    if (status !== 200) return new Response('고장', { status });
    if (!request.url.endsWith('/oauth2/token')) {
      return Response.json(tokens.get(request.headers.get('Authorization') ?? '') ?? {});
    }
    const code = body.get('code') ?? '';
    const person = codes.get(code);
    if (!person) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    codes.delete(code);
    tokens.set(`Bearer discord-token-${code}`, person);
    return Response.json({ access_token: `discord-token-${code}` });
  });
  return requests;
}

export type Issue = { repo: string; title: string; body: string; headers: Headers };

// GitHub를 흉내 낸다. 만든 이슈를 모은다.
//   made: 이슈를 만든다   refused: 만들지 않겠다고 답한다   no_answer: 답이 오지 않는다
// 디스코드도 흉내 내므로, 로그인은 이 함수를 부르기 전에 한다.
// expiration: 봇 토큰의 만료 시각. GitHub가 답에 붙이는 모양 그대로 쓴다.
export function fakeGitHub(answer: 'made' | 'refused' | 'no_answer' = 'made', expiration?: string) {
  const issues: Issue[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as string, init as RequestInit);
    const repo = request.url.match(/^https:\/\/api\.github\.com\/repos\/(.+)\/issues$/)?.[1];
    if (!repo || request.method !== 'POST') return new Response('없는 주소', { status: 404 });
    if (answer === 'no_answer') throw new TypeError('Network connection lost');
    if (answer === 'refused') return Response.json({ message: 'Bad credentials' }, { status: 401 });
    const { title, body } = await request.json<{ title: string; body: string }>();
    issues.push({ repo, title, body, headers: request.headers });
    const headers = expiration ? { 'GitHub-Authentication-Token-Expiration': expiration } : undefined;
    return Response.json({ html_url: `https://github.com/${repo}/issues/${issues.length}` }, { status: 201, headers });
  });
  return issues;
}

// 디스코드 계정으로 로그인한 결과. 같은 id로 다시 부르면 같은 계정이다.
export async function logIn(id: string, editKey?: string, guestKey?: string) {
  const code = crypto.randomUUID();
  fakeDiscord({ [code]: { id, username: `user${id}` } });
  return (await send('POST /login', { body: { code, editKey, guestKey } })).content;
}

type Options = { token?: string; editKey?: string; guestKey?: string; body?: unknown; rawBody?: string; headers?: Record<string, string>; env?: Partial<Env> };
// 테스트에서 응답의 모양을 일일이 적지 않으려고 느슨하게 둔다.
type Answer = { status: number; code?: string; field?: string; deleteCount?: number; headers: Headers; content: any };

// route는 'POST /timer/record'처럼 쓴다.
export async function send(route: string, { token, editKey, guestKey, body, rawBody, headers, env: changedEnv }: Options = {}): Promise<Answer> {
  const [method = '', path = ''] = route.split(' ');
  const request = new Request(`https://api.example/api/v1${path}`, {
    method,
    headers: { 'CF-Connecting-IP': '192.0.2.1', ...(editKey !== undefined && { 'X-Edit-Key': editKey }), ...(guestKey !== undefined && { 'X-Guest-Key': guestKey }), ...(token !== undefined && { Authorization: `Bearer ${token}` }), ...headers },
    body: method === 'POST' ? (rawBody ?? JSON.stringify(body ?? {})) : undefined,
  }) as Parameters<typeof worker.fetch>[0];

  const limits = { TIMER_LIMIT: fakeLimit(), NEW_TIMER_LIMIT: fakeLimit(), GUEST_IP_LIMIT: fakeLimit(), ACCOUNT_IP_LIMIT: fakeLimit() };
  const response = await worker.fetch(request, { ...env, ...limits, ...changedEnv });
  const text = await response.text();
  const content = text === '' ? null : JSON.parse(text);
  return { status: response.status, ...content?.error, headers: response.headers, content };
}

export async function createTimer(createRequestId: string = crypto.randomUUID()): Promise<string> {
  return (await send('POST /timer/new', { body: { createRequestId } })).content.editKey;
}

export const newCharacter = (nickname = '닉네임1', createRequestId: string = crypto.randomUUID()) => ({ createRequestId, nickname });

// 타이머의 주인. 글자만 주면 수정 키로 본다.
type Owner = string | { token: string };
const keyOf = (owner: Owner) => (typeof owner === 'string' ? { editKey: owner } : { token: owner.token });

// 새 캐릭터를 저장하고 번호를 돌려준다.
export async function createCharacter(owner: Owner, nickname = '닉네임1'): Promise<number> {
  return (await send('POST /timer/character/new', { ...keyOf(owner), body: newCharacter(nickname) })).content.characterId;
}

// 닉네임마다 캐릭터를 하나씩 만들고 자쿰을 기록한다.
export async function fillTimer(owner: Owner, nicknames: string[]) {
  for (const nickname of nicknames) {
    const characterId = await createCharacter(owner, nickname);
    await send('POST /timer/record', { ...keyOf(owner), body: { characterId, bossId: 'zakum' } });
  }
}

export async function loadCharacters(owner: Owner) {
  const { content } = await send('GET /timer', keyOf(owner));
  return content.timer.characters as { id: number; createRequestId: string; nickname: string; records: Record<string, number>; extraRecords: Record<string, Record<string, number>>; hiddenBosses: string[]; itemSlots: ItemSlots; hiddenItems: string[] }[];
}

export type ItemSlots = Record<string, Record<string, { name: string | null; optionId: string | null; usedAt: number | null }>>;

// DB에 저장된 유저의 데이터 전체. 요청 전후를 비교해 아무것도 바뀌지 않았는지 확인한다.
export async function savedData() {
  const [accounts, timers, characters, records, permissions, hidden, itemSlots, hiddenItems, hiddenEvents] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM accounts ORDER BY id'),
    env.DB.prepare('SELECT * FROM timers ORDER BY id'),
    env.DB.prepare('SELECT * FROM characters ORDER BY id'),
    env.DB.prepare('SELECT * FROM boss_records ORDER BY character_id, boss_id, entry_no'),
    env.DB.prepare('SELECT * FROM read_permissions ORDER BY rowid'),
    env.DB.prepare('SELECT * FROM hidden_bosses ORDER BY character_id, boss_id'),
    env.DB.prepare('SELECT * FROM item_slots ORDER BY character_id, item_id, slot_no'),
    env.DB.prepare('SELECT * FROM hidden_items ORDER BY character_id, item_id'),
    env.DB.prepare('SELECT * FROM hidden_events ORDER BY character_id, event_id'),
  ]);
  return { accounts: accounts!.results, timers: timers!.results, characters: characters!.results, records: records!.results, permissions: permissions!.results, hidden: hidden!.results, itemSlots: itemSlots!.results, hiddenItems: hiddenItems!.results, hiddenEvents: hiddenEvents!.results };
}

export async function runSql(text: string) {
  await env.DB.prepare(text).run();
}

export async function cooldownOf(bossId: string) {
  const { content } = await send('GET /timer');
  return content.bosses.find((boss: { id: string }) => boss.id === bossId).cooldownMinutes * MINUTE;
}

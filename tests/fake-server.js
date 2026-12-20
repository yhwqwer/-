// 브라우저의 요청에 답하는 가짜 서버. 주고받는 모양은 docs/타이머-공유-및-저장/api.md와 같다.
// 저장 규칙은 화면 테스트에 필요한 만큼만 흉내 낸다. 진짜 규칙은 worker/tests/가 확인한다.

import { MAX_CHARACTERS } from '../js/timer-rules.js';

export const BOSSES = [
  { id: 'papulatus', name: '파풀라투스', cooldownMinutes: 1440 },
  { id: 'pianus', name: '피아누스', cooldownMinutes: 10080 },
  { id: 'zakum', name: '일반자쿰', cooldownMinutes: 1440 },
];

// 다음 요청에 정상으로 답하지 않게 할 때 plan()에 넣는다.
export const down = { name: 'down' }; // 서버에 닿지 않았다. 저장되지 않는다.
export const lost = { name: 'lost' }; // 저장했지만 응답이 끊겼다.
export const silent = { name: 'silent' }; // 저장하지 않고 답도 하지 않는다.
export const reject = (code, details) => ({ name: 'answer', status: 400, body: { error: { code, ...details } } });
export const answer = (status, body) => ({ name: 'answer', status, body }); // body가 글자면 JSON이 아닌 응답이다.
// 처리는 바로 하고 응답만 늦춘다. release()를 부르면 응답이 도착한다.
// after를 넣으면 처리하지 않고 기다렸다가 그 답을 준다.
export function hold(after = null) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  return { name: 'hold', released, release, after };
}

export function createFakeServer({ now, bosses = BOSSES }) {
  const timers = new Map(); // 수정 키 → { createRequestId, characters }
  const accounts = new Map(); // 디스코드가 준 코드 → { name, avatarUrl, version, characters }. 테스트에서는 코드 하나가 한 사람이다.
  const requests = [];
  const plans = new Map(); // 주소 → 다음 요청들에 쓸 답
  let always = null;
  let lastId = 0;
  let newToken = null;

  // who: { token, editKey }. 둘 다 있으면 토큰만 본다.
  function accountOf({ token }) {
    const [code, version] = token?.split('/') ?? [];
    const account = accounts.get(code);
    return account?.version === Number(version) ? account : fail('login_expired');
  }
  const own = (who) => (who.token ? accountOf(who) : timers.get(who.editKey) ?? fail('no_permission'));
  function content(who) {
    const account = who.token ? accountOf(who) : null;
    return {
      account: account && { name: account.name, avatarUrl: account.avatarUrl },
      bosses,
      timer: who.token || who.editKey ? { characters: own(who).characters } : null,
    };
  }
  const findCharacter = (who, { characterId }) => own(who).characters.find(({ id }) => id === characterId) ?? fail('character_gone');

  // 이 브라우저의 캐릭터를 계정 뒤에 더하고, 수정 키를 쓸 수 없게 한다.
  function moveToAccount(account, editKey) {
    account.characters.push(...timers.get(editKey)?.characters ?? []);
    timers.delete(editKey);
  }

  const routes = {
    'GET /timer': (who) => content(who),
    'POST /timer/new'(_, { createRequestId }) {
      const made = [...timers].find(([, timer]) => timer.createRequestId === createRequestId);
      const editKey = made?.[0] ?? crypto.randomUUID();
      if (!made) timers.set(editKey, { createRequestId, characters: [] });
      return { editKey };
    },
    'POST /timer/import'(who, { characters }) {
      const timer = own(who);
      const isSaved = ({ createRequestId }) => timer.characters.some((character) => character.createRequestId === createRequestId);
      if (!characters.some(isSaved)) timer.characters.push(...characters.map((character) => ({ id: ++lastId, ...character })));
      return content(who);
    },
    'POST /timer/record'(who, body) {
      const character = findCharacter(who, body);
      const clearedAt = body.clearedAt ?? now();
      character.records[body.bossId] = clearedAt;
      return { characterId: character.id, clearedAt };
    },
    'POST /timer/record/reset'(who, body) {
      delete findCharacter(who, body).records[body.bossId];
    },
    'POST /timer/character/new'(who, { createRequestId, nickname }) {
      const { characters } = own(who);
      let character = characters.find((existing) => existing.createRequestId === createRequestId);
      if (!character) characters.push(character = { id: ++lastId, createRequestId, nickname, records: {} });
      return { characterId: character.id, nickname: character.nickname };
    },
    'POST /timer/character/rename'(who, body) {
      const character = findCharacter(who, body);
      character.nickname = body.nickname;
      return { characterId: character.id, nickname: character.nickname };
    },
    'POST /timer/character/delete'(who, { characterId }) {
      const timer = own(who);
      timer.characters = timer.characters.filter(({ id }) => id !== characterId);
    },
    'POST /login'(_, { code, editKey }) {
      if (!accounts.has(code)) accounts.set(code, { name: `${code}의 이름`, avatarUrl: null, version: 1, characters: [] });
      const account = accounts.get(code);
      const here = timers.get(editKey)?.characters.length ?? 0;
      const mustAsk = here > 0 && account.characters.length > 0;
      if (!mustAsk) moveToAccount(account, editKey);
      const token = `${code}/${account.version}`;
      return { token, ...content({ token }), askMerge: mustAsk ? { characterCount: here } : null };
    },
    'POST /account/merge'(who, { editKey, merge }) {
      const account = accountOf(who);
      const deleteCount = account.characters.length + (timers.get(editKey)?.characters.length ?? 0) - MAX_CHARACTERS;
      if (merge && deleteCount > 0) fail('too_many_characters', { deleteCount });
      if (merge) moveToAccount(account, editKey);
      timers.delete(editKey);
      return content(who);
    },
    'POST /account/logout-all'(who) {
      accountOf(who).version += 1;
    },
    'POST /account/delete'(who) {
      accountOf(who);
      accounts.delete(who.token.split('/')[0]);
    },
  };

  function handle(route, who, body) {
    try {
      const result = routes[route](who, body);
      return result ? makeResponse(200, result) : makeResponse(204);
    } catch (error) {
      if (error instanceof Rejection) return makeResponse(400, { error: { code: error.message, ...error.details } });
      throw error;
    }
  }

  return {
    timers,
    accounts,
    requests,
    setBosses(changed) { bosses = changed; },
    // 이 주소로 오는 다음 요청들에 쓸 답. 하나씩 쓰고, 다 쓰면 정상으로 답한다.
    plan: (route, ...answers) => plans.set(route, answers),
    // 성공한 다음 응답에 새 로그인 토큰을 붙인다.
    giveNewToken: (token) => { newToken = token; },
    // 모든 요청에 쓸 답. null이면 정상으로 답한다.
    planAll: (how) => { always = how; },
    // 이 주소로 온 요청의 내용
    sent: (route) => requests.filter((request) => request.route === route).map((request) => request.body),
    saves: () => requests.filter(({ route }) => route.startsWith('POST')),

    async fetch(address, { method, headers, body, signal, keepalive }) {
      const route = `${method} ${new URL(address).pathname.replace('/api/v1', '')}`;
      const token = headers.Authorization?.replace('Bearer ', '') ?? null;
      const request = { route, editKey: headers['X-Edit-Key'] ?? null, token, body: body ? JSON.parse(body) : null, keepalive };
      requests.push(request);

      let how = plans.get(route)?.shift() ?? always;
      if (how?.after) {
        await how.released;
        how = how.after;
      }
      if (how === down) throw new TypeError('Failed to fetch');
      if (how === silent) return new Promise((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
      if (how?.name === 'answer') return makeResponse(how.status, how.body);

      const response = handle(route, request, request.body);
      if (newToken) response.headers.set('X-New-Token', newToken);
      newToken = null;
      if (how === lost) throw new TypeError('Failed to fetch');
      await how?.released;
      return response;
    },
  };
}

class Rejection extends Error {
  constructor(code, details) {
    super(code);
    this.details = details;
  }
}
const fail = (code, details) => { throw new Rejection(code, details); };

// 응답을 만든 뒤에 서버의 내용이 바뀌어도 응답은 그대로여야 하므로 글자로 바꿔 둔다.
function makeResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? null);
  return { status, ok: status >= 200 && status < 300, headers: new Headers(), json: async () => JSON.parse(text) };
}

// 브라우저의 요청에 답하는 가짜 서버. 주고받는 모양은 docs/타이머-공유-및-저장/api.md와 같다.
// 저장 규칙은 화면 테스트에 필요한 만큼만 흉내 낸다. 진짜 규칙은 worker/tests/가 확인한다.

export const BOSSES = [
  { id: 'papulatus', name: '파풀라투스', cooldownMinutes: 1440 },
  { id: 'pianus', name: '피아누스', cooldownMinutes: 10080 },
  { id: 'zakum', name: '일반자쿰', cooldownMinutes: 1440 },
];

// 다음 요청에 정상으로 답하지 않게 할 때 plan()에 넣는다.
export const down = { name: 'down' }; // 서버에 닿지 않았다. 저장되지 않는다.
export const lost = { name: 'lost' }; // 저장했지만 응답이 끊겼다.
export const silent = { name: 'silent' }; // 저장하지 않고 답도 하지 않는다.
export const reject = (code, field) => ({ name: 'answer', status: 400, body: { error: { code, field } } });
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
  const requests = [];
  const plans = new Map(); // 주소 → 다음 요청들에 쓸 답
  let always = null;
  let lastId = 0;

  const own = (editKey) => timers.get(editKey) ?? fail('no_permission');
  const content = (editKey) => ({ account: null, bosses, timer: editKey ? { characters: own(editKey).characters } : null });

  const findCharacter = (editKey, { characterId }) => own(editKey).characters.find(({ id }) => id === characterId) ?? fail('character_gone');

  const routes = {
    'GET /timer': (editKey) => content(editKey),
    'POST /timer/new'(_, { createRequestId }) {
      const made = [...timers].find(([, timer]) => timer.createRequestId === createRequestId);
      const editKey = made?.[0] ?? crypto.randomUUID();
      if (!made) timers.set(editKey, { createRequestId, characters: [] });
      return { editKey };
    },
    'POST /timer/import'(editKey, { characters }) {
      const timer = own(editKey);
      const isSaved = ({ createRequestId }) => timer.characters.some((character) => character.createRequestId === createRequestId);
      if (!characters.some(isSaved)) timer.characters.push(...characters.map((character) => ({ id: ++lastId, ...character })));
      return content(editKey);
    },
    'POST /timer/record'(editKey, body) {
      const character = findCharacter(editKey, body);
      const clearedAt = body.clearedAt ?? now();
      character.records[body.bossId] = clearedAt;
      return { characterId: character.id, clearedAt };
    },
    'POST /timer/record/reset'(editKey, body) {
      delete findCharacter(editKey, body).records[body.bossId];
    },
    'POST /timer/character/new'(editKey, { createRequestId, nickname }) {
      const { characters } = own(editKey);
      let character = characters.find((existing) => existing.createRequestId === createRequestId);
      if (!character) characters.push(character = { id: ++lastId, createRequestId, nickname, records: {} });
      return { characterId: character.id, nickname: character.nickname };
    },
    'POST /timer/character/rename'(editKey, body) {
      const character = findCharacter(editKey, body);
      character.nickname = body.nickname;
      return { characterId: character.id, nickname: character.nickname };
    },
    'POST /timer/character/delete'(editKey, { characterId }) {
      const timer = own(editKey);
      timer.characters = timer.characters.filter(({ id }) => id !== characterId);
    },
  };

  function handle(route, editKey, body) {
    try {
      const result = routes[route](editKey, body);
      return result ? makeResponse(200, result) : makeResponse(204);
    } catch (error) {
      if (error instanceof Rejection) return makeResponse(400, { error: { code: error.message } });
      throw error;
    }
  }

  return {
    timers,
    requests,
    setBosses(changed) { bosses = changed; },
    // 이 주소로 오는 다음 요청들에 쓸 답. 하나씩 쓰고, 다 쓰면 정상으로 답한다.
    plan: (route, ...answers) => plans.set(route, answers),
    // 모든 요청에 쓸 답. null이면 정상으로 답한다.
    planAll: (how) => { always = how; },
    // 이 주소로 온 요청의 내용
    sent: (route) => requests.filter((request) => request.route === route).map((request) => request.body),
    saves: () => requests.filter(({ route }) => route.startsWith('POST')),

    async fetch(address, { method, headers, body, signal, keepalive }) {
      const route = `${method} ${new URL(address).pathname.replace('/api/v1', '')}`;
      const request = { route, editKey: headers['X-Edit-Key'] ?? null, body: body ? JSON.parse(body) : null, keepalive };
      requests.push(request);

      let how = plans.get(route)?.shift() ?? always;
      if (how?.after) {
        await how.released;
        how = how.after;
      }
      if (how === down) throw new TypeError('Failed to fetch');
      if (how === silent) return new Promise((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
      if (how?.name === 'answer') return makeResponse(how.status, how.body);

      const response = handle(route, request.editKey, request.body);
      if (how === lost) throw new TypeError('Failed to fetch');
      await how?.released;
      return response;
    },
  };
}

class Rejection extends Error {}
const fail = (code) => { throw new Rejection(code); };

// 응답을 만든 뒤에 서버의 내용이 바뀌어도 응답은 그대로여야 하므로 글자로 바꿔 둔다.
function makeResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? null);
  return { status, ok: status >= 200 && status < 300, json: async () => JSON.parse(text) };
}

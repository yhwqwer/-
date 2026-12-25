// 브라우저의 요청에 답하는 가짜 서버. 주고받는 모양은 docs/api.md와 같다.
// 저장 규칙은 화면 테스트에 필요한 만큼만 흉내 낸다. 진짜 규칙은 worker/tests/가 확인한다.

import { FIRST_NICKNAME, MAX_CHARACTERS } from '../js/timer-rules.js';

export const BOSSES = [
  { id: 'papulatus', name: '파풀라투스', cooldownMinutes: 1440 },
  { id: 'pianus', name: '피아누스', cooldownMinutes: 10080 },
  { id: 'zakum', name: '일반자쿰', cooldownMinutes: 1440 },
];

// 기간제 아이템 칸 (docs/기간제-아이템)
export const ITEMS = [
  { id: 'pet', name: '펫', slots: 3, namedSlots: true, image: 'water', options: [
    { id: 'water', name: '생명의 물', durationMinutes: 43200, image: 'water' },
    { id: 'premium-water', name: '프리미엄 생명의 물', durationMinutes: 129600, image: 'premium-water' },
  ] },
  { id: 'msw-ring', name: 'MSW 아바타 코디 반지', slots: 1, namedSlots: false, image: 'msw-ring-30', options: [
    { id: '30d', name: '30일권', durationMinutes: 43200, image: 'msw-ring-30' },
    { id: '90d', name: '90일권', durationMinutes: 129600, image: 'msw-ring-90' },
  ] },
  { id: 'pendant-slot', name: '펜던트 슬롯 늘리기', slots: 1, namedSlots: false, image: 'pendant-slot', options: [
    { id: '30d', name: '30일권', durationMinutes: 43200, image: 'pendant-slot' },
  ] },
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

// site: 초대 링크를 만들 때 쓰는 사이트의 첫 주소
export function createFakeServer({ now, site, bosses = BOSSES, items = ITEMS, events = [] }) {
  const timers = new Map(); // 수정 키 → { createRequestId, indexedDbError, characters }
  const accounts = new Map(); // 디스코드가 준 코드 → { name, avatarUrl, version, characters }. 테스트에서는 코드 하나가 한 사람이다.
  const movedIds = new Set(); // 계정으로 옮긴 타이머의 createRequestId
  const requests = [];
  const plans = new Map(); // 주소 → 다음 요청들에 쓸 답
  let always = null;
  const shares = new Map(); // 공유한 캐릭터의 번호 → { owner, address, inviteCode, viewers }. owner: 주인의 코드   viewers: 로그인한 사람은 코드, 아니면 읽기 키
  let lastId = 0;
  let newToken = null;
  const inquiries = new Map(); // 요청 ID → 만든 이슈의 주소

  // who: { token, editKey, guestKey }. 토큰이 있으면 토큰만 본다.
  function accountOf({ token }) {
    const [code, version] = token?.split('/') ?? [];
    const account = accounts.get(code);
    return account?.version === Number(version) ? account : fail('login_expired');
  }
  const own = (who) => (who.token ? accountOf(who) : timers.get(who.editKey) ?? fail('no_permission'));
  // 변경 번호 (docs/할-일/todo-design.md 3장). 바뀔 때마다 새 번호다. 예전 내용으로 돌아가도 예전 번호를 다시 쓰지 않는다.
  let lastRevision = 0;
  const revisions = new Map(); // 이벤트 목록이나 타이머 → { text, revision }
  function revisionOf(owner, value) {
    const text = JSON.stringify(value);
    if (revisions.get(owner)?.text !== text) revisions.set(owner, { text, revision: `1:${lastRevision += 1}` });
    return revisions.get(owner).revision;
  }
  // 할 일. known: 사이트가 보낸 변경 번호. 같으면 내용 대신 null을 준다.
  function eventContent(known) {
    const revision = revisionOf('events', events);
    return { revision, list: revision === known ? null : events };
  }
  function todoContent(owner, known) {
    const { characters } = owner;
    const byCharacter = Object.fromEntries(characters.filter(({ hiddenEvents = [] }) => hiddenEvents.length > 0).map(({ id, hiddenEvents }) => [id, { hiddenEvents }]));
    const revision = revisionOf(owner, byCharacter);
    return { revision, byCharacter: revision === known ? null : byCharacter };
  }
  // 할 일은 캐릭터가 아니라 todos에 담아 보낸다.
  const withoutTodos = (characters) => characters.map(({ hiddenEvents, ...character }) => character);
  function content(who, known = {}) {
    const account = who.token ? accountOf(who) : null;
    return {
      account: account && { name: account.name, avatarUrl: account.avatarUrl },
      bosses,
      items,
      events: eventContent(known.events),
      timer: who.token || who.editKey ? { characters: withoutTodos(own(who).characters), todos: todoContent(own(who), known.todos) } : null,
    };
  }
  const findCharacter = (who, { characterId }) => own(who).characters.find(({ id }) => id === characterId) ?? fail('character_gone');

  // 이 브라우저의 캐릭터를 계정 뒤에 더하고, 수정 키를 쓸 수 없게 한다.
  function moveToAccount(account, editKey) {
    if (timers.has(editKey)) movedIds.add(timers.get(editKey).createRequestId);
    account.characters.push(...timers.get(editKey)?.characters ?? []);
    timers.delete(editKey);
  }

  // ── 공유 ──
  const makeShareCode = () => `code${++lastId}x`.padEnd(22, 'x');
  const codeOf = ({ token }) => token.split('/')[0];
  // 캐릭터와 그 공유를 준다. characterId가 없으면 첫 캐릭터이고, 캐릭터가 없으면 만든다. 처음 공유하면 초대 링크를 만든다.
  function ownShare(who, { characterId = null } = {}) {
    const { characters } = accountOf(who);
    if (characterId === null && characters.length === 0) characters.push({ id: ++lastId, createRequestId: crypto.randomUUID(), nickname: FIRST_NICKNAME, records: {} });
    const character = characterId === null ? characters[0] : characters.find(({ id }) => id === characterId) ?? fail('character_gone');
    if (!shares.has(character.id)) shares.set(character.id, { owner: codeOf(who), address: makeShareCode(), inviteCode: makeShareCode(), viewers: new Set() });
    return { character, share: shares.get(character.id) };
  }
  const shareContent = ({ character, share }) => ({ characterId: character.id, name: character.nickname, inviteUrl: `${site}invite/?code=${share.inviteCode}`, viewerCount: share.viewers.size });
  const viewerOf = (who) => (who.token ? accountOf(who) && codeOf(who) : who.guestKey ?? fail('no_permission'));
  // 지운 캐릭터나 탈퇴한 주인의 공유는 없는 것과 같다.
  const sharedCharacterOf = (characterId, share) => accounts.get(share?.owner)?.characters.find(({ id }) => id === characterId);
  function sharedContent(who, [characterId, share] = []) {
    const character = sharedCharacterOf(characterId, share);
    if (character && who.token && share.owner === codeOf(who)) return { mine: true };
    if (!character || !share.viewers.has(viewerOf(who))) fail('no_permission');
    const { id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems } = character;
    return { address: share.address, name: nickname, bosses, items, timer: { characters: [{ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems }] } };
  }

  const routes = {
    'GET /timer': (who) => content(who, who.known), // 다른 요청에는 언제나 모두 준다
    'POST /timer/new'(_, { createRequestId, indexedDbError = null }) {
      const made = [...timers].find(([, timer]) => timer.createRequestId === createRequestId);
      if (movedIds.has(createRequestId)) fail('no_permission');
      const editKey = made?.[0] ?? crypto.randomUUID();
      if (!made) timers.set(editKey, { createRequestId, indexedDbError, characters: [] });
      return { editKey };
    },
    'POST /timer/import'(who, { characters }) {
      const timer = own(who);
      const isSaved = ({ createRequestId }) => timer.characters.some((character) => character.createRequestId === createRequestId);
      if (!characters.some(isSaved)) timer.characters.push(...characters.map((character) => ({ id: ++lastId, ...character })));
      return content(who);
    },
    // 첫 번째 입장 기록은 records에, 두 번째부터는 extraRecords에 둔다.
    'POST /timer/record'(who, body) {
      const character = findCharacter(who, body);
      const clearedAt = body.clearedAt ?? now();
      const entryNo = body.entryNo ?? 1;
      if (entryNo === 1) character.records[body.bossId] = clearedAt;
      else ((character.extraRecords ??= {})[body.bossId] ??= {})[entryNo] = clearedAt;
      return { characterId: character.id, entryNo, clearedAt };
    },
    // entryNo가 없으면 그 보스의 입장 기록을 모두 지운다.
    'POST /timer/record/reset'(who, body) {
      const character = findCharacter(who, body);
      if ((body.entryNo ?? 1) === 1) delete character.records[body.bossId];
      if (body.entryNo === undefined) delete character.extraRecords?.[body.bossId];
      else delete character.extraRecords?.[body.bossId]?.[body.entryNo];
    },
    // 가린 보스만 적어 둔다 (docs/보스-카드-가리기 H-13).
    'POST /timer/hidden'(who, body) {
      const character = findCharacter(who, body);
      // 아이템 칸도 같다 (docs/기간제-아이템 I-15)
      if (body.itemId !== undefined) {
        if (body.hidden && !items.some(({ id }) => id === body.itemId)) fail('item_gone');
        const others = (character.hiddenItems ?? []).filter((id) => id !== body.itemId);
        character.hiddenItems = body.hidden ? [...others, body.itemId] : others;
        return { characterId: character.id, itemId: body.itemId, hidden: body.hidden };
      }
      // 이벤트도 같다 (docs/할-일 D-8)
      if (body.eventId !== undefined) {
        if (body.hidden && !events.some(({ id }) => id === body.eventId)) fail('event_gone');
        const others = (character.hiddenEvents ?? []).filter((id) => id !== body.eventId);
        revisions.delete(own(who));
        character.hiddenEvents = body.hidden ? [...others, body.eventId] : others;
        return { characterId: character.id, eventId: body.eventId, hidden: body.hidden };
      }
      if (body.hidden && !bosses.some(({ id }) => id === body.bossId)) fail('boss_gone'); // H-15
      const others = (character.hiddenBosses ?? []).filter((id) => id !== body.bossId);
      character.hiddenBosses = body.hidden ? [...others, body.bossId] : others;
      return { characterId: character.id, bossId: body.bossId, hidden: body.hidden };
    },
    // 기간제 아이템. 자리마다 { name, optionId, usedAt }. 기록도 이름도 없으면 자리를 뺀다.
    'POST /timer/item/use'(who, body) {
      const slot = itemSlot(findCharacter(who, body), body);
      Object.assign(slot, { optionId: body.optionId, usedAt: body.usedAt ?? now() });
      return { characterId: body.characterId, itemId: body.itemId, slotNo: body.slotNo, optionId: slot.optionId, usedAt: slot.usedAt };
    },
    'POST /timer/item/reset'(who, body) {
      const character = findCharacter(who, body);
      Object.assign(itemSlot(character, body), { optionId: null, usedAt: null });
      dropEmptySlot(character, body);
    },
    'POST /timer/item/name'(who, body) {
      const character = findCharacter(who, body);
      const name = body.name.trim() || null;
      itemSlot(character, body).name = name;
      dropEmptySlot(character, body);
      return { characterId: body.characterId, itemId: body.itemId, slotNo: body.slotNo, name };
    },
    'POST /timer/character/new'(who, { createRequestId, nickname }) {
      const { characters } = own(who);
      let character = characters.find((existing) => existing.createRequestId === createRequestId);
      if (!character) characters.push(character = { id: ++lastId, createRequestId, nickname, records: {}, itemSlots: {} });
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
      shares.delete(characterId);
    },
    'POST /share': (who, body) => shareContent(ownShare(who, body)),
    'POST /share/new-invite'(who, body) {
      const found = ownShare(who, body);
      found.share.inviteCode = makeShareCode();
      return shareContent(found);
    },
    'POST /share/reset'(who, body) {
      const found = ownShare(who, body);
      Object.assign(found.share, { address: makeShareCode(), inviteCode: makeShareCode(), viewers: new Set() });
      return shareContent(found);
    },
    'POST /shared/join'(who, { inviteCode }) {
      const viewer = viewerOf(who);
      const found = [...shares].find(([id, share]) => share.inviteCode === inviteCode && sharedCharacterOf(id, share)) ?? fail('invite_invalid');
      if (viewer !== found[1].owner) found[1].viewers.add(viewer);
      return sharedContent(who, found);
    },
    'GET /shared/{address}': (who, _, address) => sharedContent(who, [...shares].find(([, share]) => share.address === address)),
    'GET /shared'(who) {
      const viewer = viewerOf(who);
      const listed = [...shares].filter(([id, share]) => share.viewers.has(viewer) && sharedCharacterOf(id, share));
      return { timers: listed.map(([id, share]) => ({ address: share.address, name: sharedCharacterOf(id, share).nickname })) };
    },
    'POST /shared/remove'(who, { address }) {
      [...shares.values()].find((share) => share.address === address)?.viewers.delete(viewerOf(who));
    },
    'POST /login'(_, { code, editKey, guestKey }) {
      if (!accounts.has(code)) accounts.set(code, { name: `${code}의 이름`, avatarUrl: null, version: 1, characters: [] });
      const account = accounts.get(code);
      const here = timers.get(editKey)?.characters.length ?? 0;
      const mustAsk = here > 0 && account.characters.length > 0;
      if (!mustAsk) moveToAccount(account, editKey);
      for (const { owner, viewers } of shares.values()) if (viewers.delete(guestKey) && owner !== code) viewers.add(code);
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
    'POST /inquiry'(who, { requestId, text }) {
      accountOf(who);
      if (!inquiries.has(requestId)) inquiries.set(requestId, { issueUrl: `https://github.com/yhwqwer/-/issues/${inquiries.size + 1}`, text });
      return { issueUrl: inquiries.get(requestId).issueUrl };
    },
    'POST /account/delete'(who) {
      accountOf(who);
      accounts.delete(who.token.split('/')[0]);
    },
  };

  function itemSlot(character, { itemId, slotNo }) {
    return ((character.itemSlots ??= {})[itemId] ??= {})[slotNo] ??= { name: null, optionId: null, usedAt: null };
  }
  function dropEmptySlot(character, { itemId, slotNo }) {
    const slots = character.itemSlots[itemId];
    if (slots[slotNo].name === null && slots[slotNo].usedAt === null) delete slots[slotNo];
    if (Object.keys(slots).length === 0) delete character.itemSlots[itemId];
  }

  function handle(route, who, body) {
    const [, address] = route.match(/^GET \/shared\/(.+)$/) ?? [];
    try {
      const result = routes[address ? 'GET /shared/{address}' : route](who, body, address);
      return result ? makeResponse(200, result) : makeResponse(204);
    } catch (error) {
      if (error instanceof Rejection) return makeResponse(400, { error: { code: error.message, ...error.details } });
      throw error;
    }
  }

  return {
    timers,
    accounts,
    inquiries,
    requests,
    // 계정을 만들고 첫 캐릭터를 공유해 둔다. 공유 내용({ owner, address, inviteCode, viewers })을 준다.
    addShare(code, { nicknames = ['달빛궁수'] } = {}) {
      const characters = nicknames.map((nickname) => ({ id: ++lastId, createRequestId: crypto.randomUUID(), nickname, records: { zakum: now() } }));
      accounts.set(code, { name: `${code}의 이름`, avatarUrl: null, version: 1, characters });
      return ownShare({ token: `${code}/1` }).share;
    },
    shares,
    // addShare로 만든 계정에 캐릭터를 더하고 그 캐릭터도 공유해 둔다.
    shareMore(code, nickname) {
      const character = { id: ++lastId, createRequestId: crypto.randomUUID(), nickname, records: { zakum: now() } };
      accounts.get(code).characters.push(character);
      return ownShare({ token: `${code}/1` }, { characterId: character.id }).share;
    },
    setBosses(changed) { bosses = changed; },
    setItems(changed) { items = changed; },
    setEvents(changed) { events = changed; },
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
      const known = { events: headers['X-Event-Revision'], todos: headers['X-Todo-Revision'] };
      const request = { route, known, editKey: headers['X-Edit-Key'] ?? null, guestKey: headers['X-Guest-Key'] ?? null, token, body: body ? JSON.parse(body) : null, keepalive };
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

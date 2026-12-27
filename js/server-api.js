// 서버에 요청을 보낸다. 저장 실패는 두 가지뿐이다 (요구사항 3.1).
//   Rejected     거절. 우리 서버가 이유(code)를 알려 줬다.
//   Unconfirmed  확인 못 함. 연결이 끊겼거나 서버에 오류가 났다. 저장됐는지 알 수 없다.
//
//   OwnerChanged  답을 기다리는 사이에 로그인하거나 로그아웃했다. 답은 이제 보지 않는 타이머의 내용이므로 화면에 쓰지 않는다.

const TIMEOUT = 5000;

export class Rejected extends Error {
  constructor({ code, field, deleteCount }) {
    super(code);
    this.code = code;
    this.field = field; // 입력값이 잘못됐을 때 어느 값인지
    this.deleteCount = deleteCount; // 합치려면 지워야 하는 캐릭터 수
  }
}

export class Unconfirmed extends Error {}

export class OwnerChanged extends Error {}

export function createServerApi({ address, fetch, storage }) {
  async function request({ login, editKey, guestKey }, method, path, body, revisions = {}) {
    const headers = {};
    if (login) headers.Authorization = `Bearer ${login.token}`;
    else if (editKey) headers['X-Edit-Key'] = editKey;
    else if (guestKey) headers['X-Guest-Key'] = guestKey;
    if (body) headers['Content-Type'] = 'application/json';
    if (revisions.events) headers['X-Event-Revision'] = revisions.events;
    if (revisions.todos) headers['X-Todo-Revision'] = revisions.todos;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT);
    try {
      const response = await fetch(`${address}/api/v1${path}`, {
        method,
        headers,
        body: body && JSON.stringify(body),
        keepalive: method === 'POST', // 페이지를 닫아도 저장 요청은 끝까지 보낸다 (3.3)
        signal: controller.signal,
      });
      const content = response.status === 204 ? null : await response.json();
      const newToken = response.headers.get('X-New-Token'); // 하루가 지난 토큰을 보내면 새 토큰을 준다 (L-2)
      if (newToken && login) storage.renewToken(login.id, newToken);
      if (response.ok) return content;
      // HTTP 숫자로 판단하지 않는다. Cloudflare도 429를 보낼 수 있다.
      if (content?.error?.code) throw new Rejected(content.error);
      throw new Unconfirmed(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Rejected) throw error;
      throw new Unconfirmed('서버의 답을 받지 못함', { cause: error });
    } finally {
      clearTimeout(timeout);
    }
  }

  // 저장됐는지 확인하지 못하면 같은 내용을 한 번만 다시 보낸다. 서버는 같은 저장이 두 번 와도 중복해서 만들지 않는다 (3.2).
  async function save(sender, path, body) {
    try {
      return await request(sender, 'POST', path, body);
    } catch (error) {
      if (!(error instanceof Unconfirmed)) throw error;
      return request(sender, 'POST', path, body);
    }
  }

  // 모든 로그인을 끊는 요청. 다시 보냈을 때 로그인이 풀렸다고 하면, 응답을 받지 못한 앞의 요청이 처리된 것으로 본다.
  // mustBeSure: 그 전에 이미 로그인이 풀려 있었을 수도 있으므로 처리됐다고 하지 않는다.
  async function endLogins(sender, path, { mustBeSure }) {
    try {
      await request(sender, 'POST', path);
    } catch (error) {
      if (!(error instanceof Unconfirmed)) throw error;
      await request(sender, 'POST', path).catch((second) => {
        if (second.code !== 'login_expired') throw second;
        if (mustBeSure) throw new Unconfirmed('처리돼서 로그인이 풀렸는지 알 수 없음', { cause: second });
      });
    }
  }

  return {
    // 지금의 로그인 토큰과 수정 키로 요청을 보낸다. 다시 보내거나 순서를 기다리는 사이에 로그인이나 로그아웃을 해도
    // 다른 타이머에 보내지 않도록, 버튼을 누른 순간에 한 번 부르고 끝까지 쓴다.
    current() {
      const sender = { login: storage.readLogin(), editKey: storage.readEditKey() };
      const viewer = { login: sender.login, guestKey: storage.readGuestKey() }; // 공유받은 타이머를 볼 때
      const owner = storage.readOwner();
      // 답을 받은 뒤에도 readWho의 값이 그대로인지 확인한다.
      const watch = (readWho) => {
        const before = readWho();
        return async (answer) => {
          try {
            return await answer;
          } finally {
            if (readWho() !== before) throw new OwnerChanged();
          }
        };
      };
      const own = watch(storage.readOwner);
      const view = watch(storage.readViewer);

      return {
        owner,
        editKey: sender.editKey,
        guestKey: viewer.guestKey,

        // revisions: 사본에 있는 할 일의 변경 번호 (known-todos.js). 바뀌지 않은 것은 서버가 null로 답한다.
        loadTimer: (revisions) => own(request(sender, 'GET', '/timer', undefined, revisions)),
        importCharacters: (characters) => own(save(sender, '/timer/import', { characters })),
        // clearedAt이 없으면 서버 시각으로 저장한다 (T-7).
        saveRecord: (characterId, bossId, entryNo, clearedAt) => own(save(sender, '/timer/record', { characterId, bossId, entryNo, clearedAt })),
        // entryNo가 null이면 그 보스의 입장 기록을 모두 지운다 (B-4).
        resetRecord: (characterId, bossId, entryNo) => own(save(sender, '/timer/record/reset', { characterId, bossId, entryNo: entryNo ?? undefined })),
        // hidden이 true면 가리고, false면 다시 보이게 한다 (docs/보스-카드-가리기 H-1).
        saveHidden: (characterId, bossId, hidden) => own(save(sender, '/timer/hidden', { characterId, bossId, hidden })),
        saveHiddenItem: (characterId, itemId, hidden) => own(save(sender, '/timer/hidden', { characterId, itemId, hidden })),
        saveHiddenEvent: (characterId, eventId, hidden) => own(save(sender, '/timer/hidden', { characterId, eventId, hidden })),
        // 기간제 아이템 (docs/기간제-아이템). usedAt이 없으면 서버 시각으로 저장한다. name이 빈 글자면 이름을 지운다.
        useItem: (characterId, itemId, slotNo, optionId, usedAt) => own(save(sender, '/timer/item/use', { characterId, itemId, slotNo, optionId, usedAt })),
        resetItem: (characterId, itemId, slotNo) => own(save(sender, '/timer/item/reset', { characterId, itemId, slotNo })),
        nameItemSlot: (characterId, itemId, slotNo, name) => own(save(sender, '/timer/item/name', { characterId, itemId, slotNo, name })),
        createCharacter: (createRequestId, nickname) => own(save(sender, '/timer/character/new', { createRequestId, nickname })),
        renameCharacter: (characterId, nickname) => own(save(sender, '/timer/character/rename', { characterId, nickname })),
        deleteCharacter: (characterId) => own(save(sender, '/timer/character/delete', { characterId })),
        // merge: true면 합치고, false면 이 브라우저의 기록을 지운다.
        mergeTimers: (merge) => own(save(sender, '/account/merge', { editKey: sender.editKey, merge })),
        logOutEverywhere: () => own(endLogins(sender, '/account/logout-all', { mustBeSure: false })),
        deleteAccount: () => own(endLogins(sender, '/account/delete', { mustBeSure: true })),

        // 셋 모두 그 캐릭터의 공유 내용(characterId, name, inviteUrl, viewerCount)을 준다.
        // characterId가 null이면 서버가 첫 캐릭터를 고른다 (S-1).
        openShare: (characterId) => own(save(sender, '/share', { characterId })),
        makeNewInvite: (characterId) => own(save(sender, '/share/new-invite', { characterId })),
        resetShare: (characterId) => own(save(sender, '/share/reset', { characterId })),

        // guestKey: 로그인하지 않았을 때 쓸 읽기 키
        joinTimer: (inviteCode, guestKey) => view(save({ ...viewer, guestKey }, '/shared/join', { inviteCode })),
        loadSharedTimer: (address) => view(request(viewer, 'GET', `/shared/${address}`)),
        loadSharedTimers: () => view(request(viewer, 'GET', '/shared')),
        leaveTimer: (address) => view(save(viewer, '/shared/remove', { address })),

        // 문의 (docs/문의). 같은 요청 ID로 다시 보내도 이슈는 하나다.
        sendInquiry: (requestId, text) => save(sender, '/inquiry', { requestId, text }),

        // 이 둘은 답을 받아야 쓸 타이머가 정해진다.
        // indexedDbError: IndexedDB를 쓰지 못하는 유저가 얼마나 있는지 세려고 함께 보낸다. 쓸 수 있으면 null이고 보내지 않는다.
        createTimer: (createRequestId, indexedDbError) => save(sender, '/timer/new', { createRequestId, indexedDbError: indexedDbError ?? undefined }),
        // 디스코드의 코드는 한 번만 쓸 수 있으므로 다시 보내지 않는다 (5.1).
        logIn: (code) => request(sender, 'POST', '/login', { code, editKey: sender.editKey, guestKey: viewer.guestKey }),
      };
    },
  };
}

// 서버에 요청을 보낸다. 실패는 두 가지뿐이다 (요구사항 3.1).
//   Rejected     거절. 우리 서버가 이유(code)를 알려 줬다.
//   Unconfirmed  확인 못 함. 연결이 끊겼거나 서버에 오류가 났다. 저장됐는지 알 수 없다.

const TIMEOUT = 5000;

export class Rejected extends Error {
  constructor(code, field) {
    super(code);
    this.code = code;
    this.field = field; // 입력값이 잘못됐을 때 어느 값인지
  }
}

export class Unconfirmed extends Error {}

// readEditKey: 다른 탭에서 바뀔 수 있으므로 요청할 때마다 읽는다.
export function createServerApi({ address, fetch, readEditKey }) {
  async function request(method, path, body) {
    const headers = {};
    const editKey = readEditKey();
    if (editKey) headers['X-Edit-Key'] = editKey;
    if (body) headers['Content-Type'] = 'application/json';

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
      if (response.ok) return content;
      // HTTP 숫자로 판단하지 않는다. Cloudflare도 429를 보낼 수 있다.
      if (content?.error?.code) throw new Rejected(content.error.code, content.error.field);
      throw new Unconfirmed(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Rejected) throw error;
      throw new Unconfirmed('서버의 답을 받지 못함', { cause: error });
    } finally {
      clearTimeout(timeout);
    }
  }

  // 저장됐는지 확인하지 못하면 같은 내용을 한 번만 다시 보낸다. 서버는 같은 저장이 두 번 와도 중복해서 만들지 않는다 (3.2).
  async function save(path, body) {
    try {
      return await request('POST', path, body);
    } catch (error) {
      if (error instanceof Rejected) throw error;
      return request('POST', path, body);
    }
  }

  return {
    loadTimer: () => request('GET', '/timer'),
    createTimer: (createRequestId) => save('/timer/new', { createRequestId }),
    importCharacters: (characters) => save('/timer/import', { characters }),
    saveRecord: (characterId, bossId, clearedAt) => save('/timer/record', { characterId, bossId, clearedAt }),
    resetRecord: (characterId, bossId) => save('/timer/record/reset', { characterId, bossId }),
    createCharacter: (createRequestId, nickname) => save('/timer/character/new', { createRequestId, nickname }),
    renameCharacter: (characterId, nickname) => save('/timer/character/rename', { characterId, nickname }),
    deleteCharacter: (characterId) => save('/timer/character/delete', { characterId }),
  };
}

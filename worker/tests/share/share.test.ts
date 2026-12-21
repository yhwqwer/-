import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import { FIRST_NICKNAME } from '../../../js/timer-rules.js';
import { createCharacter, createTimer, fillTimer, loadCharacters, logIn, runSql, savedData, send } from '../server';

// 디스코드 ID
const OWNER = '1000';
const VIEWER = '2000';
const OTHER = '3000';

type Person = { token?: string; guestKey?: string };
const guest = (): Person => ({ guestKey: crypto.randomUUID() });
const keyOf = ({ token, guestKey }: Person) => ({ token, guestKey });

const share = async (owner: { token: string }, change = '', body = {}) => (await send(`POST /share${change}`, { token: owner.token, body })).content;
const codeOf = (inviteUrl: string) => new URL(inviteUrl).searchParams.get('code')!;
const join = (person: Person, inviteUrl: string) => send('POST /shared/join', { ...keyOf(person), body: { inviteCode: codeOf(inviteUrl) } });
const open = (person: Person, address: string) => send(`GET /shared/${address}`, keyOf(person));
const list = async (person: Person) => (await send('GET /shared', keyOf(person))).content.timers as { address: string; name: string }[];
const nicknamesOf = (content: { timer: { characters: { nickname: string }[] } }) => content.timer.characters.map(({ nickname }) => nickname);

// 캐릭터가 둘 있는 타이머의 첫 캐릭터를 공유하고, 초대 링크로 한 사람이 들어온다.
async function prepare(person: Person = guest()) {
  const owner = await logIn(OWNER);
  await fillTimer(owner, ['달빛궁수', '힐러순이']);
  const [first, second] = await loadCharacters(owner);
  const { inviteUrl } = await share(owner, '', { characterId: first!.id });
  const { address } = (await join(person, inviteUrl)).content;
  return { owner, person, inviteUrl, address, first: first!.id, second: second!.id };
}

describe('공유하기', () => {
  test('341: 캐릭터마다 초대 링크가 따로 있고, 캐릭터를 고르지 않으면 첫 캐릭터다', async () => {
    const { owner, first, second, inviteUrl } = await prepare();
    const shown = await share(owner, '', { characterId: second });
    expect(shown).toMatchObject({ characterId: second, name: '힐러순이', viewerCount: 0 });
    expect(shown.inviteUrl).not.toBe(inviteUrl);
    expect(await share(owner)).toEqual({ characterId: first, name: '달빛궁수', inviteUrl, viewerCount: 1 });
    for (const change of ['', '/new-invite', '/reset']) {
      const answer = await send(`POST /share${change}`, { token: owner.token, rawBody: '' });
      expect([answer.status, answer.content.characterId], `${change}: 예전 탭은 내용 없이 보낸다`).toEqual([200, first]);
    }
    expect(await share(owner, '', { characterId: second }), '공유 화면을 열 때마다 초대 링크가 바뀌면 이미 보낸 링크를 쓸 수 없다').toEqual(shown);
  });

  test('327: 이름은 그 캐릭터의 닉네임이고, 닉네임을 바꾸면 공유받은 사람에게도 바뀐다', async () => {
    const { owner, person, address, first } = await prepare();
    await send('POST /timer/character/rename', { token: owner.token, body: { characterId: first, nickname: '바꿈' } });
    expect((await share(owner, '', { characterId: first })).name).toBe('바꿈');
    expect(await list(person)).toMatchObject([{ address, name: '바꿈' }]);
    expect((await open(person, address)).content).toMatchObject({ name: '바꿈', timer: { characters: [{ nickname: '바꿈' }] } });
  });

  test('318: 캐릭터가 없는 계정이 공유하면 첫 캐릭터를 하나만 만들어 공유하고, 나중에 추가한 캐릭터는 보이지 않는다', async () => {
    const owner = await logIn(OWNER);
    const [{ name, inviteUrl }] = await Promise.all([share(owner), share(owner)]);
    await share(owner);
    expect(name).toBe(FIRST_NICKNAME);
    const person = guest();
    const { content } = await join(person, inviteUrl);
    expect(content.timer.characters).toMatchObject([{ nickname: FIRST_NICKNAME, records: {} }]);
    await createCharacter(owner, '나중에');
    expect(nicknamesOf((await open(person, content.address)).content)).toEqual([FIRST_NICKNAME]);
    expect((await savedData()).timers).toHaveLength(1);
  });

  test('313: 공유한 캐릭터를 지우면 공유받은 사람은 볼 수 없고, 다른 캐릭터의 공유는 그대로다', async () => {
    const { owner, person, address, inviteUrl, first, second } = await prepare();
    const other = guest();
    const { address: secondAddress } = (await join(other, (await share(owner, '', { characterId: second })).inviteUrl)).content;
    await send('POST /timer/character/delete', { token: owner.token, body: { characterId: first } });
    expect((await open(person, address)).code).toBe('no_permission');
    expect((await join(person, inviteUrl)).code).toBe('invite_invalid');
    expect(await list(person)).toEqual([]);
    expect(nicknamesOf((await open(other, secondAddress)).content)).toEqual(['힐러순이']);
    expect((await savedData()).permissions, '지운 캐릭터의 권한이 남았다').toHaveLength(1);
  });

  test('343: 남의 캐릭터나 지운 캐릭터는 공유할 수 없고, 아무것도 바뀌지 않는다', async () => {
    const { owner, second } = await prepare();
    const other = await logIn(OTHER);
    const othersCharacter = await createCharacter(other, '남의 캐릭터');
    await send('POST /timer/character/delete', { token: owner.token, body: { characterId: second } });
    const before = await savedData();
    for (const change of ['', '/new-invite', '/reset']) {
      for (const characterId of [othersCharacter, second]) {
        expect((await send(`POST /share${change}`, { token: owner.token, body: { characterId } })).code, `${change}: 다른 캐릭터의 공유가 바뀔 수 있다`).toBe('character_gone');
      }
      for (const characterId of [0, -1, 1.5, 'x', '1']) {
        expect((await send(`POST /share${change}`, { token: owner.token, body: { characterId } })).field).toBe('characterId');
      }
    }
    expect(await savedData()).toEqual(before);
  });

  test('초대 링크는 우리 사이트의 주소이고, 짐작할 수 없는 값이 들어간다', async () => {
    const owner = await logIn(OWNER);
    const urls = [await share(owner), await share(owner, '/new-invite'), await share(owner, '/reset')].map(({ inviteUrl }) => inviteUrl);
    for (const url of urls) {
      expect(url.startsWith(`${env.SITE_URL}invite/?code=`)).toBe(true);
      expect(codeOf(url), '짧거나 특수문자로 끝나면 짐작하거나 링크가 잘릴 수 있다').toMatch(/^[A-Za-z0-9]{22}$/);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });

  test('303: 비로그인 타이머는 공유할 수 없다', async () => {
    const editKey = await createTimer();
    const characterId = await createCharacter(editKey);
    const before = await savedData();
    for (const change of ['', '/new-invite', '/reset']) {
      for (const body of [{}, { characterId }]) {
        expect((await send(`POST /share${change}`, { editKey, body })).code).toBe('login_expired');
      }
    }
    expect(await savedData()).toEqual(before);
  });

  test('동시에 처음 공유해도 초대 링크는 하나다', async () => {
    const owner = await logIn(OWNER);
    const characterId = await createCharacter(owner, '가');
    const shares = await Promise.all([share(owner, '', { characterId }), share(owner), share(owner, '', { characterId })]);
    expect(new Set(shares.map(({ inviteUrl }) => inviteUrl)).size).toBe(1);
  });

  test('예전 타이머 이름 API는 없다', async () => {
    const owner = await logIn(OWNER);
    expect((await send('POST /share/rename', { token: owner.token, body: { name: '공대' } })).status).toBe(404);
  });
});

describe('공유받기', () => {
  test('301, 305: 로그인하지 않아도 초대 링크로 들어오고, 그 뒤로는 타이머 주소만으로 공유한 캐릭터만 본다', async () => {
    const { owner, person, inviteUrl, address } = await prepare();
    await fillTimer(owner, ['나중에']);
    const { content } = await open(person, address);
    const [mine] = await loadCharacters(owner);
    const { id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems } = mine!;
    expect(content.timer.characters).toEqual([{ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems }]);
    expect(content.name).toBe('달빛궁수');
    expect(content.bosses.length).toBeGreaterThan(0);
    expect((await join(person, inviteUrl)).content, '초대 링크로 다시 들어와도 같은 내용이 나와야 한다').toEqual(content);
    expect((await savedData()).permissions).toHaveLength(1);
    expect((await share(owner)).viewerCount).toBe(1);
  });

  test('공유하지 않은 캐릭터의 기록, 가린 카드, 아이템 칸은 보내지 않는다', async () => {
    const { owner, person, address, second } = await prepare();
    await send('POST /timer/hidden', { token: owner.token, body: { characterId: second, bossId: 'zakum', hidden: true } });
    await send('POST /timer/item/name', { token: owner.token, body: { characterId: second, itemId: 'pet', slotNo: 1, name: '흰둥이' } });
    const answer = JSON.stringify((await open(person, address)).content);
    for (const secret of ['힐러순이', '흰둥이', `"id":${second}`]) expect(answer, '공유하지 않은 캐릭터가 보인다').not.toContain(secret);
  });

  test('342: 같은 주인의 캐릭터 둘을 받으면 목록에 따로 나오고, 각각 그 캐릭터만 보인다', async () => {
    const { owner, person, address, second } = await prepare();
    const { address: secondAddress } = (await join(person, (await share(owner, '', { characterId: second })).inviteUrl)).content;
    expect(await list(person)).toEqual([{ address, name: '달빛궁수' }, { address: secondAddress, name: '힐러순이' }]);
    expect(nicknamesOf((await open(person, secondAddress)).content)).toEqual(['힐러순이']);
    expect((await share(owner)).viewerCount, '캐릭터마다 따로 센다').toBe(1);
  });

  test('주인의 디스코드 정보와 키는 공유받은 사람에게 보내지 않는다', async () => {
    const { owner, person, inviteUrl, address } = await prepare();
    const [{ createRequestId } = { createRequestId: '' }] = await loadCharacters(owner);
    const { accounts } = await savedData();
    const answers = JSON.stringify([(await join(person, inviteUrl)).content, (await open(person, address)).content, await list(person)]);
    for (const secret of [`user${OWNER}`, createRequestId, codeOf(inviteUrl), (accounts[0] as { id: string }).id]) {
      expect(answers, '공유받은 사람이 주인이 누구인지 알거나, 남을 초대할 수 있다').not.toContain(secret);
    }
  });

  test('304: 권한이 없으면 타이머 주소를 알아도 볼 수 없고, 없는 타이머와 똑같이 답한다', async () => {
    const { address } = await prepare();
    const stranger = await logIn(OTHER);
    const unknown = 'A'.repeat(address.length);
    for (const person of [guest(), { token: stranger.token }]) {
      const answers = [await open(person, address), await open(person, unknown), await open(person, 'x')];
      for (const { status, content } of answers) expect([status, content]).toEqual([403, { error: { code: 'no_permission' } }]);
    }
    for (const guestKey of [undefined, '', "x' OR 1=1 --"]) expect((await open({ guestKey }, address)).code).toBe('no_permission');
  });

  test('302: 읽기 권한으로는 타이머나 공유를 바꿀 수 없다', async () => {
    const viewer = await logIn(VIEWER);
    const { owner, person, first } = await prepare({ guestKey: crypto.randomUUID() });
    await join({ token: viewer.token }, (await share(owner)).inviteUrl);
    const before = await savedData();
    const changes = { 'record': { bossId: 'zakum' }, 'record/reset': { bossId: 'zakum' }, 'character/rename': { nickname: '바꿈' }, 'character/delete': {} };
    for (const [path, body] of Object.entries(changes)) {
      const route = `POST /timer/${path}`;
      for (const editKey of [undefined, person.guestKey]) {
        expect((await send(route, { ...keyOf(person), editKey, body: { ...body, characterId: first } })).code, `${route}: 볼 수만 있어야 하는 사람이 기록을 바꿀 수 있다`).toBe('no_permission');
      }
      await send(route, { token: viewer.token, body: { ...body, characterId: first } });
    }
    for (const change of ['', '/new-invite', '/reset']) {
      expect((await send(`POST /share${change}`, { ...keyOf(person), body: { characterId: first } })).code).toBe('login_expired');
    }
    expect(await savedData()).toEqual(before);
  });

  test('306: 초대 링크를 새로 만들면 그 캐릭터의 예전 링크로 새로 들어올 수 없고, 이미 들어온 사람은 계속 본다', async () => {
    const { owner, person, inviteUrl, address, first, second } = await prepare();
    const secondShare = await share(owner, '', { characterId: second });
    const changed = await share(owner, '/new-invite', { characterId: first });
    expect(changed.viewerCount).toBe(1);
    const newcomer = guest();
    expect((await join(newcomer, inviteUrl)).code).toBe('invite_invalid');
    expect((await open(newcomer, address)).code).toBe('no_permission');
    expect((await open(person, address)).status).toBe(200);
    expect((await join(newcomer, changed.inviteUrl)).content.address).toBe(address);
    expect(await share(owner, '', { characterId: second }), '다른 캐릭터의 링크가 바뀌었다').toEqual(secondShare);
  });

  test('307: 공유를 초기화하면 그 캐릭터의 예전 주소, 초대 링크, 권한이 모두 막히고 다른 공유와 기록은 그대로다', async () => {
    const { owner, person, inviteUrl, address, first, second } = await prepare();
    const { address: secondAddress } = (await join(person, (await share(owner, '', { characterId: second })).inviteUrl)).content;
    const other = await logIn(OTHER);
    await fillTimer(other, ['남의 캐릭터']);
    await join(person, (await share(other)).inviteUrl);
    const characters = await loadCharacters(owner);

    const changed = await share(owner, '/reset', { characterId: first });
    expect(changed.viewerCount).toBe(0);
    expect((await open(person, address)).code).toBe('no_permission');
    expect((await join(person, inviteUrl)).code).toBe('invite_invalid');
    expect((await list(person)).map(({ name }) => name), '다른 캐릭터의 공유까지 막혔다').toEqual(['힐러순이', '남의 캐릭터']);
    expect((await open(person, secondAddress)).status).toBe(200);
    expect(await loadCharacters(owner)).toEqual(characters);
    expect((await join(person, changed.inviteUrl)).content.address).not.toBe(address);
  });

  test('쓸 수 없는 초대 링크로는 권한이 생기지 않는다', async () => {
    const { inviteUrl } = await prepare();
    const before = await savedData();
    for (const inviteCode of ['A'.repeat(22), codeOf(inviteUrl).slice(0, -1), `${codeOf(inviteUrl)}%`, '', null, 1]) {
      expect((await send('POST /shared/join', { ...guest(), body: { inviteCode } })).code).toBe('invite_invalid');
    }
    expect((await send('POST /shared/join', { body: { inviteCode: codeOf(inviteUrl) } })).code).toBe('no_permission');
    expect(await savedData()).toEqual(before);
  });

  test('312: 주인이 자기 링크를 열면 내 타이머라고 답하고, 보는 사람으로 세지 않는다', async () => {
    const { owner, inviteUrl, address } = await prepare();
    expect((await join({ token: owner.token }, inviteUrl)).content).toEqual({ mine: true });
    expect((await open({ token: owner.token }, address)).content).toEqual({ mine: true });
    expect((await share(owner)).viewerCount).toBe(1);
    expect(await list({ token: owner.token })).toEqual([]);
  });

  test('325: 목록에서 지우면 내 목록에서만 사라지고, 다시 지워도 성공이다', async () => {
    const { owner, person, inviteUrl, address } = await prepare();
    const other = guest();
    await join(other, inviteUrl);
    for (let i = 0; i < 2; i++) expect((await send('POST /shared/remove', { ...keyOf(person), body: { address } })).status).toBe(204);
    expect(await list(person)).toEqual([]);
    expect((await open(person, address)).code).toBe('no_permission');
    expect(await list(other)).toHaveLength(1);
    expect((await share(owner)).viewerCount).toBe(1);
  });

  test('목록은 들어온 순서대로 나온다', async () => {
    const person = guest();
    const names = ['다', '가', '나'];
    for (const name of names) {
      const owner = await logIn(String(names.indexOf(name) + 1));
      await fillTimer(owner, [name]);
      await join(person, (await share(owner)).inviteUrl);
    }
    expect((await list(person)).map(({ name }) => name)).toEqual(names);
  });
});

describe('로그인과 공유', () => {
  test('309: 로그인하면 읽기 권한이 계정으로 옮겨지고, 예전 읽기 키로는 볼 수 없다', async () => {
    const { owner, person, address, inviteUrl } = await prepare();
    const viewer = await logIn(VIEWER, undefined, person.guestKey);
    expect((await open({ token: viewer.token }, address)).status).toBe(200);
    expect((await open(person, address)).code).toBe('no_permission');

    // 계정에 이미 있는 권한과 겹쳐도 하나만 남는다.
    const again = guest();
    await join(again, inviteUrl);
    const otherDevice = await logIn(VIEWER, undefined, again.guestKey);
    expect(await list({ token: otherDevice.token })).toHaveLength(1);
    expect((await share(owner)).viewerCount).toBe(1);
  });

  test('309: 로그아웃한 채 자기 초대 링크를 열었다가 로그인하면, 내 캐릭터에 대한 권한은 지운다', async () => {
    const { owner, inviteUrl, second } = await prepare();
    const me = guest();
    expect((await join(me, inviteUrl)).content.address).toBeDefined();
    expect((await join(me, (await share(owner, '', { characterId: second })).inviteUrl)).content.address).toBeDefined();
    const again = await logIn(OWNER, undefined, me.guestKey);
    expect(await list({ token: again.token })).toEqual([]);
    expect((await share(owner)).viewerCount).toBe(1);
  });

  test('222: 모든 기기에서 로그아웃한 토큰으로는 공유를 보거나 바꿀 수 없다', async () => {
    const viewer = await logIn(VIEWER);
    const { owner, address, first } = await prepare({ token: viewer.token });
    const { inviteUrl } = await share(await logIn(OTHER));
    for (const { token } of [owner, viewer]) await send('POST /account/logout-all', { token });
    const before = await savedData();
    for (const { token } of [owner, viewer]) {
      const answers = [
        await join({ token }, inviteUrl), await open({ token }, address), await send('GET /shared', { token }),
        await send('POST /shared/remove', { token, body: { address } }),
        ...await Promise.all(['', '/new-invite', '/reset'].map((change) => send(`POST /share${change}`, { token, body: { characterId: first } }))),
      ];
      for (const { code } of answers) expect(code).toBe('login_expired');
    }
    expect(await savedData()).toEqual(before);
  });

  test('223: 주인이 탈퇴하면 아무도 볼 수 없고, 보는 사람이 탈퇴하면 그 권한만 지워진다', async () => {
    const viewer = await logIn(VIEWER);
    const { owner, address, inviteUrl } = await prepare({ token: viewer.token });
    const person = guest();
    await join(person, inviteUrl);
    await send('POST /account/delete', { token: viewer.token });
    expect((await share(owner)).viewerCount).toBe(1);
    await send('POST /account/delete', { token: owner.token });
    expect((await open(person, address)).code).toBe('no_permission');
    expect((await join(person, inviteUrl)).code).toBe('invite_invalid');
    expect((await savedData()).permissions).toEqual([]);
  });

  test('목록에서 빠진 보스의 기록은 공유받은 사람에게도 보이지 않는다', async () => {
    const { person, address } = await prepare();
    await runSql("UPDATE bosses SET is_active = 0 WHERE id = 'zakum'");
    const { content } = await open(person, address);
    expect(content.bosses.map(({ id }: { id: string }) => id)).not.toContain('zakum');
    expect(content.timer.characters).toMatchObject([{ records: {} }]);
  });
});

// 디스코드 로그인, 기록 합치기, 로그아웃과 탈퇴를 확인한다. 번호는 docs/타이머-공유-및-저장/test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_CHARACTERS } from '../js/timer-rules.js';
import { answer, down, hold, lost, reject, silent } from './fake-server.js';
import { FIRST, HOUR, NOW, SITE, fillStorage, openSite } from './open-site.js';

const LOST = '로그인하지 않고 쓰던 기록을 잃는 것을 막기 위한 규칙';

const makeCharacters = (count, name, firstId) => Array.from({ length: count }, (_, i) => (
  { id: firstId + i, createRequestId: crypto.randomUUID(), nickname: `${name}${i + 1}`, records: { zakum: NOW } }
));
const accountWith = (count) => ({ name: '유저', avatarUrl: null, version: 1, characters: makeCharacters(count, '계정', 1000) });
const guestTimer = (server) => [...server.timers.values()][0];

// 이 브라우저에 캐릭터가 guest개, 계정에 account개 있는 채로 로그인한 사이트
async function logInWith(t, { guest, account }) {
  const first = await openSite(t);
  if (guest > 0) {
    await first.start('브라우저1');
    guestTimer(first.server).characters.push(...makeCharacters(guest - 1, '더', 100));
  }
  first.server.accounts.set('me', accountWith(account));
  return first.logIn('me');
}
// 다른 탭에서 저장 공간이 바뀐 것을 흉내 낸다. 진짜 브라우저에서는 두 탭이 같은 저장 공간을 쓴다.
function copyStorage(from, to) {
  to.window.localStorage.clear();
  for (const [key, value] of Object.entries(from.stored())) to.window.localStorage.setItem(key, value);
}

test('201: 처음 로그인하면 이 브라우저의 타이머가 묻지 않고 계정으로 옮겨진다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  await first.recordNow('zakum');
  const site = await first.logIn('me');

  assert.equal(site.modalKind(), null);
  assert.equal(site.isLoggedIn(), true);
  assert.deepEqual(site.nicknames(), ['달빛궁수'], LOST);
  assert.ok(site.recordOf('zakum'), LOST);
  assert.equal(site.canRecord('zakum'), true);
  assert.equal(site.editKey(), null, '옮긴 뒤에도 수정 키가 남음: 로그인이 풀렸을 때 예전 기록이 나와 알아차리기 어려운 것을 막기 위한 규칙');

  const again = await site.reopen();
  assert.deepEqual(again.nicknames(), ['달빛궁수']);
  await again.recordNow('pianus');
  assert.ok(again.server.accounts.get('me').characters[0].records.pianus, '로그인한 뒤의 기록이 계정에 저장되지 않음');
});

test('211, 214: identify만 요청하고, 돌아온 state가 다르면 로그인하지 않는다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  await first.askLogIn();
  await first.accept();
  const sent = first.sentTo();
  assert.equal(sent.searchParams.get('scope'), 'identify');
  assert.equal(sent.searchParams.get('redirect_uri'), SITE);

  const before = first.editKey();
  for (const state of ['남의 state', '']) {
    const site = await first.returnFromDiscord({ code: 'other', state });
    assert.deepEqual(site.server.sent('POST /login'), [], '다른 사람이 만든 링크로 로그인됨: 남의 계정에 내 기록을 남기게 하는 공격(CSRF)을 막기 위한 규칙');
    assert.equal(site.modalKind(), 'login');
    assert.equal(site.window.location.href, SITE, '코드가 주소에 남음');
    assert.deepEqual(site.nicknames(), ['달빛궁수']);
    assert.equal(site.editKey(), before);
    // 로그인을 시작하지 않은 브라우저에서 남이 만든 링크를 열 때
    const reopened = await site.reopen({ address: '?code=other' });
    assert.deepEqual(reopened.server.sent('POST /login'), []);
  }
});

test('213: 디스코드에서 취소하면 로그인 모달을 다시 열어 알리고, 닫으면 계속 쓸 수 있다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  await first.askLogIn();
  await first.accept();
  const site = await first.returnFromDiscord({ error: 'access_denied' });
  assert.equal(site.modalKind(), 'login');
  assert.equal(site.loginFailure(), 'cancelled');
  assert.equal(site.window.location.href, SITE);
  await site.pressOutside();
  assert.equal(site.modalKind(), null, '바깥을 눌러도 닫히지 않음');
  await site.recordNow('zakum');
  assert.ok(site.recordOf('zakum'));
  assert.deepEqual(site.server.sent('POST /login'), []);
});

test('207: 로그인하는 동안 로딩 화면을 보여주고, 탭으로 돌아와도 따로 불러오지 않는다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  const late = hold();
  first.server.plan('POST /login', late);
  const site = await first.logIn('me');
  assert.equal(site.isMoving(), true);
  assert.equal(site.canEditCharacters(), false);
  await site.returnToTab();
  assert.equal(site.mode(), 'logging_in', '옮기는 중인 수정 키로 불러옴: 타이머가 없다고 잘못 알리는 것을 막기 위한 규칙');
  assert.ok(site.copiedCharacters(), '옮기는 중에 사본을 지움');

  late.release();
  await site.settle();
  assert.equal(site.isMoving(), false);
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
});

test('208, 219: 로그인하지 못하면 다시 보내지 않고 로그인 모달을 열어 알린다. 수정 키는 그대로다', async (t) => {
  for (const [how, kind] of [
    [down, 'unconfirmed'], [silent, 'unconfirmed'], [answer(500, { error: {} }), 'unconfirmed'],
    [reject('discord_unavailable'), 'discord_unavailable'], [reject('too_many_requests'), 'too_many_requests'], [reject('invalid_input', { field: 'code' }), 'invalid_input'],
  ]) {
    const first = await openSite(t);
    await first.start('달빛궁수');
    first.server.plan('POST /login', how);
    const site = await first.logIn('me');
    await site.pass(5000);
    assert.equal(site.server.sent('POST /login').length, 1, '자동으로 다시 보냄: 디스코드의 코드는 한 번만 쓸 수 있음');
    assert.equal(site.modalKind(), 'login');
    assert.equal(site.loginFailure(), kind);
    assert.equal(site.editKey(), first.editKey(), LOST);
    assert.deepEqual(site.nicknames(), ['달빛궁수']);
    await site.pressEscape();
    assert.equal(site.canRecord('zakum'), true, '로그인하지 못했는데 계속 쓸 수 없음');
  }
});

test('204: 옮겼지만 응답을 받지 못했으면, 다시 로그인했을 때 계정의 타이머가 나온다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  first.server.plan('POST /login', lost);
  const failed = await first.logIn('me');
  assert.equal(failed.mode(), 'no_permission');
  await failed.pressEscape();
  const site = await failed.logIn('me');
  assert.deepEqual(site.nicknames(), ['달빛궁수'], LOST);
  assert.equal(site.editKey(), null);
});

test('241: 한쪽에만 캐릭터가 있으면 묻지 않는다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 2 });
  assert.equal(site.modalKind(), null);
  assert.deepEqual(site.nicknames(), ['계정1', '계정2']);
});

test('163: 캐릭터가 없는 계정으로 로그인해도 첫 캐릭터가 보이고, 기록하면 계정에 저장한다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 0 });
  assert.deepEqual(site.nicknames(), [FIRST]);
  await site.recordNow('zakum');
  const [saved, ...others] = site.server.accounts.get('me').characters;
  assert.deepEqual([saved.nickname, saved.records, others], [FIRST, { zakum: NOW }, []]);
  assert.equal(site.server.timers.size, 0, '로그인했는데 로그인하지 않은 유저의 타이머를 만듦');
});

test('202, 242: 양쪽에 캐릭터가 있으면 고를 때까지 묻고, 고르기 전에는 기록을 바꾸지 않는다', async (t) => {
  const first = await logInWith(t, { guest: 1, account: 2 });
  for (const site of [first, await first.reopen()]) {
    assert.equal(site.modalKind(), 'merge');
    await site.pressOutside();
    await site.pressEscape();
    assert.equal(site.modalKind(), 'merge', '고르지 않았는데 닫힘');
    assert.ok(site.editKey(), LOST);
    assert.equal(guestTimer(site.server).characters.length, 1);
    assert.equal(site.server.accounts.get('me').characters.length, 2);
  }
  assert.deepEqual(first.server.sent('POST /account/merge'), []);
});

test('242: 서버와 끊겨 묻지 못했으면, 다시 연결됐을 때 묻는다', async (t) => {
  const first = await logInWith(t, { guest: 1, account: 2 });
  first.server.planAll(down);
  for (const reconnect of ['connect', 'returnToTab']) {
    const site = await first.reopen();
    assert.equal(site.modalKind(), null);
    site.server.planAll(null);
    await site[reconnect]();
    assert.equal(site.modalKind(), 'merge');
    site.server.planAll(down);
  }
});

test('203: 합치면 양쪽의 캐릭터가 모두 나오고, 다시 열어도 묻지 않는다', async (t) => {
  const site = await logInWith(t, { guest: 1, account: MAX_CHARACTERS - 1 });
  assert.equal(site.canMerge(), true, '정확히 최대 개수가 되는데 합칠 수 없음');
  site.server.plan('POST /account/merge', lost); // 응답을 받지 못하면 한 번 다시 보낸다
  await site.accept();
  assert.equal(site.modalKind(), null);
  assert.equal(site.nicknames().length, MAX_CHARACTERS);
  assert.ok(site.nicknames().includes('브라우저1'), LOST);
  assert.equal(site.editKey(), null);
  assert.equal(site.copiedCharacters().length, MAX_CHARACTERS);
  const reopened = await site.reopen();
  assert.equal(reopened.modalKind(), null);
});

test('210: 합치지 않으면 이 브라우저의 기록을 지우고, 로그아웃해도 다시 나오지 않는다', async (t) => {
  const site = await logInWith(t, { guest: 1, account: 1 });
  await site.dropMerge();
  assert.deepEqual(site.nicknames(), ['계정1']);
  assert.equal(site.server.timers.size, 0);
  await site.logOut();
  assert.deepEqual(site.nicknames(), [FIRST]);
  assert.equal(site.mode(), 'ready');
});

test('144, 210: 예전 형식 기록이 있는 브라우저에서 로그인한 뒤 로그아웃하거나 로그인이 풀려도, 예전 기록을 다시 옮기지 않는다', async (t) => {
  const AGAIN = '브라우저에 남겨 둔 예전 형식 기록을 다시 옮김: 합치지 않기로 한 캐릭터가 되살아나거나, 계정으로 옮긴 캐릭터가 두 벌 생기는 것을 막기 위한 규칙';
  // 서버를 쓰기 전의 사이트가 쓰던 이름이다. 바뀌면 안 되므로 코드에서 가져오지 않고 직접 적는다.
  const old = {
    nick_char1: '달빛궁수',
    boss_char1_zakum: JSON.stringify({ clearTime: NOW - HOUR, respawnTime: NOW + 23 * HOUR }),
    nick_char3: '별빛법사',
  };
  const choices = [
    { how: '합치지 않기', account: 1, choose: (site) => site.dropMerge(), inAccount: ['계정1'] },
    { how: '계정으로 옮기기', account: 0, choose: async () => {}, inAccount: ['달빛궁수', '별빛법사'] },
  ];
  for (const { how, account, choose, inAccount } of choices) {
    for (const leave of ['로그아웃', '로그인이 풀림']) {
      const what = `${how} → ${leave}`;
      const imported = await openSite(t, { storage: old });
      assert.deepEqual(imported.nicknames(), ['달빛궁수', '별빛법사'], what);
      imported.server.accounts.set('me', accountWith(account));
      const site = await imported.logIn('me');
      await choose(site);
      assert.deepEqual(site.nicknames(), inAccount, what);

      let last = site;
      if (leave === '로그아웃') {
        await site.logOut();
      } else {
        site.server.accounts.get('me').version += 1; // 다른 기기에서 "모든 기기에서 로그아웃"을 눌렀다
        const expired = await site.reopen();
        assert.equal(expired.mode(), 'login_expired', what);
        assert.deepEqual(expired.nicknames(), [], `${what}: ${AGAIN}`);
        await expired.pressStatusButton(1); // 로그아웃
        last = expired;
      }
      const reopened = await last.reopen();
      assert.deepEqual(reopened.nicknames(), [FIRST], `${what}: ${AGAIN}`);
      assert.equal(reopened.server.sent('POST /timer/import').length, 1, `${what}: ${AGAIN}`);
      assert.deepEqual(reopened.server.accounts.get('me').characters.map(({ nickname }) => nickname), inAccount, `${what}: 계정의 기록이 바뀜`);
      for (const [key, value] of Object.entries(old)) assert.equal(reopened.stored()[key], value, `${what}: 브라우저의 원본(${key})이 바뀜: 기존 유저의 기록이 사라지는 것을 막기 위한 규칙`);
    }
  }
});

test('합치지 못하면 이유를 알리며 다시 묻고, 수정 키를 지우지 않는다', async (t) => {
  for (const how of [[down, down], [reject('too_many_requests')]]) {
    const site = await logInWith(t, { guest: 1, account: 1 });
    site.server.plan('POST /account/merge', ...how);
    await site.accept();
    assert.equal(site.modalKind(), 'merge');
    assert.ok(site.loginFailure(), '왜 다시 묻는지 알 수 없음');
    assert.ok(site.editKey(), LOST);
    await site.accept();
    assert.deepEqual(site.nicknames(), ['계정1', '브라우저1']);
  }
});

test('247: 합치면 최대 개수를 넘을 때, 지울 때마다 남은 개수가 줄고 다 지우면 합칠 수 있다', async (t) => {
  const first = await logInWith(t, { guest: 3, account: MAX_CHARACTERS - 1 });
  assert.equal(first.modalKind(), 'merge_too_many');
  const site = await first.reopen();
  assert.equal(site.modalKind(), 'merge_too_many', '다시 열었더니 합치지 않은 것을 알 수 없음');
  assert.equal(site.canMerge(), false);
  assert.equal(site.modalCount(), 2, '몇 개를 지워야 하는지 알 수 없음');
  await site.accept(); // 캐릭터 지우러 가기
  assert.equal(site.modalKind(), null);
  assert.equal(site.statusCount(), 2);

  await site.askDelete();
  await site.accept();
  assert.equal(site.statusCount(), 1, '지울 때마다 남은 개수가 줄지 않음');
  assert.deepEqual(site.statusActions(), ['choose_merge'], '다 지우지 않았는데 합칠 수 있음');
  await site.askDelete();
  await site.accept();
  assert.equal(site.statusCount(), null);
  assert.deepEqual(site.statusActions(), ['merge', 'choose_merge'], '다 지웠는데 합칠 수 없음');
  await site.pressStatusButton(); // 합치기
  assert.equal(site.nicknames().length, MAX_CHARACTERS);
  assert.deepEqual(site.statusActions(), []);
  assert.equal(site.server.timers.size, 0);
});

test('247: 모달을 띄워 둔 사이에 다른 기기에서 추가해 거절되면, 서버가 알려준 개수를 보여준다', async (t) => {
  const site = await logInWith(t, { guest: 2, account: MAX_CHARACTERS - 2 });
  site.server.accounts.get('me').characters.push(...makeCharacters(1, '폰', 2000));
  await site.accept();
  assert.equal(site.modalKind(), 'merge_too_many');
  assert.equal(site.modalCount(), 1, '서버가 알려준 개수가 아님');
  assert.ok(site.nicknames().includes('폰1'), '최신 내용을 불러오지 않음');
  const reopened = await site.reopen();
  assert.equal(reopened.modalKind(), 'merge_too_many');
  assert.equal(site.server.sent('POST /account/merge').length, 1, '거절된 것을 다시 보냄');
  assert.equal(guestTimer(site.server).characters.length, 2, LOST);
  await site.accept();
  await site.pressStatusButton(); // 미뤄 둔 뒤에도 합치지 않기를 고를 수 있다
  await site.dropMerge();
  assert.deepEqual(site.statusActions(), []);
  assert.equal(site.server.timers.size, 0);
});

test('247: 사이트가 센 개수로는 합칠 수 있어도, 서버가 거절하면 서버가 알려준 개수를 보여준다', async (t) => {
  const site = await logInWith(t, { guest: 1, account: 1 });
  site.server.plan('POST /account/merge', reject('too_many_characters', { deleteCount: 5 }));
  await site.accept();
  assert.equal(site.modalKind(), 'merge_too_many');
  assert.equal(site.modalCount(), 5, '서버가 알려준 개수가 아님');
});

test('249: 합쳤지만 응답을 받지 못했으면, 이미 합친 캐릭터를 또 세어 지우라고 하지 않는다', async (t) => {
  const MISCOUNT = '이미 합친 캐릭터를 지우라고 안내함: 안내를 따르다 멀쩡한 기록을 잃는 것을 막기 위한 규칙';
  const half = MAX_CHARACTERS / 2 - 2; // 한 번 합치면 들어가고, 두 번 더하면 넘는다

  // 두 번 모두 응답이 끊겼다
  const site = await logInWith(t, { guest: half, account: half });
  site.server.plan('POST /account/merge', lost, lost);
  await site.accept();
  assert.equal(site.modalKind(), 'merge', MISCOUNT);
  await site.accept();
  assert.equal(site.modalKind(), null);
  assert.equal(site.nicknames().length, half * 2);

  // 응답이 오기 전에 새로고침했다. 같은 답을 다시 보내고 묻지 않는다.
  const closed = await logInWith(t, { guest: half, account: half });
  closed.server.plan('POST /account/merge', hold());
  await closed.accept();
  const reopened = await closed.reopen();
  assert.equal(reopened.modalKind(), null, MISCOUNT);
  assert.deepEqual(reopened.statusActions(), []);
  assert.equal(reopened.nicknames().length, half * 2);
  assert.equal(reopened.editKey(), null);
});

test('로그인하는 동안 다른 탭에서 만든 타이머는 로그아웃하면 다시 나온다', async (t) => {
  const first = await openSite(t);
  first.server.accounts.set('me', accountWith(1));
  const late = hold();
  first.server.plan('POST /login', late);
  const site = await first.logIn('me');
  const otherTab = await site.reopen();
  await otherTab.start('다른탭');
  copyStorage(otherTab, site);
  await site.noticeStorage();
  assert.equal(site.isMoving(), true);
  late.release();
  await site.settle();
  assert.deepEqual(site.nicknames(), ['계정1']);
  await site.logOut();
  assert.deepEqual(site.nicknames(), ['다른탭'], LOST);
});

test('168: 로그인했던 브라우저에서 로그아웃하고 두 탭에서 첫 기록을 함께 남겨도 새 타이머는 하나만 생긴다', async (t) => {
  const guest = await openSite(t);
  await guest.start('달빛궁수');
  const site = await guest.logIn('me');
  await site.logOut();
  const { server } = site;
  const before = server.sent('POST /timer/new').length;
  const held = hold(reject('no_permission'));
  server.plan('POST /timer/new', held);
  const other = await site.openOtherTab({ storage: site.stored() });
  await site.recordNow('zakum');
  await other.recordNow('pianus'); // 첫 탭이 답을 기다리는 사이에 새 ID로 만든다
  held.release();
  await site.settle();

  assert.equal(server.timers.size, 1, '타이머가 두 개 생김: 한 타이머의 수정 키를 잃는다');
  const records = [...server.timers.values()][0].characters.map((character) => character.records);
  assert.deepEqual(Object.assign({}, ...records), { zakum: NOW, pianus: NOW });
  assert.equal(server.sent('POST /timer/new').length - before, 4, '거절된 뒤에 한 번만 다시 보내야 함');
  assert.deepEqual(server.accounts.get('me').characters.map(({ nickname }) => nickname), ['달빛궁수'], '계정의 기록이 바뀜');
});

test('합칠지 고르지 않고 로그아웃하면 이 브라우저의 기록이 그대로 나오고, 다시 로그인하면 또 묻는다', async (t) => {
  const first = await logInWith(t, { guest: 3, account: MAX_CHARACTERS });
  await first.accept();
  await first.logOut();
  assert.equal(first.nicknames()[0], '브라우저1', LOST);
  assert.equal(first.nicknames().length, 3);
  const again = await first.logIn('me');
  assert.equal(again.modalKind(), 'merge_too_many');
});

test('고른 답이 처리되지 않은 채 로그인이 풀렸으면, 다시 로그인했을 때 또 묻는다', async (t) => {
  const first = await logInWith(t, { guest: 1, account: 1 });
  first.server.plan('POST /account/merge', down, down);
  await first.dropMerge();
  first.server.accounts.get('me').version += 1;
  const expired = await first.reopen();
  assert.equal(expired.mode(), 'login_expired');
  const site = await expired.logIn('me');
  assert.equal(site.modalKind(), 'merge', LOST);
  assert.equal(guestTimer(site.server).characters.length, 1, LOST);
});

test('다른 탭에서 이미 골랐으면 다시 보내지 않고 최신 내용을 보여준다', async (t) => {
  const site = await logInWith(t, { guest: 1, account: 1 });
  const otherTab = await site.reopen();
  await otherTab.dropMerge();
  copyStorage(otherTab, site);
  await site.accept();
  assert.equal(site.modalKind(), null);
  assert.equal(site.server.sent('POST /account/merge').length, 1);
  assert.deepEqual(site.nicknames(), ['계정1']);
});

test('245: 예전 기록을 옮기지 못했으면 디스코드로 넘어가지 않고, 로그인 버튼을 눌렀을 때 먼저 옮긴다', async (t) => {
  const first = await openSite(t);
  first.server.planAll(down);
  const site = await first.reopen({ storage: { nick_char1: '달빛궁수' } });
  await site.askLogIn();
  await site.accept();
  assert.equal(site.modalKind(), 'import_first');
  assert.equal(site.sentTo(), null, LOST);
  await site.accept();

  site.server.planAll(null);
  await site.askLogIn();
  await site.accept();
  assert.equal(guestTimer(site.server).characters[0].nickname, '달빛궁수');
  assert.ok(site.sentTo());
});

test('두 탭에서 로그인을 시작하면 나중에 시작한 로그인은 된다', async (t) => {
  const site = await openSite(t);
  const otherTab = await site.reopen();
  for (const tab of [site, otherTab]) {
    await tab.askLogIn();
    await tab.accept();
  }
  const first = await site.returnFromDiscord({ code: 'me' }, { storage: otherTab.stored() });
  assert.equal(first.modalKind(), 'login');
  const second = await otherTab.returnFromDiscord({ code: 'me' }, { storage: first.stored() });
  assert.equal(second.isLoggedIn(), true);
});

test('첫 타이머를 만드는 중에 로그인하면, 수정 키를 받은 뒤에 디스코드로 넘어간다', async (t) => {
  const site = await openSite(t);
  const late = hold();
  site.server.plan('POST /timer/new', late);
  await site.start('달빛궁수');
  await site.askLogIn();
  await site.accept();
  assert.equal(site.sentTo(), null, `수정 키를 받기 전에 떠남: ${LOST}`);
  await site.askLogIn();
  assert.equal(site.modalKind(), null, '기다리는 동안 로그인 버튼을 또 누를 수 있음');
  late.release();
  await site.settle();
  assert.ok(site.sentTo());
  assert.ok(site.editKey());
});

test('209: 로그인 중에는 서버의 데이터로 덮어쓰고, 응답을 받지 못하면 덮어쓰지 않는다', async (t) => {
  const first = await logInWith(t, { guest: 0, account: 1 });
  first.server.accounts.get('me').characters[0].nickname = '폰에서바꿈';
  first.server.planAll(down);
  const site = await first.reopen();
  assert.deepEqual(site.nicknames(), ['계정1']);
  assert.equal(site.copiedCharacters()[0].nickname, '계정1');
  site.server.planAll(null);
  await site.returnToTab();
  assert.deepEqual(site.nicknames(), ['폰에서바꿈']);
  assert.equal(site.copiedCharacters()[0].nickname, '폰에서바꿈');
});

test('217: 서버가 새 토큰을 주면 바꿔 저장하고, 그 사이에 로그아웃했으면 저장하지 않는다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const lastToken = () => site.server.requests.at(-1).token;
  site.server.giveNewToken('me/1/new');
  await site.returnToTab();
  await site.returnToTab();
  assert.equal(lastToken(), 'me/1/new');
  assert.deepEqual(site.nicknames(), ['계정1']);

  const late = hold();
  site.server.giveNewToken('me/1/newer');
  site.server.plan('GET /timer', late);
  await site.returnToTab();
  await site.logOut();
  late.release();
  await site.settle();
  assert.equal(site.isLoggedIn(), false, '로그아웃했는데 늦게 온 토큰으로 다시 로그인됨');
  assert.equal(lastToken(), null);
});

test('로그인이 풀리면 기록을 치우고 알린다. 다시 로그인하거나 로그아웃할 수 있다', async (t) => {
  for (const isSaving of [false, true]) {
    const first = await logInWith(t, { guest: 0, account: 1 });
    first.server.accounts.get('me').version += 1; // 다른 기기에서 "모든 기기에서 로그아웃"을 눌렀다
    if (isSaving) {
      await first.recordNow('zakum');
      assert.equal(first.modalKind(), 'login_expired');
      await first.accept();
    } else {
      await first.returnToTab();
    }
    assert.equal(first.mode(), 'login_expired', '빈 타이머로 보임: 기록이 모두 사라진 줄 아는 것을 막기 위한 규칙');
    assert.deepEqual(first.nicknames(), []);
    assert.equal(first.copiedCharacters(), null);
    const reopened = await first.reopen();
    assert.equal(reopened.mode(), 'login_expired');

    const again = await first.logIn('me');
    assert.deepEqual(again.nicknames(), ['계정1']);
    await first.pressStatusButton(1); // 로그아웃
    assert.equal(first.mode(), 'ready');
    assert.equal(first.canLogIn(), true);
  }
});

// ── 로그아웃과 탈퇴 ──

const LEFT = '로그아웃한 계정의 기록이 브라우저에 남음: PC방처럼 함께 쓰는 컴퓨터에서 다음 사람이 보는 것을 막기 위한 규칙';

test('221: 로그아웃하면 토큰과 사본을 지운다. 다른 기기는 그대로다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const phone = await site.reopen();
  await site.logOut();
  assert.equal(site.canLogIn(), true);
  assert.deepEqual(site.nicknames(), [FIRST], LEFT);
  assert.ok(!JSON.stringify(site.stored()).includes('계정1'), LEFT);
  assert.ok(!JSON.stringify(site.stored()).includes('me/1'), '로그인 토큰이 브라우저에 남음');
  await site.addCharacter('새로');
  assert.equal(site.server.accounts.get('me').characters.length, 1, '로그아웃했는데 계정에 저장함');

  await phone.returnToTab();
  assert.deepEqual(phone.nicknames(), ['계정1']);
});

test('221: 저장하거나 불러오는 중에 로그아웃해도, 늦게 온 응답이 기록을 남기지 않는다', async (t) => {
  for (const [route, start] of [['GET /timer', 'returnToTab'], ['POST /timer/record', 'recordNow'], ['POST /timer/character/new', 'addCharacter']]) {
    const site = await logInWith(t, { guest: 0, account: 1 });
    const late = hold();
    site.server.plan(route, late);
    await site[start](start === 'recordNow' ? 'zakum' : undefined);
    await site.logOut();
    assert.deepEqual(site.nicknames(), [], LEFT); // 응답을 기다리지 않고 바로 치운다
    late.release();
    await site.settle();
    assert.deepEqual(site.nicknames(), [FIRST], LEFT);
    assert.ok(!JSON.stringify(site.stored()).includes('계정1'), LEFT);
    assert.equal(site.mode(), 'ready');
    assert.equal(site.modalKind(), null);
  }
});

test('221: 다른 탭에서 로그아웃하면, 탭으로 돌아왔을 때 서버와 끊겨 있어도 기록을 치운다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const otherTab = await site.reopen();
  await otherTab.logOut();
  copyStorage(otherTab, site);
  site.server.planAll(down);
  await site.returnToTab();
  assert.deepEqual(site.nicknames(), [], LEFT);
  assert.equal(site.modalKind(), null, '로그아웃했을 뿐인데 캐릭터가 지워졌다고 알림');
});

test('221: 저장하는 중에 다른 탭에서 로그아웃하면, 늦게 온 응답이 기록을 남기지 않는다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const otherTab = await site.reopen();
  const late = hold();
  site.server.plan('POST /timer/record', late);
  await site.recordNow('zakum');
  await otherTab.logOut();
  copyStorage(otherTab, site);
  late.release();
  await site.settle();
  assert.deepEqual(site.nicknames(), [FIRST], LEFT);
  assert.ok(!JSON.stringify(site.stored()).includes('계정1'), LEFT);
});

test('227: 나란히 열어 둔 창에서 로그아웃하면 이 창의 기록도 바로 치운다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const otherWindow = await site.reopen();
  await otherWindow.logOut();
  copyStorage(otherWindow, site);
  await site.noticeStorage();
  assert.deepEqual(site.nicknames(), [FIRST], LEFT);
  assert.equal(site.canLogIn(), true);
});

const WRONG_TIMER = '화면에 보이던 것과 다른 타이머에 저장함: 다른 사람의 기록과 섞이는 것을 막기 위한 규칙';

test('227: 다른 탭에서 계정을 바꾼 것을 아직 모르고 저장하면, 저장하지 않고 알린다', async (t) => {
  const actions = [
    (site) => site.recordNow('zakum'),
    (site) => site.reset('zakum'),
    (site) => site.rename(),
    (site) => site.addCharacter('새로'),
    async (site) => { await site.askDelete(); await site.accept(); },
  ];
  // 창을 열어 둔 사이에 바꿨다
  const answers = [
    [(site) => site.askAdd(), (site) => site.accept()],
    [(site) => site.askDelete(), (site) => site.accept()],
    [(site) => site.askRecordAt('zakum'), (site) => site.chooseTime(NOW)],
  ];
  for (const [open, act, isNoticed] of [...actions.map((act) => [() => {}, act, false]), ...answers.map(([open, act]) => [open, act, true])]) {
    const first = await logInWith(t, { guest: 0, account: 1 });
    first.server.accounts.set('friend', { ...accountWith(0), characters: makeCharacters(1, '친구', 3000) });
    const site = await first.reopen({ ask: () => '바꾼이름' });
    await open(site);
    await first.logOut();
    copyStorage(await first.logIn('friend'), site);
    if (isNoticed) await site.noticeStorage();
    const saves = site.server.saves().length;
    await act(site);
    assert.equal(site.server.saves().length, saves, WRONG_TIMER);
    assert.equal(site.modalKind(), 'owner_changed');
    assert.deepEqual(site.nicknames(), ['친구1']);
    assert.ok(!JSON.stringify(site.stored()).includes('계정1'), LEFT);
  }
});

test('저장하는 중에 로그아웃하면 다시 보내는 것도, 순서를 기다리던 것도 누를 때의 계정에 저장한다', async (t) => {
  const retried = await logInWith(t, { guest: 3, account: MAX_CHARACTERS - 2 });
  await retried.accept(); // 합치기를 미뤄 두어 이 브라우저의 타이머가 남아 있다
  const failing = hold(down);
  retried.server.plan('POST /timer/character/new', failing);
  await retried.addCharacter('계정용');
  await retried.logOut();
  failing.release();
  await retried.settle();
  assert.equal(guestTimer(retried.server).characters.length, 3, WRONG_TIMER);
  assert.equal(retried.server.accounts.get('me').characters.at(-1).nickname, '계정용');
  assert.equal(retried.nicknames().length, 3);

  const waiting = await logInWith(t, { guest: 0, account: 2 });
  const late = hold();
  waiting.server.plan('POST /timer/record', late);
  await waiting.recordNow('zakum');
  await waiting.askDelete();
  await waiting.accept();
  await waiting.logOut();
  late.release();
  await waiting.settle();
  assert.deepEqual(waiting.server.accounts.get('me').characters.map(({ nickname }) => nickname), ['계정2']);
  assert.equal(waiting.modalKind(), null);
  assert.deepEqual(waiting.nicknames(), [FIRST], LEFT);
});

test('221: 서버와 끊겨 있어도 로그아웃할 수 있다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  site.server.planAll(down);
  await site.returnToTab();
  await site.logOut();
  assert.deepEqual(site.nicknames(), [], LEFT);
  assert.ok(!JSON.stringify(site.stored()).includes('계정1'), LEFT);
  const reopened = await site.reopen();
  assert.deepEqual(reopened.nicknames(), [], LEFT);
});

test('222, 223: 모든 기기에서 로그아웃하거나 탈퇴하면 이 브라우저도 로그아웃한다', async (t) => {
  for (const [choose, route, how] of [
    ['chooseLogOutEverywhere', 'POST /account/logout-all', null],
    ['chooseLogOutEverywhere', 'POST /account/logout-all', lost],
    ['chooseDeleteAccount', 'POST /account/delete', null],
  ]) {
    const site = await logInWith(t, { guest: 0, account: 1 });
    site.server.plan(route, how);
    await site.openProfile();
    await site[choose]();
    await site.accept();
    assert.equal(site.mode(), 'ready');
    assert.equal(site.modalKind(), null);
    assert.equal(site.canLogIn(), true);
    assert.deepEqual(site.nicknames(), [FIRST], LEFT);
  }
});

test('226: 탈퇴의 응답을 받지 못했고 로그인도 풀려 있으면, 탈퇴했다고 하지 않고 알린다', async (t) => {
  for (const isDeleted of [true, false]) {
    const site = await logInWith(t, { guest: 0, account: 1 });
    if (!isDeleted) site.server.accounts.get('me').version += 1; // 다른 기기에서 먼저 로그아웃시켰다
    site.server.plan('POST /account/delete', isDeleted ? lost : down);
    await site.openProfile();
    await site.chooseDeleteAccount();
    await site.accept();
    assert.equal(site.server.accounts.has('me'), !isDeleted);
    assert.equal(site.modalKind(), 'deletion_unsure');
    assert.equal(site.mode(), 'login_expired');
    assert.deepEqual(site.nicknames(), [], LEFT);
  }
});

test('탈퇴를 처리하는 동안에는 로그아웃할 수 없다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const late = hold();
  site.server.plan('POST /account/delete', late);
  await site.openProfile();
  await site.chooseDeleteAccount();
  await site.accept();
  await site.toggleMenu();
  assert.equal(site.isMenuOpen(), false, '로그아웃한 뒤에는 탈퇴됐는지 알 수 없음');
  late.release();
  await site.settle();
  assert.equal(site.canLogIn(), true);
});

test('225: 탈퇴 창을 열어 둔 사이에 다른 탭에서 계정을 바꾸면, 바꾼 계정을 탈퇴시키지 않는다', async (t) => {
  for (const choose of ['chooseLogOutEverywhere', 'chooseDeleteAccount']) {
    const site = await logInWith(t, { guest: 0, account: 1 });
    site.server.accounts.set('friend', { ...accountWith(0), characters: makeCharacters(1, '친구', 3000) });
    const otherTab = await site.reopen();
    await site.openProfile();
    await site[choose]();
    await otherTab.logOut();
    copyStorage(await otherTab.logIn('friend'), site);
    await site.noticeStorage();
    await site.accept();
    assert.equal(site.server.accounts.get('friend')?.version, 1, '다른 계정을 탈퇴시키거나 로그아웃시킴');
    assert.equal(site.modalKind(), 'owner_changed');
    assert.deepEqual(site.nicknames(), ['친구1']);
  }
});

test('탈퇴가 처리되지 않았으면 탈퇴했다고 하지 않고 알린다', async (t) => {
  for (const [how, kind] of [[[down, down], 'unconfirmed'], [[reject('login_expired')], 'login_expired'], [[reject('too_many_requests')], 'too_many_requests']]) {
    const site = await logInWith(t, { guest: 0, account: 1 });
    site.server.plan('POST /account/delete', ...how);
    await site.openProfile();
    await site.chooseDeleteAccount();
    await site.accept();
    assert.equal(site.modalKind(), kind);
    assert.equal(site.isLoggedIn(), true);
    assert.deepEqual(site.nicknames(), ['계정1']);
  }
});

// ── 프로필 화면 ──

test('231: 프로필 메뉴를 다시 누르기, 바깥 누르기, Esc로 닫는다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  for (const close of ['toggleMenu', 'pressOutside', 'pressEscapeOnPage']) {
    await site.toggleMenu();
    assert.equal(site.isMenuOpen(), true);
    await site[close]();
    assert.equal(site.isMenuOpen(), false, close);
  }
});

test('232: 모든 기기에서 로그아웃과 탈퇴를 취소하면 요청하지 않고 프로필로 돌아간다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  const requests = site.server.requests.length;
  await site.openProfile();
  for (const [choose, kind] of [['chooseLogOutEverywhere', 'log_out_everywhere'], ['chooseDeleteAccount', 'delete_account']]) {
    await site[choose]();
    await site.pressOutside();
    assert.equal(site.modalKind(), kind, '바깥을 눌렀는데 닫힘');
    await site.cancel();
    assert.equal(site.modalKind(), 'profile');
  }
  await site.pressOutside();
  assert.equal(site.modalKind(), null);
  assert.equal(site.server.requests.length, requests);
});

test('233: 프로필 사진이 없거나 불러오지 못하면 기본 그림이 나온다', async (t) => {
  const site = await logInWith(t, { guest: 0, account: 1 });
  assert.equal(site.isLoggedIn(), true);
  assert.equal(site.picture(), null);
  const avatarUrl = 'https://cdn.discordapp.com/avatars/1/a.png?size=128';
  site.server.accounts.get('me').avatarUrl = avatarUrl;
  await site.returnToTab();
  assert.equal(site.picture(), avatarUrl);
  await site.failPicture();
  assert.equal(site.picture(), null);
  assert.equal(site.isLoggedIn(), true);
});

test('165: 저장 공간이 부족해 로그인하러 갈 수 없으면 알린다', async (t) => {
  const site = await openSite(t);
  site.setStorageFull(true);
  await site.askLogIn();
  await site.accept();
  assert.equal(site.modalKind(), 'storage_full');
  assert.equal(site.sentTo(), null);

  await site.accept();
  site.setStorageFull(false);
  await site.askLogIn();
  await site.accept();
  assert.notEqual(site.sentTo(), null);
});

test('165: 디스코드에서 돌아왔을 때 저장 공간이 부족하면 로그인 모달에서 이유를 알린다', async (t) => {
  const first = await openSite(t);
  await first.start('달빛궁수');
  await first.askLogIn();
  await first.accept();
  const site = await first.returnFromDiscord({ code: 'me' }, { beforeRun: fillStorage });
  assert.equal(site.loginFailure(), 'storage_full');
  // 공간이 생긴 뒤 다시 로그인하면 기록이 그대로 나온다.
  const again = await site.reopen({ beforeRun() {} });
  const loggedIn = await again.logIn('me');
  assert.deepEqual(loggedIn.nicknames(), ['달빛궁수'], LOST);
});

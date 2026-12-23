// 공유하기와 공유받은 타이머를 확인한다. 번호는 docs/타이머-공유-및-저장/test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { down, hold, lost, reject, silent } from './fake-server.js';
import { FIRST, HOUR, SITE, createClock, fillStorage, loggedInAs, openSite, startServer } from './open-site.js';

const LEAK = '볼 권한이 없는 사람에게 남의 기록을 보여주지 않기 위한 규칙';
const VIEW_ONLY = '공유받은 사람은 볼 수만 있어야 한다는 규칙';
const WRONG_TIMER = '다른 계정의 공유를 바꾸는 것을 막기 위한 규칙';

const startShared = (options) => {
  const clock = createClock();
  const server = startServer(clock);
  const share = server.addShare('owner', options);
  return { clock, server, share };
};
// 초대 링크로 들어온 사이트
async function join(t, options) {
  const { clock, server, share } = startShared(options);
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });
  return { site, server, share };
}
function emptyAccount() {
  const server = startServer(createClock());
  server.accounts.set('me', { name: '유저', avatarUrl: null, version: 1, characters: [] });
  return server;
}
// shared: 공유해 둘 내용 (server.addShare의 options)
async function openShareModal(t, { shared, ...options } = {}) {
  const { clock, server, share } = startShared(shared);
  const copied = [];
  const beforeRun = (window) => { window.navigator.clipboard = { writeText: async (text) => copied.push(text) }; };
  const site = await openSite(t, { clock, server, storage: loggedInAs('owner'), beforeRun, ...options });
  await site.askShare();
  return { site, server, share, copied };
}

// ── 공유받기 ──

test('301, 327: 로그인하지 않아도 초대 링크로 공유한 캐릭터를 보고, 수정하는 버튼은 없다', async (t) => {
  const { site, server } = await join(t, { nicknames: ['달빛궁수', '힐러순이'] });
  assert.equal(site.mode(), 'view_only');
  assert.equal(site.sharedName(), '달빛궁수');
  assert.deepEqual(site.nicknames(), ['달빛궁수'], `공유하지 않은 캐릭터가 보임: ${LEAK}`);
  assert.ok(site.recordOf('zakum'));
  const before = site.timeLeft('zakum');
  await site.pass(HOUR);
  assert.notEqual(site.timeLeft('zakum'), before, '남은 시간이 줄어들지 않음');

  assert.deepEqual([site.canAdd(), site.canEditCharacters(), site.canRecord('zakum'), site.canShare()], [false, false, false, false], `수정하는 버튼이 보임: ${VIEW_ONLY}`);

  const owner = server.accounts.get('owner');
  owner.characters.push({ id: 999, createRequestId: 'x', nickname: '나중에', records: {} });
  owner.characters[0].nickname = '바꾼 닉네임';
  await site.returnToTab();
  assert.deepEqual([site.nicknames(), site.sharedName()], [['바꾼 닉네임'], '바꾼 닉네임'], '닉네임을 바꾸면 공유받은 사람에게도 바뀌어야 한다 (S-15)');
});

test('305, 328: 들어오면 주소가 타이머 주소로 바뀌고, 그 주소만으로 다시 열 수 있다', async (t) => {
  const { site, server, share } = await join(t);
  assert.equal(site.address(), `timer/?id=${share.address}`);
  assert.equal(site.window.history.length, 1, '초대 링크가 방문 기록에 남으면, 주소를 복사해 보냈을 때 다른 사람도 들어올 수 있다');
  assert.ok(!JSON.stringify(site.stored()).includes(share.inviteCode), '초대 링크가 저장 공간에 남음');

  const again = await site.reopen({ address: site.address() });
  assert.deepEqual([again.mode(), again.sharedName()], ['view_only', '달빛궁수']);
  assert.equal(server.sent('POST /shared/join').length, 1);
});

test('315: 초대 링크로 들어가는 응답이 끊겨도 한 사람으로 센다', async (t) => {
  const { clock, server, share } = startShared();
  server.plan('POST /shared/join', lost);
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });
  assert.equal(site.mode(), 'view_only');
  assert.equal(share.viewers.size, 1);
});

test('초대 링크로 들어가는 중에 서버와 끊기면, 다시 연결됐을 때 이어서 들어간다', async (t) => {
  const { clock, server, share } = startShared();
  server.planAll(down);
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });
  assert.equal(site.mode(), 'offline');
  server.planAll(null);
  await site.connect();
  assert.equal(site.mode(), 'view_only');
  assert.equal(share.viewers.size, 1);
});

test('165: 저장 공간이 부족해 초대 링크로 들어가지 못하면 알리고, 공간이 생기면 들어간다', async (t) => {
  const { clock, server, share } = startShared();
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}`, beforeRun: fillStorage });
  assert.equal(site.mode(), 'storage_full');
  site.setStorageFull(false);
  await site.pressStatusButton();
  assert.equal(site.mode(), 'view_only');
});

test('336: 처음 온 사람이 두 탭에서 초대 링크를 함께 열어도 한 사람으로 센다', async (t) => {
  const { clock, server, share } = startShared();
  const address = `invite/?code=${share.inviteCode}`;
  const held = hold();
  server.plan('POST /shared/join', held);
  const first = await openSite(t, { clock, server, address });
  const second = await first.openOtherTab({ address }); // 다른 탭이 적은 값을 아직 모르는 탭
  held.release();
  await first.settle();
  assert.deepEqual([first.mode(), second.mode()], ['view_only', 'view_only']);
  assert.equal(share.viewers.size, 1, '주인에게 보이는 인원수가 실제보다 많음');
});

test('337: 초대 링크가 요청 수 제한에 걸리면 서버 장애가 아니라 잠시 뒤 다시 하라고 알린다', async (t) => {
  const { clock, server, share } = startShared();
  server.plan('POST /shared/join', reject('too_many_requests'));
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });
  assert.equal(site.mode(), 'too_many_requests');
  assert.deepEqual(site.statusActions(), ['retry'], '다시 시도할 방법이 없음');
  await site.pressStatusButton();
  assert.equal(site.mode(), 'view_only');
});

test('313, 340: 보던 캐릭터를 주인이 지우면 사본 대신 권한 오류 화면을 보여준다', async (t) => {
  const { site, server } = await join(t, { nicknames: ['달빛궁수', '힐러순이'] });
  const address = site.address();
  const owner = server.accounts.get('owner');
  owner.characters = owner.characters.slice(1);
  await site.returnToTab();
  assert.equal(site.mode(), 'not_shared');
  assert.deepEqual([site.nicknames(), site.sharedName()], [[], null], `지운 캐릭터의 기록이 남아 있음: ${LEAK}`);
  server.planAll(down);
  const offline = await site.reopen({ address });
  assert.deepEqual(offline.nicknames(), [], `지운 사본이 다시 보임: ${LEAK}`);
});

test('136: 공유받은 타이머는 사본이 있어도 응답이 올 때까지 로딩을 보여준다', async (t) => {
  const { site, server, share } = await join(t);
  const slow = hold();
  server.plan(`GET /shared/${share.address}`, slow);
  const again = await site.reopen({ address: site.address() });
  assert.equal(again.mode(), 'loading');
  assert.deepEqual(again.nicknames(), [], `서버가 확인하기 전에 사본을 보여줌: ${LEAK}`);
  slow.release();
  await again.settle();
  assert.deepEqual(again.nicknames(), ['달빛궁수']);
});

test('316: 서버와 연결하지 못하면 공유받은 타이머의 사본을 보여주고, 다시 연결되면 최신 내용을 보여준다', async (t) => {
  const { site, server } = await join(t);
  server.planAll(down);
  const again = await site.reopen({ address: site.address() });
  assert.deepEqual([again.mode(), again.sharedName(), again.nicknames()], ['offline', '달빛궁수', ['달빛궁수']]);
  server.planAll(null);
  await again.connect();
  assert.equal(again.mode(), 'view_only');
});

test('308: 공유가 초기화되면 사본 대신 권한 오류 화면을 보여주고 사본을 지운다', async (t) => {
  const { site, server, share } = await join(t);
  const address = site.address();
  share.viewers.clear();
  await site.returnToTab();
  assert.equal(site.mode(), 'not_shared');
  assert.deepEqual([site.nicknames(), site.sharedName()], [[], null], `권한이 없어졌는데 기록이 남아 있음: ${LEAK}`);

  server.planAll(down);
  const offline = await site.reopen({ address });
  assert.deepEqual(offline.nicknames(), [], `지운 사본이 다시 보임: ${LEAK}`);
});

test('304, 326: 볼 수 없는 이유마다 다른 안내가 나오고, 주소는 그대로다', async (t) => {
  const { clock, server, share } = startShared();
  const open = (address, code) => openSite(t, { clock, server, address, storage: code ? loggedInAs(code) : {} });
  server.addShare('stranger', { nicknames: ['남의 캐릭터'] });
  const shared = `timer/?id=${share.address}`;
  const invalid = `invite/?code=${'A'.repeat(22)}`;
  const guest = await open(shared);
  const account = await open(shared, 'stranger');
  const invite = await open(invalid);

  assert.deepEqual([guest.mode(), account.mode(), invite.mode()], ['not_shared', 'not_shared', 'invite_invalid']);
  // 로그인하지 않았으면 로그인하라는 버튼이 더 있어, 세 경우가 서로 다른 안내다.
  assert.deepEqual([guest, account, invite].map((site) => site.statusActions()), [['log_in', 'open_list'], ['open_list'], ['open_list']]);
  assert.deepEqual([guest, account, invite].map((site) => site.address()), [shared, shared, invalid]);
  for (const site of [guest, account, invite]) {
    assert.ok(!site.document.body.textContent.includes('달빛궁수'), `닉네임이 보임: ${LEAK}`);
    assert.deepEqual(site.nicknames(), []);
  }
});

test('314: 잘린 링크는 서버에 보내지 않고 쓸 수 없는 링크라고 알린다', async (t) => {
  for (const [address, mode] of [['invite/?code=abc', 'invite_invalid'], ['invite/', 'invite_invalid'], ['timer/?id=../timer', 'not_shared'], ['timer/', 'not_shared']]) {
    const site = await openSite(t, { address });
    assert.equal(site.mode(), mode, address);
    assert.deepEqual(site.server.requests, []);
  }
});

test('312: 내가 공유한 타이머의 링크를 열면 내 타이머가 열린다', async (t) => {
  const { clock, server, share } = startShared();
  for (const address of [`invite/?code=${share.inviteCode}`, `timer/?id=${share.address}`]) {
    const site = await openSite(t, { clock, server, address, storage: loggedInAs('owner') });
    assert.deepEqual([site.address(), site.mode(), site.sharedName()], ['', 'ready', null]);
    assert.equal(site.canRecord('zakum'), true);
  }
});

test('338: 내가 공유한 타이머의 링크를 여는 중에 서버와 끊기면 내 사본을 보여준다', async (t) => {
  const { clock, server, share } = startShared();
  const site = await openSite(t, { clock, server, storage: loggedInAs('owner') });
  server.plan('GET /timer', down);
  const again = await site.reopen({ address: `invite/?code=${share.inviteCode}` });
  assert.deepEqual([again.mode(), again.nicknames()], ['offline', ['달빛궁수']]);
});

test('317: 공유받은 타이머를 보는 동안 이 브라우저의 내 타이머와 사본은 그대로다', async (t) => {
  const { clock, server, share } = startShared();
  const mine = await openSite(t, { clock, server });
  await mine.start('내 캐릭터');
  const copy = mine.copiedCharacters();
  const joined = await mine.reopen({ address: `invite/?code=${share.inviteCode}` });
  const slow = hold();
  server.plan(`GET /shared/${share.address}`, slow);
  const shared = await joined.reopen({ address: joined.address() });
  assert.deepEqual(shared.nicknames(), [], '기다리는 동안 내 캐릭터를 공유받은 타이머처럼 보여줌');
  slow.release();
  await shared.settle();
  assert.deepEqual(shared.nicknames(), ['달빛궁수']);
  assert.deepEqual(shared.copiedCharacters(), copy);
  const reopened = await shared.reopen();
  assert.deepEqual(reopened.nicknames(), ['내 캐릭터']);
});

// ── 로그인 ──

test('309, 329: 권한 오류 화면에서 로그인하면 보려던 타이머로 돌아온다', async (t) => {
  const { clock, server, share } = startShared();
  server.addShare('viewer');
  share.viewers.add('viewer');
  const address = `timer/?id=${share.address}`;
  const site = await openSite(t, { clock, server, address });
  await site.pressStatusButton(0);
  await site.accept();
  assert.equal(site.sentTo().searchParams.get('redirect_uri'), SITE, '디스코드에 등록하지 않은 주소로 돌아오게 하면 로그인할 수 없다');
  const back = await site.returnFromDiscord({ code: 'viewer' });
  assert.deepEqual([back.mode(), back.address(), back.modalKind()], ['view_only', address, null]);
});

test('309: 초대 링크로 들어온 뒤 로그인하면 읽기 권한이 계정으로 옮겨진다', async (t) => {
  const { site, share } = await join(t);
  await site.askList();
  await site.logInFromList();
  await site.accept();
  const back = await site.returnFromDiscord({ code: 'viewer' });
  assert.deepEqual([back.mode(), back.sharedName()], ['view_only', '달빛궁수']);
  assert.deepEqual([...share.viewers], ['viewer']);
  assert.equal(back.guestKey(), null);
});

test('쓸 수 없는 초대 링크에서 로그인하면 내 타이머로 돌아오고, 취소하면 로그인 모달을 다시 보여준다', async (t) => {
  const site = await openSite(t, { address: 'invite/?code=abc' });
  await site.pressStatusButton(0);
  await site.logInFromList();
  await site.accept();
  const cancelled = await site.returnFromDiscord({ error: 'access_denied' });
  assert.deepEqual([cancelled.address(), cancelled.loginFailure()], ['', 'cancelled']);
  await cancelled.accept();
  const back = await cancelled.returnFromDiscord({ code: 'me' });
  assert.deepEqual([back.address(), back.mode()], ['', 'ready']);
});

test('321: 로그인하지 않고 공유를 누르면 로그인 모달이 열리고, 로그인하면 공유 모달이 바로 열린다', async (t) => {
  const site = await openSite(t);
  await site.start('달빛궁수');
  await site.askShare();
  assert.equal(site.modalKind(), 'login_for_share');
  assert.deepEqual(site.server.sent('POST /share'), []);
  await site.accept();

  const cancelled = await site.returnFromDiscord({ error: 'access_denied' });
  assert.deepEqual([cancelled.modalKind(), cancelled.loginFailure()], ['login_for_share', 'cancelled']);
  await cancelled.accept();
  const back = await cancelled.returnFromDiscord({ code: 'me' });
  assert.equal(back.modalKind(), 'share');
  await back.pressEscape();
  const reopened = await back.reopen();
  assert.equal(reopened.modalKind(), null, '다시 열 때마다 공유 모달이 열림');
});

test('321: 기록을 합칠지 먼저 묻고, 고르면 공유 모달을 연다', async (t) => {
  const { clock, server } = startShared();
  const site = await openSite(t, { clock, server });
  await site.start('브라우저');
  await site.askShare();
  await site.accept();
  const back = await site.returnFromDiscord({ code: 'owner' });
  assert.equal(back.canMerge(), true);
  await back.accept();
  assert.equal(back.modalKind(), 'share');
});

test('공유받은 타이머에서 로그인해도 서버를 쓰기 전의 기록을 먼저 옮긴다', async (t) => {
  const { clock, server, share } = startShared();
  const storage = { nick_char1: '예전 캐릭터', boss_char1_zakum: JSON.stringify({ clearTime: clock.now - HOUR }) };
  const site = await openSite(t, { clock, server, storage, address: `invite/?code=${share.inviteCode}` });
  assert.equal(server.timers.size, 0, '공유받은 타이머를 보기만 했는데 내 타이머를 만듦');
  await site.askList();
  await site.logInFromList();
  await site.accept();
  assert.equal(site.sharedName(), '달빛궁수');
  await site.returnFromDiscord({ code: 'me' });
  assert.deepEqual(server.accounts.get('me').characters.map(({ nickname }) => nickname), ['예전 캐릭터']);
});

test('227: 다른 창에서 로그아웃하면 공유받은 타이머도 바로 사라진다', async (t) => {
  const { clock, server, share } = startShared();
  server.addShare('viewer');
  share.viewers.add('viewer');
  const site = await openSite(t, { clock, server, storage: loggedInAs('viewer'), address: `timer/?id=${share.address}` });
  assert.equal(site.mode(), 'view_only');
  site.changeLoginInOtherTab(null);
  await site.noticeStorage();
  assert.deepEqual([site.mode(), site.nicknames()], ['not_shared', []]);
});

test('다른 탭에서 초대 링크로 들어오면, 권한이 없다던 탭에서도 바로 보인다', async (t) => {
  const { clock, server, share } = startShared();
  const site = await openSite(t, { clock, server, address: `timer/?id=${share.address}` });
  assert.equal(site.mode(), 'not_shared');
  share.viewers.add('다른 탭에서 만든 읽기 키');
  site.setGuestKeyInOtherTab('다른 탭에서 만든 읽기 키');
  await site.noticeStorage();
  assert.equal(site.mode(), 'view_only');
});

test('222: 로그인이 풀렸으면 공유받은 타이머의 사본도 모두 지운다', async (t) => {
  const { clock, server, share } = startShared();
  server.addShare('viewer');
  share.viewers.add('viewer');
  const address = `timer/?id=${share.address}`;
  const site = await openSite(t, { clock, server, storage: loggedInAs('viewer'), address });
  server.accounts.get('viewer').version += 1; // 다른 기기에서 모든 기기를 로그아웃했다
  const mine = await site.reopen();
  assert.equal(mine.mode(), 'login_expired');
  assert.ok(!JSON.stringify(mine.stored()).includes('달빛궁수'), `로그인이 풀린 브라우저에 남의 기록이 남음: ${LEAK}`);
});

test('221: 로그아웃하면 공유받은 타이머의 사본도 지운다', async (t) => {
  const { clock, server, share } = startShared();
  server.addShare('viewer', { nicknames: ['내 캐릭터'] });
  share.viewers.add('viewer');
  const shared = await openSite(t, { clock, server, storage: loggedInAs('viewer'), address: `timer/?id=${share.address}` });
  const mine = await shared.reopen();
  assert.ok(JSON.stringify(mine.stored()).includes('달빛궁수'));
  await mine.logOut();
  assert.ok(!JSON.stringify(mine.stored()).includes('달빛궁수'), `로그아웃한 브라우저에 남의 기록이 남음: ${LEAK}`);
});

// ── 공유하기 ──

test('공유를 누르면 초대 링크가 나오고 복사할 수 있다', async (t) => {
  const { site, share, copied } = await openShareModal(t);
  const link = `${SITE}invite/?code=${share.inviteCode}`;
  assert.deepEqual(site.shown(), { character: '달빛궁수', link });
  await site.copyInvite();
  assert.deepEqual(copied, [link]);
  assert.ok(!site.modalText().includes(share.address) && !site.shown().link.includes(share.address), '초대 링크가 아닌 타이머 주소를 보여주면, 받은 사람이 열 수 없다 (S-8)');
});

test('318: 캐릭터를 저장하지 않고 공유하면, 만들어진 첫 캐릭터를 이어서 쓴다', async (t) => {
  const site = await openSite(t, { storage: loggedInAs('me'), server: emptyAccount() });
  const { characters } = site.server.accounts.get('me');
  const slow = hold();
  site.server.plan('POST /share', slow);
  await site.askShare();
  assert.deepEqual([site.canRecord('zakum'), site.canAdd()], [false, false], '공유하는 중에 격파를 누르면 첫 캐릭터가 두 개 생긴다');
  slow.release();
  await site.settle();
  assert.equal(site.modalKind(), 'share');
  await site.pressEscape();
  await site.recordNow('zakum');
  assert.deepEqual(site.nicknames(), [FIRST]);
  assert.deepEqual(characters.map(({ nickname, records }) => [nickname, Object.keys(records)]), [[FIRST, ['zakum']]]);
});

test('318: 공유하며 만든 첫 캐릭터를 다시 불러오지 못해도, 공유 모달에서 그 캐릭터가 골라져 있다', async (t) => {
  const site = await openSite(t, { storage: loggedInAs('me'), server: emptyAccount() });
  site.server.plan('GET /timer', down);
  await site.askShare();
  assert.deepEqual([site.modalKind(), site.shareChoices(), site.shown().character], ['share', [FIRST], FIRST], '어느 캐릭터의 링크인지 알 수 없음');
});

test('318: 첫 캐릭터를 만든 응답을 받지 못해도 하나만 생긴다', async (t) => {
  const site = await openSite(t, { storage: loggedInAs('me'), server: emptyAccount() });
  site.server.plan('POST /share', lost, lost);
  await site.askShare();
  assert.equal(site.modalKind(), 'share_unsure');
  await site.accept();
  await site.recordNow('zakum');
  assert.equal(site.server.accounts.get('me').characters.length, 1);
});

test('333: 공유하는 사이에 탭을 다녀와도, 늦게 온 예전 내용이 첫 캐릭터를 하나 더 만들게 하지 않는다', async (t) => {
  const site = await openSite(t, { storage: loggedInAs('me'), server: emptyAccount() });
  const share = hold({ name: '기다렸다가 처리' });
  const load = hold();
  site.server.plan('POST /share', share);
  site.server.plan('GET /timer', load);
  await site.askShare();
  await site.returnToTab();
  share.release();
  await site.settle();
  load.release();
  await site.settle();
  await site.pressEscape();
  await site.recordNow('zakum');
  const { characters } = site.server.accounts.get('me');
  assert.deepEqual(characters.map(({ nickname, records }) => [nickname, Object.keys(records)]), [[FIRST, ['zakum']]]);
});

test('복사할 수 없는 브라우저에서는 링크를 선택해 둔다', async (t) => {
  const { site } = await openShareModal(t, { beforeRun() {} });
  await site.copyInvite();
  assert.equal(site.shareMessage(), 'copy_failed', '복사하지 못한 것을 알 수 없음');
  assert.equal(site.document.activeElement.value, site.shown().link);
});

test('306: 초대 링크를 새로 만들면 새 링크를 보여준다', async (t) => {
  const { site, share } = await openShareModal(t);
  const before = site.shown().link;
  await site.makeNewInvite();
  assert.notEqual(site.shown().link, before);
  assert.equal(site.shown().link, `${SITE}invite/?code=${share.inviteCode}`);
});

test('323: 들어온 사람이 있으면 인원수를 알리고 물은 뒤에 초기화하고, 없으면 묻지 않는다', async (t) => {
  const { site, server, share } = await openShareModal(t);
  // 창을 연 뒤에 들어온 사람도 센다.
  share.viewers.add('a').add('b').add('c');
  await site.resetShare();
  assert.equal(site.modalKind(), 'reset_share');
  assert.equal(site.modalCount(), 3, '몇 명이 볼 수 없게 되는지 알 수 없음');
  await site.cancel();
  assert.equal(site.modalKind(), 'share');
  assert.deepEqual([server.sent('POST /share/reset').length, share.viewers.size], [0, 3]);

  await site.resetShare();
  await site.accept();
  assert.equal(share.viewers.size, 0);
  assert.equal(site.shown().link, `${SITE}invite/?code=${share.inviteCode}`);
  await site.resetShare();
  assert.deepEqual([site.modalKind(), server.sent('POST /share/reset').length], ['share', 2]);
});

test('341: 보고 있는 캐릭터를 고른 채로 열고, 다른 캐릭터를 고르면 그 캐릭터의 링크를 보여준다', async (t) => {
  const { site, server, share } = await openShareModal(t, { shared: { nicknames: ['달빛궁수', '힐러순이'] } });
  assert.deepEqual([site.shareChoices(), site.shown().character], [['달빛궁수', '힐러순이'], '달빛궁수']);
  await site.pressEscape();
  await site.select(1);
  await site.askShare();
  const second = [...server.shares.values()].find(({ inviteCode }) => inviteCode !== share.inviteCode);
  assert.deepEqual(site.shown(), { character: '힐러순이', link: `${SITE}invite/?code=${second.inviteCode}` }, '보고 있지 않은 캐릭터를 공유하게 됨');

  share.viewers.add('a');
  await site.chooseShared('달빛궁수');
  assert.deepEqual(site.shown(), { character: '달빛궁수', link: `${SITE}invite/?code=${share.inviteCode}` });
  await site.resetShare();
  assert.equal(site.modalCount(), 1, '고른 캐릭터에 들어온 사람 수가 아님');
  await site.cancel();
  assert.equal(second.viewers.size, 0);
});

test('343: 공유 모달에서 다른 탭이 지운 캐릭터를 고르면 알리고 최신 내용을 불러온다', async (t) => {
  const { site, server } = await openShareModal(t, { shared: { nicknames: ['달빛궁수', '힐러순이'] } });
  const owner = server.accounts.get('owner');
  owner.characters = owner.characters.slice(0, 1);
  await site.chooseShared('힐러순이');
  assert.equal(site.modalKind(), 'character_gone');
  await site.accept();
  assert.deepEqual([site.modalKind(), site.nicknames()], [null, ['달빛궁수']]);
});

test('003: 공유, 목록, 합치기도 서버가 확인하기 전에는 화면을 바꾸지 않고, 다시 눌러도 요청은 하나다', async (t) => {
  const isSaving = (site) => site.shareMessage() === 'saving';
  // open: 누르기 직전의 사이트   act: 한 번 누르기   shown: 서버가 확인한 뒤에만 바뀌어야 하는 화면   isBusy: 기다리는 중이 보이는지
  const cases = [
    {
      route: 'POST /share',
      open: async () => (await openShareModal(t, { shared: { nicknames: ['달빛궁수', '힐러순이'] } })).site,
      act: (site) => site.chooseShared('힐러순이'),
      shown: (site) => site.shown().link,
      isBusy: (site) => isSaving(site) && !site.canChooseShared(),
    },
    { route: 'POST /share/new-invite', open: async () => (await openShareModal(t)).site, act: (site) => site.makeNewInvite(), shown: (site) => site.shown().link, isBusy: isSaving },
    { route: 'POST /share/reset', open: async () => (await openShareModal(t)).site, act: (site) => site.resetShare(), shown: (site) => site.shown().link, isBusy: isSaving },
    {
      route: 'POST /shared/remove',
      open: async () => (await join(t)).site,
      async act(site) {
        await site.askList(); // 기다리는 동안에는 목록이 열리지 않는다
        if (site.modalKind() !== 'timer_list') return;
        await site.leaveListed(0);
        await site.accept();
      },
      shown: (site) => [site.sharedName(), site.sentTo()?.href ?? null],
      isBusy: (site) => site.isListBusy(),
    },
    {
      route: 'POST /account/merge',
      async open() {
        const first = await openSite(t);
        await first.start('브라우저1');
        first.server.accounts.set('me', { name: '유저', avatarUrl: null, version: 1, characters: [{ id: 1000, createRequestId: crypto.randomUUID(), nickname: '계정1', records: {} }] });
        return first.logIn('me');
      },
      async act(site) {
        if (site.modalKind() === 'merge') await site.accept();
      },
      shown: (site) => site.nicknames(),
      isBusy: (site) => site.mode() === 'loading',
    },
  ];
  for (const { route, open, act, shown, isBusy } of cases) {
    const site = await open();
    const sentBefore = site.server.sent(route).length;
    const before = shown(site);
    const late = hold();
    site.server.plan(route, late);
    await act(site);
    await act(site);
    assert.deepEqual(shown(site), before, `${route}: 저장되기 전에 화면이 바뀜: 저장에 실패한 것을 저장된 줄 아는 것을 막기 위한 규칙`);
    assert.equal(isBusy(site), true, `${route}: 기다리는 중인 것을 알 수 없음`);

    late.release();
    await site.settle();
    assert.notDeepEqual(shown(site), before, `${route}: 서버가 확인했는데 화면이 바뀌지 않음`);
    assert.equal(isBusy(site), false, route);
    assert.equal(site.server.sent(route).length - sentBefore, 1, `${route}: 기다리는 동안 다시 눌러 요청을 두 번 보냄: 같은 일이 두 번 처리되는 것을 막기 위한 규칙`);
  }
});

test('330: 초대 링크를 새로 만들었는지 확인하지 못하면, 막혔을 수 있는 예전 링크를 치운다', async (t) => {
  const { site, server } = await openShareModal(t);
  server.planAll(down);
  await site.makeNewInvite();
  assert.equal(site.modalKind(), 'share_unsure');
  await site.accept();
  assert.equal(site.modalKind(), null);
});

test('334: 초대 링크를 새로 만드는 중에 공유를 다시 열면, 앞의 요청이 끝난 뒤의 링크를 보여준다', async (t) => {
  const { site, server, share } = await openShareModal(t);
  server.plan('POST /share/new-invite', silent);
  await site.makeNewInvite();
  await site.pressEscape();
  await site.askShare();
  await site.pass(5000); // 시간이 초과돼 다시 보낸다
  assert.equal(site.shown().link, `${SITE}invite/?code=${share.inviteCode}`, '이미 막힌 링크를 복사해 보내게 됨');
});

test('335: 다른 탭에서 로그아웃하거나 계정을 바꾸면 공유 모달, 목록, 프로필을 닫는다', async (t) => {
  const leak = '로그아웃한 계정의 초대 링크, 공유받은 타이머, 디스코드 이름이 남에게 보이는 것을 막기 위한 규칙';
  const opened = {
    profile: async (site) => site.openProfile(),
    share: async (site) => site.askShare(),
    reset_share: async (site) => { await site.askShare(); await site.resetShare(); },
    timer_list: async (site) => site.askList(),
    leave_timer: async (site) => { await site.askList(); await site.leaveListed(0); },
  };
  for (const [kind, open] of Object.entries(opened)) {
    const { clock, server, share } = startShared();
    share.viewers.add('손님');
    server.addShare('other').viewers.add('owner');
    const site = await openSite(t, { clock, server, storage: loggedInAs('owner') });
    await open(site);
    assert.equal(site.modalKind(), kind);
    if (kind === 'share') site.changeLoginInOtherTab('other');
    else site.changeLoginInOtherTab(null);
    await site.noticeStorage();
    assert.equal(site.modalKind(), null, `${kind}: ${leak}`);
    assert.deepEqual([server.sent('POST /share/reset').length, server.sent('POST /shared/remove').length], [0, 0]);
  }
});

test('요청이 너무 많다고 거절하면 공유 모달을 그대로 두고 알린다', async (t) => {
  const { site, server } = await openShareModal(t);
  const before = site.shown().link;
  server.plan('POST /share/new-invite', reject('too_many_requests'));
  await site.makeNewInvite();
  assert.equal(site.modalKind(), 'too_many_requests');
  await site.accept();
  assert.deepEqual([site.modalKind(), site.shown().link], ['share', before]);
});

test('331: 공유 모달을 열어 둔 사이에 다른 탭에서 계정을 바꾸면 보내지 않는다', async (t) => {
  const { site, server } = await openShareModal(t);
  const other = server.addShare('other');
  const { inviteCode } = other;
  site.changeLoginInOtherTab('other');
  await site.resetShare();
  assert.equal(site.modalKind(), 'owner_changed');
  assert.deepEqual([server.sent('POST /share/reset').length, other.inviteCode], [0, inviteCode], WRONG_TIMER);
});

// ── 타이머 목록 ──

test('342: 타이머 목록은 공유받은 적이 있을 때만 보이고, 캐릭터마다 따로 나오며, 고른 캐릭터를 연다', async (t) => {
  const { clock, server, share } = startShared();
  const other = server.addShare('other', { nicknames: ['다른 캐릭터'] });
  const more = server.shareMore('owner', '힐러순이');
  const mine = await openSite(t, { clock, server });
  assert.equal(mine.canOpenList(), false);

  const first = await mine.reopen({ address: `invite/?code=${share.inviteCode}` });
  const second = await first.reopen({ address: `invite/?code=${other.inviteCode}` });
  const third = await second.reopen({ address: `invite/?code=${more.inviteCode}` });
  assert.deepEqual(third.nicknames(), ['힐러순이']);
  await third.askList();
  assert.deepEqual(third.listed(), ['달빛궁수', '다른 캐릭터', '힐러순이']);
  await third.openListed('달빛궁수');
  const opened = await third.follow();
  assert.deepEqual([opened.sharedName(), opened.nicknames()], ['달빛궁수', ['달빛궁수']]);
  await opened.askList();
  await opened.openMine();
  const back = await opened.follow();
  assert.deepEqual([back.address(), back.sharedName(), back.canOpenList()], ['', null, true]);
});

test('339: 쓸 수 없는 초대 링크만 열어 봤으면 타이머 목록 버튼이 나오지 않는다', async (t) => {
  const site = await openSite(t, { address: 'invite/?code=aaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(site.mode(), 'invite_invalid');
  const mine = await site.reopen({ address: '' });
  assert.equal(mine.canOpenList(), false);
});

test('325: 목록에서 지우면 내 목록에서만 사라진다', async (t) => {
  const { site, share } = await join(t);
  share.viewers.add('다른 사람');
  await site.askList();
  await site.leaveListed(0);
  await site.cancel();
  assert.equal(site.modalKind(), 'timer_list', '취소하면 목록으로 돌아가야 한다');
  assert.equal(share.viewers.size, 2);

  await site.leaveListed(0);
  await site.accept();
  assert.deepEqual([...share.viewers], ['다른 사람']);
  assert.equal(site.sentTo().href, SITE, '볼 수 없게 된 타이머에 머무름');
  assert.ok(!JSON.stringify(site.stored()).includes('달빛궁수'), '지운 타이머의 사본이 남음');
});

test('331: 목록에서 지울지 묻는 사이에 다른 탭에서 계정을 바꾸면 보내지 않는다', async (t) => {
  const { site, server } = await join(t);
  server.addShare('other');
  await site.askList();
  await site.leaveListed(0);
  site.changeLoginInOtherTab('other');
  await site.accept();
  assert.equal(site.modalKind(), 'owner_changed');
  assert.deepEqual(server.sent('POST /shared/remove'), [], WRONG_TIMER);
});

test('332: 저장하는 중에 다른 타이머를 고르면, 저장이 끝난 뒤에 연다', async (t) => {
  const { clock, server, share } = startShared();
  server.addShare('me', { nicknames: ['내 캐릭터'] });
  share.viewers.add('me');
  const site = await openSite(t, { clock, server, storage: loggedInAs('me') });
  const slow = hold();
  server.plan('POST /timer/record', slow);
  await site.recordNow('zakum');
  await site.askList();
  await site.openListed('달빛궁수');
  assert.equal(site.sentTo(), null, '페이지를 먼저 옮기면, 차례를 기다리던 저장이 사라진다');
  slow.release();
  await site.settle();
  assert.equal(site.sentTo().href, `${SITE}timer/?id=${share.address}`);
});

test('325: 보고 있지 않은 타이머를 지우면 목록에 머무른다', async (t) => {
  const { site, server } = await join(t);
  const other = server.addShare('other', { nicknames: ['토요 공대'] });
  other.viewers.add(site.guestKey());
  await site.askList();
  await site.leaveListed(1);
  await site.accept();
  assert.deepEqual([site.modalKind(), site.listed(), site.sentTo()], ['timer_list', ['달빛궁수'], null]);
});

test('목록을 불러오지 못하면 빈 목록을 보여주지 않고 알린다', async (t) => {
  const { site, server } = await join(t);
  server.planAll(down);
  await site.askList();
  assert.equal(site.modalKind(), 'list_failed');
});

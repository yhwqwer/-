// 보스 카드 가리기. 번호는 docs/보스-카드-가리기/hide-cards-test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { down, hold, lost, reject } from './fake-server.js';
import { NOTICE_MS } from '../js/screens/hidden-notice.js';
import { FIRST, HOUR, NOW, createClock, openSite, shownTime, startServer } from './open-site.js';

const ZAKUM = { id: 'zakum', name: '일반자쿰', cooldownMinutes: 1440, entrySlots: 2 };
const HORNTAIL = { id: 'horntail', name: '혼테일', cooldownMinutes: 1440, entrySlots: 1 };
const PIANUS = { id: 'pianus', name: '피아누스', cooldownMinutes: 10080, entrySlots: 1 };
const ALL = ['zakum', 'horntail', 'pianus'];

// 캐릭터 하나(달빛궁수)가 저장된 브라우저
async function openHiding(t, { start = true } = {}) {
  const clock = createClock();
  const site = await openSite(t, { clock, server: startServer(clock, { bosses: [ZAKUM, HORNTAIL, PIANUS] }) });
  if (start) await site.start('달빛궁수');
  site.server.requests.length = 0;
  return site;
}
const savedCharacters = (site) => [...site.server.timers.values()][0].characters;
const recordRequests = (site) => site.server.saves().filter(({ route }) => route.startsWith('POST /timer/record'));

test('721: 가림 설정 모드에서 카드를 누르면 가리고, 모드를 끄면 그 카드가 사라진다', async (t) => {
  const site = await openHiding(t);
  assert.equal(site.canHide(), true);
  await site.toggleHiding();
  assert.equal(site.isHidingOn(), true);

  await site.pressCard('horntail');
  const [{ id: characterId }] = savedCharacters(site);
  assert.deepEqual(site.server.sent('POST /timer/hidden'), [{ characterId, bossId: 'horntail', hidden: true }]);
  assert.deepEqual(site.fadedBosses(), ['horntail']);
  assert.deepEqual(site.bosses(), ALL, '가림 설정 모드에서 가린 카드가 보이지 않음');
  assert.equal(site.hiddenCount(), null, '모드에서는 가린 카드가 보이므로 n개를 따로 보여주지 않는다');

  await site.toggleHiding();
  assert.equal(site.isHidingOn(), false);
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);
  assert.equal(site.hiddenCount(), 1, '카드가 사라진 이유를 알 수 없음');

  const again = await site.reopen();
  assert.deepEqual(again.bosses(), ['zakum', 'pianus'], '다시 열었더니 가린 카드가 보임');
  assert.equal(again.isHidingOn(), false, '가림 설정 모드는 저장하지 않는다');
});

test('722: 가림 설정 모드에서는 카드 안의 어디를 눌러도 기록하지 않고 가리기만 바꾼다', async (t) => {
  const site = await openHiding(t);
  await site.toggleHiding();
  await site.pressCard('horntail');
  await site.pressCard('horntail');
  assert.deepEqual(site.fadedBosses(), [], '흐린 카드를 눌렀는데 다시 보이지 않음');

  await site.recordNow('pianus');
  await site.askRecordAt('horntail');
  assert.equal(site.modalKind(), null, '과거 시간 입력 창이 열림');
  await site.recordEntry('zakum', 1);
  await site.reset('pianus');
  assert.deepEqual(recordRequests(site), [], '가림 설정 모드에서 기록이나 초기화를 보냄');
  assert.deepEqual(site.server.sent('POST /timer/hidden').map(({ bossId, hidden }) => [bossId, hidden]), [
    ['horntail', true], ['horntail', false], ['pianus', true], ['horntail', true], ['zakum', true], ['pianus', false],
  ]);

  // 캐릭터 추가, 닉네임 변경은 모드에서도 할 수 있다.
  assert.equal(site.canEditCharacters(), true);
  await site.addCharacter('별빛법사');
  site.window.prompt = () => '새닉네임';
  await site.rename();
  assert.deepEqual(site.nicknames(), ['달빛궁수', '새닉네임']);
  assert.equal(site.isHidingOn(), true);

  await site.toggleHiding();
  await site.recordNow('pianus');
  assert.equal(recordRequests(site).length, 1, '모드를 끈 뒤에도 기록할 수 없음');
});

test('723: 저장하는 동안 그 카드에 로딩을 보여주고, 실패하면 무엇을 하려던 것인지 알린다', async (t) => {
  const site = await openHiding(t);
  await site.toggleHiding();
  const late = hold();
  site.server.plan('POST /timer/hidden', late);
  await site.pressCard('horntail');
  assert.equal(site.isCardSaving('horntail'), true);
  assert.deepEqual(site.fadedBosses(), [], '서버가 확인하기 전에 흐려짐');
  await site.pressCard('horntail');
  assert.equal(site.server.sent('POST /timer/hidden').length, 1, '저장하는 동안 다시 눌림');
  late.release();
  await site.settle();
  assert.equal(site.isCardSaving('horntail'), false);
  assert.deepEqual(site.fadedBosses(), ['horntail']);

  site.server.plan('POST /timer/hidden', reject('too_many_requests'));
  await site.pressCard('horntail');
  // 누구의 어느 보스를 가리려 했는지, 다시 보이려 했는지 알린다 (H-8).
  for (const word of ['달빛궁수', '혼테일', '다시 보이기']) assert.ok(site.modalText().includes(word), site.modalText());
  await site.accept();
  assert.deepEqual(site.fadedBosses(), ['horntail'], '거절됐는데 다시 보임');

  site.server.plan('POST /timer/hidden', lost, lost); // 사이트는 한 번 다시 보낸다
  await site.pressCard('pianus');
  assert.equal(site.messageOf('pianus'), 'unconfirmed');
  assert.deepEqual(site.fadedBosses(), ['horntail', 'pianus'], '확인 못 함 뒤에 불러온 최신 내용을 보여주지 않음');
});

// 아이템 칸이 없는 서버에서는 보스 구역 하나뿐이다. 아이템 칸과 함께 비는 것은 830이 확인한다.
test('724: 모든 보스를 가리면 빈 화면 대신 안내를 보여준다', async (t) => {
  const clock = createClock();
  const site = await openSite(t, { clock, server: startServer(clock, { bosses: [ZAKUM, HORNTAIL, PIANUS], items: [] }) });
  await site.start('달빛궁수');
  await site.toggleHiding();
  for (const bossId of ALL) await site.pressCard(bossId);
  assert.equal(site.isAllHiddenShown(), false);
  await site.toggleHiding();
  assert.deepEqual(site.bosses(), []);
  assert.equal(site.isAllHiddenShown(), true);
  assert.equal(site.hiddenCount(), 3);
});

test('725: 다른 캐릭터로 가도 모드는 켜진 채로, 그 캐릭터가 가린 카드만 흐리다', async (t) => {
  const site = await openHiding(t);
  await site.addCharacter('별빛법사');
  await site.select(0);
  await site.toggleHiding();
  await site.pressCard('horntail');

  await site.select(1);
  assert.equal(site.isHidingOn(), true);
  assert.deepEqual(site.fadedBosses(), [], '한 캐릭터에서 가린 카드가 다른 캐릭터에서도 가려짐');
  await site.select(0);
  assert.deepEqual(site.fadedBosses(), ['horntail']);
});

test('726: "가린 항목 n개"를 누르면 가린 것이 펼쳐지고, 하나씩 다시 보이게 할 수 있다', async (t) => {
  const site = await openHiding(t);
  await site.hide('horntail');
  await site.hide('zakum');
  assert.equal(site.hiddenList(), null, '누르지 않았는데 펼쳐짐');
  await site.pressHiddenCount();
  assert.equal(site.isHidingOn(), false);
  assert.deepEqual(site.hiddenList(), ['zakum', 'horntail']);
  assert.deepEqual(site.hiddenNames(), ['일반자쿰', '혼테일'], '무엇을 가렸는지 알 수 없음');

  await site.showAgain('horntail');
  assert.deepEqual(site.bosses(), ['horntail', 'pianus'], '누른 것만 다시 보여야 한다');
  assert.deepEqual(site.hiddenList(), ['zakum'], '하나를 되돌렸더니 목록이 접히거나 그대로임');
  await site.showAgain('zakum');
  assert.deepEqual(site.bosses(), ALL);
  assert.equal(site.hiddenCount(), null);
  const again = await site.reopen();
  assert.deepEqual(again.bosses(), ALL, '다시 보이게 한 것이 저장되지 않음');
});

test('727: 저장하지 않은 첫 캐릭터에서 가리면 캐릭터를 먼저 저장한다', async (t) => {
  const site = await openHiding(t, { start: false });
  await site.toggleHiding();
  await site.pressCard('horntail');
  assert.deepEqual(site.server.saves().map(({ route }) => route), ['POST /timer/new', 'POST /timer/character/new', 'POST /timer/hidden']);
  const [character] = savedCharacters(site);
  assert.equal(character.nickname, FIRST);
  assert.equal(site.server.sent('POST /timer/hidden')[0].characterId, character.id);
  assert.deepEqual(site.fadedBosses(), ['horntail']);
});

test('728: 공유받은 사람에게도 가린 카드는 보이지 않고, 가림 설정 모드는 켤 수 없다', async (t) => {
  const clock = createClock();
  const server = startServer(clock);
  const share = server.addShare('owner');
  server.accounts.get('owner').characters[0].hiddenBosses = ['zakum'];
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });

  assert.equal(site.mode(), 'view_only');
  assert.deepEqual(site.bosses(), ['papulatus', 'pianus']);
  assert.equal(site.hiddenCount(), 1);
  assert.equal(site.isAllHiddenShown(), false);
  assert.equal(site.canHide(), false, '공유받은 사람에게 눈 모양 버튼이 보임');
  assert.equal(site.canHideCard('pianus'), false, '공유받은 사람에게 가리기 버튼이 보임');
  await site.pressHiddenCount();
  assert.equal(site.hiddenList(), null, '공유받은 사람이 다시 보이게 할 수 있음');
  assert.deepEqual(site.bosses(), ['papulatus', 'pianus'], '공유받은 사람이 가린 카드를 볼 수 있음');
});

test('729: 가렸다가 다시 보이면 기록이 그대로 있고 남은 시간은 흐른 대로다', async (t) => {
  const site = await openHiding(t);
  await site.recordNow('horntail');
  await site.toggleHiding();
  await site.pressCard('horntail');
  await site.toggleHiding();
  await site.pass(HOUR);
  await site.toggleHiding();
  await site.pressCard('horntail');
  await site.toggleHiding();

  assert.equal(recordRequests(site).length, 1, '가리면서 기록을 바꿈');
  assert.deepEqual(site.recordOf('horntail'), { clear: shownTime(NOW), respawn: shownTime(NOW + 24 * HOUR) });
  assert.equal(site.isReady('horntail'), false);
});

test('730: 서버가 준 가린 보스가 이상해도 화면이 깨지지 않는다', async (t) => {
  const site = await openHiding(t);
  const [character] = savedCharacters(site);
  character.hiddenBosses = ['nope', '<img src=x onerror=alert(1)>', 42, null, 'horntail'];
  const odd = await site.reopen();
  assert.deepEqual(odd.bosses(), ['zakum', 'pianus']);
  assert.equal(odd.hiddenCount(), 1, '목록에 없는 보스까지 셈');

  for (const value of [undefined, 'horntail', { horntail: true }]) {
    character.hiddenBosses = value;
    const page = await site.reopen();
    assert.deepEqual(page.bosses(), ALL, `hiddenBosses: ${JSON.stringify(value)}`);
    assert.equal(page.hiddenCount(), null);
  }
});

test('731: 서버에 닿지 않아 사본으로 열어도 가린 카드는 보이지 않는다', async (t) => {
  const site = await openHiding(t);
  await site.toggleHiding();
  await site.pressCard('horntail');
  site.server.planAll(down);
  const offline = await site.reopen();
  assert.equal(offline.mode(), 'offline');
  assert.deepEqual(offline.bosses(), ['zakum', 'pianus']);
  assert.equal(offline.canHide(), false, '저장할 수 없는데 가림 설정 모드를 켤 수 있음');
  assert.equal(offline.hiddenCount(), 1);
  assert.equal(offline.isAllHiddenShown(), false);

  assert.equal(offline.canHideCard('pianus'), false, '저장할 수 없는데 가리기 버튼이 보임');

  // 끊긴 동안에는 펼쳐지지 않는다.
  await offline.pressHiddenCount();
  assert.equal(offline.hiddenList(), null);
  offline.server.planAll(null);
  await offline.connect();
  assert.equal(offline.mode(), 'ready');
  assert.equal(offline.isHidingOn(), false);
  assert.equal(offline.canHideCard('pianus'), true);
  await offline.recordNow('pianus');
  assert.equal(recordRequests(offline).length, 1, '다시 연결된 뒤에 기록할 수 없음');
});

test('732: 모드를 켜지 않고 카드의 가리기 버튼으로 가리고, 알림에서 바로 되돌린다', async (t) => {
  const site = await openHiding(t);
  await site.recordNow('horntail');
  await site.hide('horntail');
  const [{ id: characterId }] = savedCharacters(site);
  assert.equal(site.modalKind(), null, '가리기 전에 물음');
  assert.deepEqual(site.server.sent('POST /timer/hidden'), [{ characterId, bossId: 'horntail', hidden: true }]);
  assert.equal(recordRequests(site).length, 1, '가리면서 기록을 바꿈');
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);
  assert.ok(site.hiddenNotice()?.includes('혼테일'), '무엇을 가렸는지 알리지 않음');

  await site.undoHide();
  assert.deepEqual(site.bosses(), ALL);
  assert.deepEqual(site.recordOf('horntail'), { clear: shownTime(NOW), respawn: shownTime(NOW + 24 * HOUR) });
  assert.equal(site.hiddenNotice(), null, '되돌렸는데 알림이 남음');

  // 화면에는 모두 "가리기"로 보여서, 읽어 주는 이름에 보스가 없으면 무엇을 가리는지 알 수 없다.
  assert.ok(site.hideLabel('horntail').includes('혼테일') && site.hideLabel('pianus').includes('피아누스'));
});

test('732: 저장하지 않은 첫 캐릭터에서 가려도 되돌릴 수 있다', async (t) => {
  const site = await openHiding(t, { start: false });
  await site.hide('horntail');
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);
  await site.undoHide();
  assert.deepEqual(site.bosses(), ALL);
  assert.equal(savedCharacters(site).length, 1, '되돌리면서 캐릭터를 또 만듦');
});

test('733: 알림은 5초 뒤에 사라지고, 이어서 가리면 마지막 것을 다시 5초 동안 보여준다', async (t) => {
  const site = await openHiding(t);
  await site.hide('horntail');
  await site.pass(NOTICE_MS / 2);
  await site.hide('pianus');
  await site.pass(NOTICE_MS - 1); // 혼테일의 알림이 사라질 때는 이미 지났다
  assert.ok(site.hiddenNotice()?.includes('피아누스'), '앞의 알림의 시간으로 뒤의 알림을 지움');
  await site.pass(1);
  assert.equal(site.hiddenNotice(), null);
  assert.deepEqual(site.bosses(), ['zakum'], '알림이 사라지며 가린 것이 풀림');
  assert.equal(site.hiddenCount(), 2, '알림이 사라진 뒤에 되돌릴 방법이 없음');
});

test('734: 다른 캐릭터로 가거나, 모드를 켜거나, 이미 다시 보이게 했으면 알림이 없다', async (t) => {
  const site = await openHiding(t);
  await site.addCharacter('별빛법사');
  await site.hide('horntail');
  await site.select(0);
  assert.equal(site.hiddenNotice(), null, '다른 캐릭터에서 가린 것을 이 캐릭터에서 되돌릴 수 있는 것처럼 보임');

  await site.hide('horntail');
  await site.toggleHiding();
  assert.equal(site.hiddenNotice(), null);
  await site.pressCard('pianus');
  assert.equal(site.hiddenNotice(), null, '모드에서는 가린 카드가 보이므로 알리지 않는다');
  assert.equal(site.canHideCard('zakum'), false, '모드에서는 카드 전체를 누른다');
  await site.toggleHiding();

  await site.hide('zakum');
  await site.pressHiddenCount();
  await site.showAgain('horntail');
  assert.ok(site.hiddenNotice()?.includes('일반자쿰'), '다른 것을 다시 보이게 했는데 알림이 사라짐');
  await site.showAgain('zakum');
  assert.equal(site.hiddenNotice(), null, '이미 다시 보이는데 되돌리라고 함');
});

test('735: 서버가 확인하기 전에는 그대로 보여주고, 다시 눌러도 한 번만 보낸다', async (t) => {
  const site = await openHiding(t);
  const hiding = hold();
  site.server.plan('POST /timer/hidden', hiding);
  await site.hide('horntail');
  await site.hide('horntail');
  assert.deepEqual(site.bosses(), ALL, '서버가 확인하기 전에 가려짐');
  assert.equal(site.hiddenNotice(), null, '서버가 확인하기 전에 가렸다고 알림');
  assert.equal(site.isCardSaving('horntail'), true);
  assert.equal(site.canHideCard('horntail'), false);
  assert.equal(site.canHideCard('pianus'), true, '한 카드를 가리는 동안 다른 카드를 가릴 수 없음');
  hiding.release();
  await site.settle();
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);

  const showing = hold();
  site.server.plan('POST /timer/hidden', showing);
  await site.pressHiddenCount();
  await site.showAgain('horntail');
  assert.equal(site.isShowingAgain('horntail'), true);
  assert.equal(site.isUndoing(), true);
  await site.showAgain('horntail');
  await site.undoHide();
  await site.pass(NOTICE_MS);
  assert.ok(site.hiddenNotice(), '되돌리는 중인데 알림이 사라짐');
  assert.deepEqual(site.bosses(), ['zakum', 'pianus'], '서버가 확인하기 전에 다시 보임');
  assert.equal(site.server.sent('POST /timer/hidden').length, 2, '저장하는 동안 다시 눌림');
  showing.release();
  await site.settle();
  assert.deepEqual(site.bosses(), ALL);
});

test('736: 가리거나 다시 보이게 하지 못하면, 카드가 보이지 않아도 알 수 있게 창으로 알린다', async (t) => {
  const site = await openHiding(t);
  // 서버는 가렸지만 답을 받지 못했다. 최신 내용을 불러오면 카드가 사라져서, 카드에 적으면 볼 수 없다.
  site.server.plan('POST /timer/hidden', lost, lost); // 사이트는 한 번 다시 보낸다
  await site.hide('horntail');
  for (const word of ['달빛궁수', '혼테일', '가리기']) assert.ok(site.modalText().includes(word), site.modalText());
  await site.accept();
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);

  site.server.plan('POST /timer/hidden', down, down);
  await site.pressHiddenCount();
  await site.showAgain('horntail');
  assert.ok(site.modalText().includes('다시 보이기'), site.modalText());
  await site.accept();
  assert.deepEqual(site.bosses(), ['zakum', 'pianus'], '저장하지 못했는데 다시 보임');
});

test('736: 가리기나 되돌리기가 거절되면 이유를 알리고 화면은 그대로다', async (t) => {
  const site = await openHiding(t);
  site.server.plan('POST /timer/hidden', reject('too_many_requests'));
  await site.hide('horntail');
  for (const word of ['달빛궁수', '혼테일', '가리기']) assert.ok(site.modalText().includes(word), site.modalText());
  await site.accept();
  assert.deepEqual(site.bosses(), ALL, '거절됐는데 가려짐');
  assert.equal(site.hiddenNotice(), null, '거절됐는데 가렸다고 알림');

  await site.hide('horntail');
  site.server.plan('POST /timer/hidden', reject('too_many_requests'));
  await site.undoHide();
  assert.ok(site.modalText().includes('다시 보이기'), site.modalText());
  await site.accept();
  assert.deepEqual(site.bosses(), ['zakum', 'pianus'], '거절됐는데 다시 보임');
});

test('734: 이미 다시 보이는데 가렸다고 하지 않는다', async (t) => {
  const site = await openHiding(t);
  // 서버는 되돌렸지만 답을 받지 못했다. 최신 내용에는 카드가 다시 보인다.
  await site.hide('horntail');
  site.server.plan('POST /timer/hidden', lost, lost);
  await site.undoHide();
  await site.accept();
  assert.deepEqual(site.bosses(), ALL);
  assert.equal(site.hiddenNotice(), null);

  // 다른 기기에서 다시 보이게 했다.
  await site.hide('pianus');
  savedCharacters(site)[0].hiddenBosses = [];
  await site.returnToTab();
  assert.deepEqual(site.bosses(), ALL);
  assert.equal(site.hiddenNotice(), null);

  // 보스 타이머 탭에서 가린 것은 이벤트 탭에서 보이지 않는다.
  await site.hide('horntail');
  await site.openTab('todo');
  assert.equal(site.hiddenNotice(), null);
});

test('734: 다른 캐릭터에서 늦게 끝난 가리기가 이 캐릭터의 알림을 지우지 않는다', async (t) => {
  const site = await openHiding(t);
  await site.addCharacter('별빛법사');
  await site.select(0);
  const late = hold();
  site.server.plan('POST /timer/hidden', late);
  await site.hide('horntail');
  await site.select(1);
  await site.hide('zakum');
  late.release();
  await site.settle();
  assert.ok(site.hiddenNotice()?.includes('일반자쿰'), '방금 가린 것을 되돌릴 알림이 사라짐');
  await site.select(0);
  assert.deepEqual(site.bosses(), ['zakum', 'pianus']);
});

test('737: 키보드로 가리고 다시 보이게 해도 하던 자리를 잃지 않는다', async (t) => {
  const site = await openHiding(t);
  for (const bossId of ['horntail', 'pianus']) {
    site.focusHide(bossId);
    await site.hide(bossId);
    assert.equal(site.focusPlace(), 'count');
  }
  await site.pressHiddenCount();
  site.focusShowAgain('horntail');
  await site.showAgain('horntail');
  assert.equal(site.focusPlace(), '다시 보이기 pianus');
  await site.showAgain('pianus');
  assert.equal(site.focusPlace(), '가리기 pianus');
});

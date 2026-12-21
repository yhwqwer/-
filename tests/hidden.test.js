// 보스 카드 가리기. 번호는 docs/보스-카드-가리기/hide-cards-test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { down, hold, lost, reject } from './fake-server.js';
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

test('726: "가린 항목 n개"를 누르면 가림 설정 모드가 켜진다', async (t) => {
  const site = await openHiding(t);
  await site.toggleHiding();
  await site.pressCard('horntail');
  await site.toggleHiding();
  await site.pressHiddenCount();
  assert.equal(site.isHidingOn(), true);
  assert.deepEqual(site.fadedBosses(), ['horntail']);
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
  await site.pressHiddenCount();
  assert.equal(site.isHidingOn(), false);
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

  // 끊긴 동안 "가린 항목 n개"를 눌러도, 다시 연결된 뒤에 모드가 켜져 있지 않다.
  await offline.pressHiddenCount();
  offline.server.planAll(null);
  await offline.connect();
  assert.equal(offline.mode(), 'ready');
  assert.equal(offline.isHidingOn(), false);
  await offline.recordNow('pianus');
  assert.equal(recordRequests(offline).length, 1, '다시 연결된 뒤에 기록할 수 없음');
});

// 기간제 아이템. 번호는 docs/기간제-아이템/expiring-items-test-scenarios.md와 같다.
// 830(아이템 칸 가리기)은 보스 카드 가리기와 함께 구현한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEMS, down, hold, reject } from './fake-server.js';
import { HOUR, MINUTE, NOW, SITE, createClock, openSite, shownTime, startServer } from './open-site.js';

const DAY = 24 * HOUR;

// 캐릭터 하나(달빛궁수)가 저장된 브라우저
async function openItems(t, options = {}) {
  const site = await openSite(t, options);
  await site.start('달빛궁수');
  site.server.requests.length = 0;
  return site;
}
const savedCharacter = (site) => [...site.server.timers.values()][0].characters[0];
const emptySlot = { name: null, label: '펫 1번', used: '아직 쓰지 않음', ends: '기록 없음', weekday: null, left: '', stage: 'empty' };

test('821: 기간 버튼을 한 번 누르면 기록하고, 서버가 확인하면 끝나는 시각과 남은 시간이 보인다', async (t) => {
  const site = await openItems(t);
  assert.ok(site.isItemSectionBelowBosses(), '아이템 구역은 보스 카드 아래에 있어야 한다');
  assert.deepEqual(site.items(), ['pet', 'msw-ring', 'pendant-slot']);
  assert.deepEqual(site.itemOptions('pet', 2), ['water', 'premium-water']);

  const answer = hold();
  site.server.plan('POST /timer/item/use', answer);
  await site.useItem('pet', 2, 'water');
  assert.equal(site.itemSlotOf('pet', 2).used, '아직 쓰지 않음', '서버가 확인하기 전에 기록한 것처럼 보인다 (C-2)');
  answer.release();
  await site.settle();

  assert.deepEqual(site.server.sent('POST /timer/item/use'), [{ characterId: savedCharacter(site).id, itemId: 'pet', slotNo: 2, optionId: 'water' }]);
  assert.deepEqual(site.itemSlotOf('pet', 2), {
    name: null, label: '펫 2번', used: '생명의 물 사용', ends: shownTime(NOW + 30 * DAY), weekday: '(화)', left: '30일 0시간 남음', stage: 'ok',
  });
  assert.deepEqual(site.itemSlotOf('pet', 1), emptySlot, '다른 자리에 기록됐다');
  assert.ok(site.itemImages('pet').every((image) => image.startsWith(`${SITE}img/items/`)));
});

test('822: 1시간을 넘으면 초가 없고, 1시간 안이면 초까지 1초마다 줄어든다. 7일 안부터 눈에 띄고, 끝나면 끝났다고 보인다', async (t) => {
  const site = await openItems(t);
  await site.askUseItemAt('pet', 1);
  await site.chooseTime(NOW - 22 * DAY);
  const shown = () => { const { left, stage } = site.itemSlotOf('pet', 1); return { left, stage }; };

  assert.deepEqual(shown(), { left: '8일 0시간 남음', stage: 'ok' });
  await site.pass(DAY);
  assert.deepEqual(shown(), { left: '7일 0시간 남음', stage: 'soon' });
  await site.pass(7 * DAY - 2 * HOUR);
  assert.deepEqual(shown(), { left: '2시간 0분 남음', stage: 'soon' });
  await site.pass(HOUR + MINUTE);
  assert.deepEqual(shown(), { left: '59분 0초 남음', stage: 'urgent' });
  await site.pass(1000);
  assert.deepEqual(shown(), { left: '58분 59초 남음', stage: 'urgent' });
  await site.pass(59 * MINUTE);
  assert.deepEqual(shown(), { left: '끝남', stage: 'over' });
  assert.equal(site.itemSlotOf('pet', 1).ends, shownTime(NOW + 8 * DAY), '끝난 뒤에도 언제 끝났는지 보여야 한다');
});

test('823: 과거 시간 입력에서 쓴 것과 시각을 고른다. 미래 시각과 이미 끝났을 시각은 보내지 않는다', async (t) => {
  const site = await openItems(t);
  await site.askUseItemAt('pet', 1);
  assert.deepEqual(site.modalChoices(), ['생명의 물', '프리미엄 생명의 물']);
  site.chooseEntry(2);
  await site.chooseTime(NOW - 40 * DAY);
  assert.deepEqual(site.server.sent('POST /timer/item/use').map(({ optionId, usedAt }) => ({ optionId, usedAt })), [{ optionId: 'premium-water', usedAt: NOW - 40 * DAY }]);
  assert.equal(site.itemSlotOf('pet', 1).ends, shownTime(NOW + 50 * DAY));

  await site.askUseItemAt('pet', 1);
  assert.equal(site.chosenEntry(), 2, '지금 쓴 것을 먼저 골라 둬야 한다');
  await site.chooseTime(NOW + HOUR);
  assert.equal(site.modalKind(), 'wrong_time_future');
  await site.accept();
  await site.askUseItemAt('pet', 1);
  site.chooseEntry(1);
  await site.chooseTime(NOW - 30 * DAY);
  assert.equal(site.modalKind(), 'wrong_time_expired', '30일권을 30일 전에 썼으면 이미 끝났다');
  await site.accept();
  assert.equal(site.server.sent('POST /timer/item/use').length, 1, '잘못된 시각을 보냈다');

  await site.askUseItemAt('pendant-slot', 1);
  assert.deepEqual(site.modalChoices(), [], '선택지가 하나면 고를 것이 없다');
  await site.chooseTime(NOW - DAY);
  assert.deepEqual(site.server.sent('POST /timer/item/use')[1], { characterId: savedCharacter(site).id, itemId: 'pendant-slot', slotNo: 1, optionId: '30d', usedAt: NOW - DAY });
});

test('824: 이름이 있는 펫의 기록을 지우면 기록이 없다고 보이고 이름은 그대로다', async (t) => {
  const site = await openItems(t);
  await site.renameItemTo('pet', 1, '흰둥이');
  await site.useItem('pet', 1, 'premium-water');
  await site.resetItem('pet', 1);
  assert.deepEqual(site.itemSlotOf('pet', 1), { ...emptySlot, name: '흰둥이', label: '흰둥이' });
  assert.deepEqual(savedCharacter(site).itemSlots, { pet: { 1: { name: '흰둥이', optionId: null, usedAt: null } } });
  assert.ok(site.canUseItem('pet', 1));
});

test('825: 펫 이름을 바꾸고, 비우면 자리 번호로 보이고, 너무 긴 이름은 보내지 않고, HTML은 글자로만 보인다', async (t) => {
  const site = await openItems(t);
  await site.renameItemTo('pet', 2, '  흰둥이 ');
  assert.deepEqual(site.server.sent('POST /timer/item/name').at(-1), { characterId: savedCharacter(site).id, itemId: 'pet', slotNo: 2, name: '흰둥이' });
  assert.equal(site.itemSlotOf('pet', 2).name, '흰둥이');

  await site.renameItemTo('pet', 2, '');
  assert.equal(site.server.sent('POST /timer/item/name').at(-1).name, '');
  assert.deepEqual(site.itemSlotOf('pet', 2), { ...emptySlot, label: '펫 2번' });

  await site.renameItemTo('pet', 2, '🐶'.repeat(21));
  assert.equal(site.modalKind(), 'wrong_name');
  await site.accept();
  await site.renameItemTo('pet', 2, null);
  assert.equal(site.server.sent('POST /timer/item/name').length, 2, '너무 긴 이름이나 취소한 이름을 보냈다');

  const html = '<img src=x>'; // 이름 길이 안에 드는 HTML
  await site.renameItemTo('pet', 3, html);
  assert.equal(site.itemSlotOf('pet', 3).name, html);
  assert.ok(site.itemImages('pet').every((image) => image.startsWith(`${SITE}img/items/`)), 'HTML이 그림으로 들어갔다');
});

test('826: 저장하는 동안 그 자리에 로딩이 보이고 다시 눌러도 요청은 하나다. 실패하면 무엇을 저장하지 못했는지 알린다', async (t) => {
  const site = await openItems(t);
  const answer = hold();
  site.server.plan('POST /timer/item/use', answer);
  await site.useItem('pet', 2, 'premium-water');
  assert.ok(site.isItemSlotSaving('pet', 2));
  assert.ok(!site.canUseItem('pet', 2));
  await site.useItem('pet', 2, 'premium-water');
  assert.equal(site.server.sent('POST /timer/item/use').length, 1);
  answer.release();
  await site.settle();
  assert.ok(!site.isItemSlotSaving('pet', 2));

  site.server.plan('POST /timer/item/use', reject('item_gone'));
  const loads = site.server.requests.filter(({ route }) => route === 'GET /timer').length;
  await site.useItem('pet', 2, 'premium-water');
  assert.equal(site.modalKind(), 'item_gone');
  assert.ok(site.server.requests.filter(({ route }) => route === 'GET /timer').length > loads, '목록에서 빠진 아이템이면 최신 목록을 불러와야 한다');
  assert.ok(site.modalText().includes("'달빛궁수'의 펫 2번 프리미엄 생명의 물 기록"), site.modalText());
  await site.accept();

  site.server.plan('POST /timer/item/name', reject('invalid_input', { field: 'name' }));
  await site.renameItemTo('pet', 2, '흰둥이');
  assert.ok(site.modalText().includes("'달빛궁수'의 펫 2번 이름 변경"), site.modalText());
  await site.accept();

  site.server.plan('POST /timer/item/reset', down, down);
  await site.resetItem('pet', 2);
  assert.equal(site.itemMessageOf('pet', 2), 'unconfirmed', '확인하지 못한 저장을 그 자리에서 알려야 한다');
});

test('827: 저장하지 않은 첫 캐릭터에서 기록하거나 이름을 바꾸면 캐릭터를 먼저 저장한다', async (t) => {
  for (const act of [(site) => site.useItem('pet', 1, 'water'), (site) => site.renameItemTo('pet', 1, '흰둥이')]) {
    const site = await openSite(t);
    await act(site);
    const routes = site.server.saves().map(({ route }) => route);
    assert.deepEqual(routes.slice(-2)[0], 'POST /timer/character/new');
    const [character] = [...site.server.timers.values()][0].characters;
    assert.equal(site.server.saves().at(-1).body.characterId, character.id, '만든 캐릭터에 저장해야 한다');
    assert.equal(character.nickname, '닉네임');
  }
});

test('828: 코디 반지와 펜던트는 자리가 하나이고 이름이 없다. 펜던트는 30일권만 있다', async (t) => {
  const site = await openItems(t);
  assert.deepEqual(site.itemOptions('msw-ring'), ['30d', '90d']);
  assert.deepEqual(site.itemOptions('pendant-slot'), ['30d']);
  assert.equal(site.itemSlotOf('msw-ring', 1).label, null);
  await site.useItem('msw-ring', 1, '90d');
  assert.deepEqual(site.itemSlotOf('msw-ring', 1), {
    name: null, label: null, used: '90일권 사용', ends: shownTime(NOW + 90 * DAY), weekday: '(토)', left: '90일 0시간 남음', stage: 'ok',
  });
});

test('829: 서버가 이상한 값을 주어도 화면이 깨지지 않는다', async (t) => {
  const clock = createClock();
  const html = '<img src=x onerror=alert(1)>';
  const server = startServer(clock, {
    items: [
      ITEMS[0],
      { id: 'broken', name: '망가짐', slots: 'x', options: [] },
      { id: 'odd', name: html, slots: 1, namedSlots: false, image: '../evil', options: [{ id: 'a', name: html, durationMinutes: 60, image: 'https://evil.example/a' }, { id: 'b', name: '틀림', durationMinutes: -1 }] },
    ],
  });
  const first = await openItems(t, { clock, server });
  savedCharacter(first).itemSlots = {
    pet: { 1: { name: '흰둥이', optionId: 'gone', usedAt: NOW }, 2: { name: html, optionId: 'water', usedAt: 'abc' } },
    ghost: { 1: { name: '유령', optionId: 'x', usedAt: NOW } },
  };
  const site = await first.reopen();

  assert.deepEqual(site.items(), ['pet', 'odd'], '모양이 틀린 칸이 보이거나 쓸 수 있는 칸이 빠졌다');
  assert.deepEqual(site.itemSlotOf('pet', 1), { ...emptySlot, name: '흰둥이', label: '흰둥이' }, '목록에 없는 선택지의 기록은 기록이 없는 것처럼 보이고 이름은 보인다');
  assert.equal(site.itemSlotOf('pet', 2).name, html);
  assert.equal(site.itemSlotOf('pet', 2).stage, 'empty');
  assert.deepEqual(site.itemOptions('odd'), ['a'], '기간이 틀린 선택지가 보인다');
  assert.deepEqual(site.itemImages('odd'), [], '사이트에 없는 주소의 그림을 불러온다');

  site.server.setItems(undefined);
  await site.returnToTab();
  assert.ok(!site.isItemSectionVisible(), '아이템 칸이 없는데 구역이 보인다');
});

test('831: 공유받은 타이머에서는 아이템 기록과 펫 이름을 보기만 한다', async (t) => {
  const clock = createClock();
  const server = startServer(clock);
  const share = server.addShare('owner');
  server.accounts.get('owner').characters[0].itemSlots = { pet: { 2: { name: '흰둥이', optionId: 'water', usedAt: NOW - DAY } } };
  const site = await openSite(t, { clock, server, address: `invite/?code=${share.inviteCode}` });

  assert.equal(site.mode(), 'view_only');
  assert.equal(site.itemSlotOf('pet', 2).name, '흰둥이');
  assert.equal(site.itemSlotOf('pet', 2).left, '29일 0시간 남음');
  for (const slotNo of [1, 2, 3]) {
    assert.ok(!site.canUseItem('pet', slotNo), '볼 수만 있어야 하는 사람에게 기록 버튼이 보인다');
    assert.ok(!site.canRenameItemSlot('pet', slotNo));
  }
});

test('832: 서버에 닿지 않으면 사본에서 아이템 기록을 보여준다', async (t) => {
  const first = await openItems(t);
  await first.renameItemTo('pet', 3, '까망이');
  await first.useItem('pet', 3, 'water');
  first.server.planAll(down);
  first.clock.now += HOUR;
  const site = await first.reopen();

  assert.equal(site.mode(), 'offline');
  assert.equal(site.itemSlotOf('pet', 3).name, '까망이');
  assert.equal(site.itemSlotOf('pet', 3).ends, shownTime(NOW + 30 * DAY));
  assert.ok(!site.canUseItem('pet', 3), '서버와 끊겼는데 기록할 수 있다');
});

// 기록과 캐릭터를 바꾸면 서버에 저장하고, 서버가 확인한 내용만 남는지 확인한다. 번호는 docs/타이머-공유-및-저장/test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH } from '../js/timer-rules.js';
import { BOSSES, answer, down, hold, lost, reject, silent } from './fake-server.js';
import { FIRST, HOUR, MINUTE, NOW, openSite, shownTime } from './open-site.js';

const timerOf = (server) => {
  assert.equal(server.timers.size, 1, '타이머가 하나가 아님: 첫 번째 타이머의 기록을 잃는 것을 막기 위한 규칙');
  return [...server.timers.values()][0];
};
const savedCharacters = (server) => timerOf(server).characters.map(({ nickname, records }) => ({ nickname, records }));
const addFromOtherDevice = (server, nickname, records = {}) => {
  timerOf(server).characters.push({ id: 900 + timerOf(server).characters.length, createRequestId: crypto.randomUUID(), nickname, records });
};

// 캐릭터 하나(달빛궁수)에 기록 두 개가 저장된 유저의 브라우저. answers: 바꿀 닉네임을 물을 때 차례대로 답할 것
async function openSaved(t, answers = []) {
  const left = [...answers];
  const site = await openSite(t, { ask: () => left.shift() ?? null });
  await site.start('달빛궁수');
  await site.recordNow('zakum');
  await site.recordNow('pianus');
  site.server.requests.length = 0;
  return site;
}

// ── 첫 캐릭터 ──

test('102: 처음 온 유저가 기록하거나 닉네임을 바꾸거나 캐릭터를 추가하면, 보이던 첫 캐릭터부터 저장한다', async (t) => {
  const acts = [
    [(site) => site.recordNow('zakum'), [{ nickname: FIRST, records: { zakum: NOW } }]],
    [(site) => site.recordAt('zakum', NOW - HOUR), [{ nickname: FIRST, records: { zakum: NOW - HOUR } }]],
    [(site) => site.start('달빛궁수'), [{ nickname: '달빛궁수', records: {} }]],
    [(site) => site.addCharacter(' 별빛법사 '), [{ nickname: FIRST, records: {} }, { nickname: '별빛법사', records: {} }]],
  ];
  for (const [act, expected] of acts) {
    const site = await openSite(t);
    await act(site);
    assert.deepEqual(savedCharacters(site.server), expected);
    const nicknames = expected.map(({ nickname }) => nickname);
    assert.equal(site.selectedNickname(), nicknames.at(-1));
    for (const shown of [site, await site.reopen()]) assert.deepEqual(shown.nicknames(), nicknames);
  }
});

test('102: 첫 캐릭터로 아무것도 바꾸지 않으면 저장하지 않는다', async (t) => {
  const site = await openSite(t);
  await site.start(FIRST);
  await site.reset('zakum');
  await site.askDelete();
  await site.askRecordAt('zakum');
  await site.cancel();
  await site.askAdd();
  await site.cancel();
  assert.equal(site.modalKind(), null);
  assert.deepEqual(site.server.saves(), [], '쓰지 않는 유저의 데이터가 DB에 쌓이는 것을 막기 위한 규칙');
});

test('161: 첫 캐릭터를 저장하는 동안 다른 버튼을 눌러도 캐릭터는 하나만 생긴다', async (t) => {
  for (const route of ['POST /timer/new', 'POST /timer/character/new']) {
    for (const act of [(site) => site.recordNow('zakum'), (site) => site.start('달빛궁수')]) {
      const site = await openSite(t);
      const late = hold();
      site.server.plan(route, late);
      await act(site);
      await site.recordNow('pianus');
      await site.start('별빛법사');
      assert.equal(site.canAdd(), false);
      late.release();
      await site.settle();
      assert.equal(timerOf(site.server).characters.length, 1);
      await site.recordNow('pianus');
      assert.equal(timerOf(site.server).characters[0].records.pianus, NOW, '저장이 끝났는데 버튼을 누를 수 없음');
    }
  }
});

test('162: 첫 캐릭터를 저장했는지 확인하지 못하면 알리고, 다시 눌러도 캐릭터는 하나만 남는다', async (t) => {
  for (const route of ['POST /timer/new', 'POST /timer/character/new', 'POST /timer/record']) {
    const site = await openSite(t);
    site.server.plan(route, lost, lost);
    await site.recordNow('zakum');
    assert.equal(site.messageOf('zakum') || site.modalKind(), route === 'POST /timer/new' ? 'unconfirmed_first' : 'unconfirmed', route);
    if (site.modalKind()) await site.accept();
    assert.deepEqual(site.nicknames(), [FIRST]);
    await site.recordNow('zakum');
    assert.deepEqual(savedCharacters(site.server), [{ nickname: FIRST, records: { zakum: NOW } }]);
  }
});

test('164: 첫 캐릭터의 시각을 고르는 사이에 다른 탭에서 캐릭터를 만들었으면, 또 만들지 않고 알린다', async (t) => {
  const site = await openSite(t);
  const otherTab = await site.reopen();
  await site.askRecordAt('zakum');
  await otherTab.recordNow('pianus');
  for (const [key, value] of Object.entries(otherTab.stored())) site.window.localStorage.setItem(key, value);
  await site.noticeStorage();
  await site.chooseTime(NOW - HOUR);
  assert.equal(site.modalKind(), 'first_made', '답한 내용이 말없이 버려짐');
  assert.deepEqual(savedCharacters(site.server), [{ nickname: FIRST, records: { pianus: NOW } }]);
});

test('165: 저장 공간이 부족해 첫 기록을 저장하지 못하면 이유를 알리고, 공간이 생기면 저장한다', async (t) => {
  const site = await openSite(t);
  site.setStorageFull(true);
  await site.recordNow('zakum');
  assert.equal(site.modalKind(), 'storage_full');
  assert.equal(site.recordOf('zakum'), null);
  await site.accept();
  site.setStorageFull(false);
  await site.recordNow('zakum');
  assert.deepEqual(savedCharacters(site.server), [{ nickname: FIRST, records: { zakum: NOW } }]);
});

test('167: 두 탭에서 첫 기록을 함께 남겨도 타이머는 하나만 생기고 두 기록이 모두 남는다', async (t) => {
  const first = await openSite(t);
  const second = await first.openOtherTab();
  const held = hold();
  first.server.plan('POST /timer/new', held);
  await first.recordNow('zakum');
  await second.recordNow('pianus');
  held.release();
  await first.settle();
  assert.equal(first.server.timers.size, 1, '타이머가 두 개 생김: 한 타이머의 수정 키를 잃는다');
  const records = savedCharacters(first.server).map((character) => character.records);
  assert.deepEqual(Object.assign({}, ...records), { zakum: NOW, pianus: NOW });
});

// ── 캐릭터 추가하기 ──

test('102: 처음 저장할 때 타이머를 만들고, 수정 키는 브라우저에만 둔다', async (t) => {
  const site = await openSite(t);
  await site.recordNow('zakum');
  assert.deepEqual(site.server.saves().map(({ route }) => route), ['POST /timer/new', 'POST /timer/character/new', 'POST /timer/record']);
  assert.equal(site.server.sent('POST /timer/record')[0].clearedAt, undefined, '격파 완료의 시각을 서버가 아니라 기기의 시계로 정함');
  assert.ok(site.server.saves().every(({ keepalive }) => keepalive), '저장하는 중에 페이지를 닫으면 요청이 취소됨');

  const [editKey] = site.server.timers.keys();
  assert.ok(Object.values(site.stored()).includes(editKey), '수정 키를 저장하지 않음: 다시 열면 타이머를 잃는다');
  assert.ok(!site.document.documentElement.outerHTML.includes(editKey) && !site.window.location.href.includes(editKey), '수정 키가 화면이나 주소에 드러남');
});

test('111: 여러 캐릭터를 추가하고 뒤쪽부터 기록해도 추가한 순서가 그대로다', async (t) => {
  const first = await openSite(t);
  const nicknames = [FIRST, '나', '다', '라'];
  for (const nickname of nicknames.slice(1)) {
    await first.addCharacter(nickname);
    assert.equal(first.selectedNickname(), nickname, '추가한 캐릭터가 선택되지 않음');
  }
  for (const index of [3, 1]) {
    await first.select(index);
    await first.recordNow('zakum');
  }
  for (const site of [first, await first.reopen()]) assert.deepEqual(site.nicknames(), nicknames);
  assert.deepEqual(savedCharacters(first.server).map(({ records }) => Object.keys(records).length), [0, 1, 0, 1]);
});

test('103: 서버가 확인하기 전에는 추가한 캐릭터를 보여주지 않고, 또 추가할 수 없다', async (t) => {
  const site = await openSaved(t);
  const late = hold();
  site.server.plan('POST /timer/character/new', late);
  await site.addCharacter('별빛법사');
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  assert.equal(site.canAdd(), false);
  assert.equal(site.canRecord('zakum'), true, '기다리는 동안 다른 캐릭터의 기록을 남길 수 없음');

  late.release();
  await site.settle();
  assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사']);
  assert.deepEqual(site.copy().characters.map(({ nickname }) => nickname), ['달빛궁수', '별빛법사'], '저장된 캐릭터가 사본에 없음');
  assert.equal(site.canAdd(), true);
});

test('추가를 기다리는 사이에 다른 캐릭터를 고르면, 추가된 뒤에도 그 캐릭터를 보여준다', async (t) => {
  const site = await openSaved(t);
  await site.addCharacter('별빛법사');
  const late = hold();
  site.server.plan('POST /timer/character/new', late);
  await site.addCharacter('숲의활');
  await site.select(0);
  late.release();
  await site.settle();
  assert.equal(site.selectedNickname(), '달빛궁수', '누르려던 순간에 캐릭터가 바뀜: 다른 캐릭터에 기록하는 것을 막기 위한 규칙');
});

test('103: 추가를 기다리는 사이에 기록하면, 추가된 뒤에도 기록하던 캐릭터를 보여준다', async (t) => {
  const acts = [(site) => site.recordNow('zakum'), (site) => site.reset('zakum'), (site) => site.askRecordAt('zakum')];
  for (const act of acts) {
    const site = await openSaved(t);
    const late = hold();
    site.server.plan('POST /timer/character/new', late);
    await site.addCharacter('별빛법사');
    await act(site);
    late.release();
    await site.settle();
    assert.equal(site.nicknames().length, 2);
    assert.equal(site.selectedNickname(), '달빛궁수', '기록하던 중에 캐릭터가 바뀜: 다른 캐릭터에 기록하는 것을 막기 위한 규칙');
  }
});

test('닉네임을 정하지 않고 닫거나 쓸 수 없는 닉네임이면 추가하지 않는다', async (t) => {
  const longest = '🍁'.repeat(MAX_NICKNAME_LENGTH);
  const site = await openSite(t);
  for (const close of [site.cancel, site.pressEscape]) {
    await site.askAdd();
    await close();
  }
  await site.askAdd();
  for (const [nickname, allowed] of [['', false], ['   ', false], [`${longest}가`, false], [longest, true]]) {
    site.typeNickname(nickname);
    assert.equal(site.canAccept(), allowed, nickname);
  }
  await site.pressEnter({ isComposing: true });
  assert.deepEqual(site.server.saves(), [], '한글을 조합하는 중에 누른 Enter로 추가함');
  await site.pressEnter();
  assert.deepEqual(site.nicknames(), [FIRST, longest]);
});

test('126: 타이머를 만드는 요청의 응답을 받지 못하면, 다시 추가해도 같은 타이머를 쓴다', async (t) => {
  const first = await openSite(t);
  first.server.plan('POST /timer/new', lost, lost);
  await first.addCharacter('달빛궁수');
  assert.equal(first.modalKind(), 'unconfirmed_first');
  await first.accept();
  assert.deepEqual(first.nicknames(), [FIRST]);
  assert.equal(first.canAdd(), true);
  const [madeEditKey] = first.server.timers.keys();

  const site = await first.reopen();
  await site.addCharacter('달빛궁수');
  assert.deepEqual(site.nicknames(), [FIRST, '달빛궁수']);
  assert.deepEqual([...site.server.timers.keys()], [madeEditKey], '타이머가 두 개 생김: 첫 번째 타이머의 기록을 잃는 것을 막기 위한 규칙');
});

test('135: 캐릭터를 만들었지만 응답을 받지 못하면, 최신 내용에서 찾아 보여주고 하나만 남는다', async (t) => {
  const site = await openSaved(t);
  site.server.plan('POST /timer/character/new', lost, lost);
  await site.addCharacter('별빛법사');
  assert.equal(site.modalKind(), 'unconfirmed');
  await site.accept();
  assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사']);
  assert.equal(site.selectedNickname(), '별빛법사');

  await site.recordNow('zakum');
  assert.deepEqual(savedCharacters(site.server)[1], { nickname: '별빛법사', records: { zakum: NOW } });
  assert.equal(timerOf(site.server).characters.length, 2, '캐릭터가 중복으로 생김');
});

test('캐릭터를 만들지 못하면 화면에 남기지 않고 알린다', async (t) => {
  for (const [how, kind] of [[[down, down], 'unconfirmed'], [[reject('too_many_requests')], 'too_many_requests']]) {
    const site = await openSaved(t);
    site.server.plan('POST /timer/character/new', ...how);
    await site.addCharacter('별빛법사');
    assert.equal(site.modalKind(), kind);
    await site.accept();
    assert.deepEqual(site.nicknames(), ['달빛궁수']);
    assert.equal(site.canAdd(), true);
  }
});

// ── 보스 기록 ──

test('003: 서버가 확인하기 전에는 기록을 바꾸지 않고, 다시 눌러도 요청은 하나다', async (t) => {
  const actions = [
    ['POST /timer/record', (site) => site.recordNow('zakum'), NOW + HOUR],
    ['POST /timer/record', (site) => site.recordAt('zakum', NOW - HOUR), NOW - HOUR],
    ['POST /timer/record/reset', (site) => site.reset('zakum'), null],
  ];
  for (const [route, act, expected] of actions) {
    const site = await openSaved(t);
    site.clock.now += HOUR;
    const before = site.recordOf('zakum');
    const label = site.recordLabel('zakum');
    const late = hold();
    site.server.plan(route, late);
    await act(site);
    await act(site);

    assert.deepEqual(site.recordOf('zakum'), before, '저장되기 전에 화면이 바뀜: 저장에 실패한 기록을 저장된 줄 아는 것을 막기 위한 규칙');
    assert.equal(site.canRecord('zakum'), false, '기다리는 동안 다시 누를 수 있음');
    assert.notEqual(site.recordLabel('zakum'), label, '저장하는 중인 것을 알 수 없음');
    assert.equal(site.canRecord('pianus'), true, '다른 보스까지 누를 수 없음');
    assert.equal(site.copy().characters[0].records.zakum, NOW);

    late.release();
    await site.settle();
    assert.equal(site.server.sent(route).length, 1, '요청을 두 번 보냄');
    assert.equal(site.recordOf('zakum')?.clear ?? null, expected && shownTime(expected));
    assert.equal(site.copy().characters[0].records.zakum ?? null, expected, '저장된 내용이 사본에 없음');
    assert.equal(site.canRecord('zakum'), true);
    assert.equal(site.recordLabel('zakum'), label);
  }
});

test('155: 미래 시각과 쿨타임이 지난 시각은 보내지 않는다', async (t) => {
  const site = await openSaved(t);
  for (const [time, kind] of [[NOW + MINUTE, 'wrong_time_future'], [NOW - 24 * HOUR, 'wrong_time_cooldown_over']]) {
    await site.recordAt('zakum', time);
    assert.equal(site.modalKind(), kind);
    await site.accept();
    assert.equal(site.modalKind(), null);
  }
  await site.recordAt('zakum', null);
  for (const close of [site.cancel, site.pressEscape]) {
    await site.askRecordAt('zakum');
    await site.typeTime(NOW - HOUR);
    assert.deepEqual(site.server.requests, [], '고르는 도중의 시각을 저장함');
    await close();
  }
  assert.equal(site.modalKind(), null);
  assert.deepEqual(site.server.requests, [], '시각을 고르지 않았는데 저장함');

  await site.recordAt('zakum', NOW - 24 * HOUR + MINUTE);
  assert.equal(timerOf(site.server).characters[0].records.zakum, NOW - 24 * HOUR + MINUTE);
});

test('시각을 고르는 사이에 캐릭터가 사라지면 다른 캐릭터에 저장하지 않고 알린다', async (t) => {
  const site = await openSaved(t);
  addFromOtherDevice(site.server, '폰에서추가');
  timerOf(site.server).characters.shift();
  await site.askRecordAt('papulatus');
  await site.returnToTab();
  assert.equal(site.modalKind(), 'selected_gone');
  await site.accept();
  await site.chooseTime(NOW - HOUR);
  assert.equal(site.modalKind(), 'character_gone');
  assert.deepEqual(savedCharacters(site.server), [{ nickname: '폰에서추가', records: {} }]);
});

// ── 캐릭터 바꾸기 ──

test('112: 최대 개수를 넘게 추가할 수 없다', async (t) => {
  const site = await openSite(t);
  for (let i = 1; i < MAX_CHARACTERS; i += 1) await site.addCharacter();
  assert.equal(new Set(site.nicknames()).size, MAX_CHARACTERS);
  await site.askAdd();
  assert.equal(site.modalKind(), 'too_many_characters');
  await site.accept();

  await site.select(0);
  await site.askDelete();
  await site.accept();
  await site.addCharacter();
  assert.equal(new Set(site.nicknames()).size, MAX_CHARACTERS, '추가한 캐릭터의 닉네임이 겹침');
});

test('113: 닉네임 변경과 지우기는 화면에 바로 반영하고, 사본은 서버가 확인한 뒤에 바꾼다', async (t) => {
  const site = await openSaved(t, ['  별빛법사 ']);
  const lateName = hold();
  site.server.plan('POST /timer/character/rename', lateName);
  await site.rename();
  assert.deepEqual(site.nicknames(), ['별빛법사']);
  assert.equal(site.copy().characters[0].nickname, '달빛궁수', '확인되지 않은 닉네임이 사본에 남음');
  lateName.release();
  await site.settle();
  assert.equal(site.copy().characters[0].nickname, '별빛법사');
  assert.equal(timerOf(site.server).characters[0].nickname, '별빛법사');

  const lateDelete = hold();
  site.server.plan('POST /timer/character/delete', lateDelete);
  await site.askDelete();
  await site.accept();
  assert.ok(!site.nicknames().includes('별빛법사'));
  assert.equal(site.copy().characters.length, 1, '확인되지 않았는데 사본에서 지움');
  lateDelete.release();
  await site.settle();
  assert.deepEqual(site.copy().characters, []);
  assert.deepEqual(timerOf(site.server).characters, []);
  assert.deepEqual(site.nicknames(), [FIRST]);
  assert.equal(site.recordOf('zakum'), null, '지운 캐릭터의 기록이 남음');
  assert.equal(site.canRecord('zakum'), true);
  assert.equal(site.canAdd(), true);
});

test('114: 닉네임 변경과 지우기를 서버가 거절하면 저장된 상태로 되돌리고 알린다', async (t) => {
  const site = await openSaved(t, ['별빛법사']);
  site.server.plan('POST /timer/character/rename', reject('too_many_requests'));
  await site.rename();
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  assert.equal(site.modalKind(), 'too_many_requests');
  await site.accept();

  site.server.plan('POST /timer/character/delete', reject('too_many_requests'));
  await site.askDelete();
  await site.accept();
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  assert.ok(site.recordOf('zakum') && site.recordOf('pianus'), '지운 캐릭터의 보스 기록이 돌아오지 않음');
  assert.equal(site.modalKind(), 'too_many_requests');
});

test('115: 닉네임을 연달아 바꾸면 차례대로 보내고 마지막 닉네임이 남는다', async (t) => {
  const site = await openSaved(t, ['가', '나']);
  const late = hold();
  site.server.plan('POST /timer/character/rename', late);
  await site.rename();
  await site.rename();
  assert.deepEqual(site.nicknames(), ['나']);
  assert.equal(site.server.saves().length, 1, '앞의 저장이 끝나기 전에 보냄: 예전 닉네임이 남는 것을 막기 위한 규칙');

  late.release();
  await site.settle();
  assert.deepEqual(site.nicknames(), ['나']);
  assert.equal(timerOf(site.server).characters[0].nickname, '나');
});

test('119: 지우기를 취소하거나 창을 닫으면 아무것도 지우지 않는다', async (t) => {
  const site = await openSaved(t);
  for (const close of [site.cancel, site.pressEscape]) {
    await site.askDelete();
    await close();
    assert.equal(site.modalKind(), null);
  }
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  assert.deepEqual(site.server.requests, []);
});

test('기록을 저장하는 중에 지운 캐릭터는 되살아나지 않는다', async (t) => {
  for (const late of [hold(), hold(reject('too_many_requests'))]) { // 기록이 저장되는 경우와 거절되는 경우
    const site = await openSaved(t);
    await site.addCharacter('별빛법사');
    site.server.plan('POST /timer/record', late);
    await site.recordNow('zakum');
    await site.recordNow('pianus');
    await site.askDelete();
    await site.accept();
    assert.equal(site.server.sent('POST /timer/character/delete').length, 0, '기록의 저장이 끝나기 전에 지움: 늦게 도착한 기록이 거절되는 것을 막기 위한 규칙');
    late.release();
    await site.settle();
    assert.equal(site.modalKind(), late.after ? 'too_many_requests' : null);
    assert.deepEqual(site.nicknames(), ['달빛궁수']);
    assert.deepEqual(savedCharacters(site.server).map(({ nickname }) => nickname), ['달빛궁수']);
  }
});

test('최대 길이를 넘거나 바뀌지 않은 닉네임은 보내지 않는다', async (t) => {
  const longest = '🍁'.repeat(MAX_NICKNAME_LENGTH);
  const site = await openSaved(t, [`${longest}가`, '달빛궁수', '   ', longest]);
  await site.rename();
  assert.equal(site.modalKind(), 'wrong_nickname');
  await site.accept();
  await site.rename();
  await site.rename();
  assert.deepEqual(site.server.requests, []);
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  await site.rename();
  assert.deepEqual(site.nicknames(), [longest]);
});

// ── 저장 실패 ──

test('139: 묻는 창을 열어 둔 사이에 수정할 수 없게 되면, 답한 내용을 저장하지 못했다고 알린다', async (t) => {
  for (const ask of [(site) => site.askRecordAt('zakum'), (site) => site.askAdd(), (site) => site.askDelete()]) {
    const site = await openSaved(t);
    await ask(site);
    site.server.planAll(down);
    await site.returnToTab();
    await site.accept();
    assert.equal(site.modalKind(), 'not_editable', '답한 내용이 말없이 버려짐');
    assert.deepEqual(site.server.saves(), []);
    assert.deepEqual(site.nicknames(), ['달빛궁수']);
  }
});

test('140: 저장을 확인하지 못했을 때 다른 캐릭터나 다른 탭을 보고 있으면 창으로 알린다', async (t) => {
  for (const leave of [(site) => site.select(1), (site) => site.leaveTab()]) {
    const site = await openSaved(t);
    await site.addCharacter('별빛법사');
    await site.select(0);
    const late = hold(down);
    site.server.plan('POST /timer/record', late, down);
    await site.recordNow('papulatus');
    await leave(site);
    late.release();
    await site.settle();
    await site.returnToTab();
    assert.equal(site.modalKind(), 'unconfirmed', '저장되지 않았는데 저장된 줄 앎');
    assert.ok(site.modalText().includes('달빛궁수') && site.modalText().includes('파풀라투스'), '어느 기록인지 알 수 없음');
  }
});

test('140: 서버와 끊긴 사이에 빠진 저장은, 다시 연결되면 무엇인지 알린다', async (t) => {
  // [하는 일, 안내에 나와야 하는 것]
  const acts = [
    [(site) => site.recordNow('papulatus'), '파풀라투스'],
    [(site) => site.addCharacter('숲의활'), '숲의활'],
    [(site) => site.rename(), '별빛법사'],
    [async (site) => { await site.askDelete(); await site.accept(); }, '달빛궁수'],
  ];
  for (const [act, name] of acts) {
    for (const back of ['connect', 'returnToTab']) {
      const site = await openSaved(t, ['별빛법사']);
      site.server.planAll(down);
      await act(site);
      assert.equal(site.mode(), 'offline');
      assert.equal(site.modalKind(), null);
      site.server.planAll(null);
      await site[back]();
      assert.equal(site.modalKind(), 'unconfirmed', '저장되지 않았는데 저장된 줄 앎');
      assert.ok(site.modalText().includes(name), '무엇이 빠졌는지 알 수 없음');
      await site.accept();
      await site.returnToTab();
      assert.equal(site.modalKind(), null, '이미 알린 것을 또 알림');
    }
  }
});

test('116: 보고 있던 캐릭터가 지워져 기록이 거절되면, 저장하지 않은 것과 이제 보이는 캐릭터를 알린다', async (t) => {
  const site = await openSaved(t);
  await site.addCharacter('별빛법사');
  await site.addCharacter('숲의활');
  await site.select(1);
  timerOf(site.server).characters.splice(1, 1);
  await site.recordNow('papulatus');
  assert.equal(site.selectedNickname(), '숲의활');
  for (const name of ['별빛법사', '숲의활', '파풀라투스']) assert.ok(site.modalText().includes(name), name);
  await site.accept();
  assert.equal(site.modalKind(), null);
});

test('127: 연달아 누른 저장이 모두 거절돼도 창은 하나만 뜨고, 거절된 기록이 모두 나온다', async (t) => {
  const site = await openSaved(t);
  const late = hold(reject('too_many_requests'));
  site.server.plan('POST /timer/record', late, reject('too_many_requests'), reject('too_many_requests'));
  for (const bossId of ['papulatus', 'pianus', 'zakum']) await site.recordNow(bossId);
  late.release();
  await site.settle();
  assert.equal(site.modalKind(), 'too_many_requests');
  for (const { name } of BOSSES) assert.ok(site.modalText().includes(name), name);
  await site.accept();
  assert.equal(site.modalKind(), null);
});

test('123: 저장했지만 응답이 끊기면 한 번 다시 보내고, 성공하면 실패를 알리지 않는다', async (t) => {
  const site = await openSaved(t);
  site.server.plan('POST /timer/record', lost);
  await site.recordNow('papulatus');
  const sent = site.server.sent('POST /timer/record');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1], '다시 보낸 내용이 다름');
  assert.ok(site.recordOf('papulatus'));
  assert.equal(site.messageOf('papulatus'), '');
  assert.equal(site.modalKind(), null);
});

test('124: 다시 보내도 응답이 없으면 최신 기록을 불러오고 알린다', async (t) => {
  const site = await openSaved(t, ['별빛법사']);
  addFromOtherDevice(site.server, '폰에서추가');
  site.server.plan('POST /timer/record', down, down);
  await site.recordNow('papulatus');
  assert.equal(site.server.sent('POST /timer/record').length, 2, '한 번만 다시 보내야 함');
  assert.equal(site.recordOf('papulatus'), null);
  assert.equal(site.messageOf('papulatus'), 'unconfirmed');
  assert.deepEqual(site.nicknames(), ['달빛궁수', '폰에서추가'], '최신 기록을 불러오지 않음');
  assert.equal(site.canRecord('papulatus'), true);
  await site.returnToTab();
  assert.equal(site.messageOf('papulatus'), '', '지난 안내가 계속 남음');

  // 서버에는 저장됐고 응답만 받지 못한 닉네임 변경
  site.server.plan('POST /timer/character/rename', lost, lost);
  await site.rename();
  assert.equal(site.modalKind(), 'unconfirmed');
  assert.deepEqual(site.nicknames(), ['별빛법사', '폰에서추가'], '저장된 닉네임을 저장되지 않은 것으로 보여줌');
});

test('125: 저장도 조회도 되지 않으면 서버 장애를 알리고 수정을 막는다', async (t) => {
  const site = await openSaved(t);
  site.server.planAll(silent);
  await site.recordNow('papulatus');
  for (let i = 0; i < 3; i += 1) {
    assert.equal(site.mode(), 'ready');
    await site.pass(5000);
  }
  assert.equal(site.mode(), 'offline');
  assert.equal(site.recordOf('papulatus'), null);
  assert.ok(site.recordOf('zakum'));
  assert.equal(site.canRecord('zakum'), false);
});

test('127: 서버가 거절하면 이유마다 알리고, 자동으로 다시 보내지 않는다', async (t) => {
  // [거절 이유, 최신 내용을 다시 불러오는지]
  const reasons = [
    ['character_gone', true], ['boss_gone', true], ['no_permission', true], ['too_many_requests', false],
    ['invalid_input', true], ['나중에 생길 이유', true],
  ];
  for (const [code, reloads] of reasons) {
    const site = await openSaved(t);
    addFromOtherDevice(site.server, '폰에서추가');
    site.server.plan('POST /timer/record', reject(code));
    await site.recordNow('papulatus');
    assert.equal(site.modalKind(), code);
    assert.equal(site.server.sent('POST /timer/record').length, 1, `자동으로 다시 보냄: ${code}`);
    assert.equal(site.recordOf('papulatus'), null);
    assert.equal(site.messageOf('papulatus'), '', '거절인데 다시 누르라고 권함');
    assert.equal(site.nicknames().includes('폰에서추가'), reloads, code);
    assert.equal(site.canRecord('papulatus'), true);
  }
});

test('006: 저장할 때 새로고침이 필요하면 안내하고, 저장된 값을 지우지 않는다', async (t) => {
  const site = await openSaved(t);
  const before = site.stored();
  site.server.plan('POST /timer/record', reject('update_required'));
  await site.recordNow('papulatus');
  await site.returnToTab();
  assert.equal(site.modalKind(), 'update_required');
  assert.equal(site.server.requests.length, 1, '자동으로 다시 보내거나 불러옴');
  assert.equal(site.canRecord('papulatus'), false);
  assert.deepEqual(site.stored(), before);
});

test('128: 우리 서버가 이유를 알려 주지 않은 실패는 모두 "확인 못 함"으로 처리한다', async (t) => {
  for (const how of [answer(500, { error: {} }), answer(429, 'error code: 1015'), answer(429, {}), answer(200, '<html>'), down]) {
    const site = await openSaved(t);
    site.server.plan('POST /timer/record', how, how);
    await site.recordNow('papulatus');
    assert.equal(site.messageOf('papulatus'), 'unconfirmed');
    assert.equal(site.server.sent('POST /timer/record').length, 2);
  }
});

test('첫 캐릭터를 추가하는 창을 열어 둔 사이에 다른 탭에서 타이머를 만들었으면, 그 타이머에 추가한다', async (t) => {
  const site = await openSite(t);
  const otherTab = await site.reopen();
  await site.askAdd();
  await otherTab.start('달빛궁수');
  for (const [key, value] of Object.entries(otherTab.stored())) site.window.localStorage.setItem(key, value);
  await site.noticeStorage();
  await site.accept();
  assert.equal(savedCharacters(site.server).length, 2);
});

test('다른 탭에서 만든 타이머를 이어서 쓴다', async (t) => {
  const site = await openSite(t);
  const otherTab = await site.reopen();
  await otherTab.start('달빛궁수');
  // 진짜 브라우저에서는 두 탭이 같은 저장 공간을 쓴다.
  for (const [key, value] of Object.entries(otherTab.stored())) site.window.localStorage.setItem(key, value);

  await site.returnToTab();
  assert.equal(site.modalKind(), null, '저장한 적 없는 첫 캐릭터가 지워졌다고 알림');
  assert.deepEqual(site.nicknames(), ['달빛궁수']);
  await site.recordNow('pianus');
  assert.deepEqual(savedCharacters(site.server), [{ nickname: '달빛궁수', records: { pianus: NOW } }]);
});

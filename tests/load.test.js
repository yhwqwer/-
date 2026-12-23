// 내 타이머를 불러오고 보여주는지 확인한다. 번호는 docs/타이머-공유-및-저장/test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { brokenDatabases } from './fake-indexed-db.js';
import { BOSSES, answer, down, hold, lost, reject, silent } from './fake-server.js';
import { FIRST, HOUR, MINUTE, NOW, fillStorage, openSite, shownTime } from './open-site.js';

// 기록이 하나 있는 유저의 브라우저
async function openWithRecord(t) {
  const site = await openSite(t);
  await site.start('달빛궁수');
  await site.recordNow('zakum');
  return site;
}
const onlyTimer = (server) => [...server.timers.values()][0];

test('101: 페이지를 열기만 하면 저장하지 않는다', async (t) => {
  const site = await openSite(t);
  assert.equal(site.mode(), 'ready');
  assert.deepEqual(site.nicknames(), [FIRST], '처음 온 유저가 무엇을 눌러야 할지 알 수 없음');
  assert.equal(site.canAdd(), true);
  assert.equal(site.canRecord('zakum'), true);
  await site.returnToTab();
  const reopened = await site.reopen();
  assert.deepEqual(reopened.nicknames(), [FIRST]);
  assert.deepEqual(site.server.saves(), [], '빈 타이머를 저장함: 쓰지 않는 유저의 데이터가 DB에 쌓이는 것을 막기 위한 규칙');
});

test('104: 다시 열면 서버에 저장된 캐릭터, 기록, 보스 목록이 나온다', async (t) => {
  const first = await openWithRecord(t);
  await first.addCharacter('별빛법사');

  const site = await first.reopen();
  assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사']);
  assert.deepEqual(site.bosses(), BOSSES.map(({ id }) => id));
  assert.deepEqual(site.recordOf('zakum'), { clear: shownTime(NOW), respawn: shownTime(NOW + 24 * HOUR) });
  assert.equal(site.recordOf('pianus'), null);
  await site.select(1);
  assert.equal(site.recordOf('zakum'), null, '다른 캐릭터의 기록을 보여줌');
});

test('105: 탭으로 돌아오면 다른 곳에서 바꾼 내용이 나온다', async (t) => {
  const site = await openWithRecord(t);
  const character = onlyTimer(site.server).characters[0];
  character.nickname = '폰에서바꿈';
  character.records = { pianus: NOW - HOUR };

  await site.returnToTab();
  assert.deepEqual(site.nicknames(), ['폰에서바꿈']);
  assert.equal(site.recordOf('zakum'), null);
  assert.ok(site.recordOf('pianus'));
  assert.equal(site.copiedCharacters()[0].nickname, '폰에서바꿈', '불러온 내용을 사본에 저장하지 않음');
});

test('130: 저장과 겹친 조회의 늦은 응답이 방금 저장한 기록을 덮지 않는다', async (t) => {
  const site = await openWithRecord(t);
  const late = hold();
  site.server.plan('GET /timer', late); // 저장하기 전의 내용이 담긴 응답
  await site.returnToTab();
  await site.recordNow('pianus');
  onlyTimer(site.server).characters[0].nickname = '폰에서바꿈'; // 늦은 응답에는 없는, 그 뒤에 다른 기기에서 바꾼 내용

  late.release();
  await site.settle();
  assert.ok(site.recordOf('pianus'), '방금 저장한 기록이 화면에서 사라짐');
  assert.equal(site.copiedCharacters()[0].records.pianus, NOW, '방금 저장한 기록이 사본에서 사라짐');
  assert.deepEqual(site.nicknames(), ['폰에서바꿈'], '늦은 응답을 버린 뒤 다시 불러오지 않음: 화면이 오래된 내용으로 남는다');
});

test('130: 저장하는 중에 탭으로 돌아오면 저장이 끝난 뒤에 불러온다', async (t) => {
  const site = await openWithRecord(t);
  const late = hold();
  site.server.plan('POST /timer/record', late);
  await site.recordNow('pianus');
  const loads = site.server.sent('GET /timer').length;
  await site.returnToTab();
  assert.equal(site.server.sent('GET /timer').length, loads, '저장하기 전의 내용을 불러올 수 있음');

  late.release();
  await site.settle();
  assert.equal(site.server.sent('GET /timer').length, loads + 1);
  assert.ok(site.recordOf('pianus'));
});

test('131: 서버가 멈추면 사본을 보여주고 수정을 막는다. 돌아오면 다시 쓸 수 있다', async (t) => {
  const first = await openWithRecord(t);
  first.server.planAll(down);
  first.clock.now += HOUR;
  const site = await first.reopen();

  assert.equal(site.mode(), 'offline');
  assert.ok(site.recordOf('zakum'), '사본을 보여주지 않음');
  assert.ok(site.statusText().includes(shownTime(NOW).split(' ')[1]), '언제 불러온 기록인지 알 수 없음');
  const before = site.timeLeft('zakum');
  await site.pass(1000);
  assert.notEqual(site.timeLeft('zakum'), before, '남은 시간이 멈춤');
  assert.equal(site.canRecord('zakum'), false);
  assert.equal(site.canEditCharacters(), false);

  site.server.planAll(null);
  await site.returnToTab();
  assert.equal(site.canRecord('zakum'), true);
});

test('137: 인터넷에 다시 연결되거나 다시 시도를 누르면 최신 내용을 불러온다', async (t) => {
  const site = await openWithRecord(t);
  for (const retry of [site.connect, site.pressStatusButton]) {
    site.server.planAll(down);
    await site.returnToTab();
    assert.equal(site.mode(), 'offline');
    await retry();
    assert.equal(site.mode(), 'offline', '아직 연결되지 않았는데 수정할 수 있음');

    site.server.planAll(null);
    await retry();
    assert.equal(site.mode(), 'ready');
    assert.equal(site.canRecord('zakum'), true);
  }
  const loads = site.server.sent('GET /timer').length;
  await site.connect();
  assert.equal(site.server.sent('GET /timer').length, loads, '장애가 아닌데 다시 불러옴');
});

test('138: 보고 있던 캐릭터를 다른 곳에서 지웠으면 알린다', async (t) => {
  const site = await openWithRecord(t);
  await site.addCharacter('별빛법사');
  await site.addCharacter('숲의활');
  const { characters } = onlyTimer(site.server);
  await site.select(1);
  characters.splice(2, 1);
  await site.returnToTab();
  assert.equal(site.modalKind(), null, '보고 있지 않던 캐릭터까지 알림');

  characters.splice(1, 1);
  await site.returnToTab();
  assert.equal(site.modalKind(), 'selected_gone', '말없이 다른 캐릭터로 바뀜: 엉뚱한 캐릭터에 기록하는 것을 막기 위한 규칙');
  await site.accept();
  assert.equal(site.selectedNickname(), '달빛궁수');

  characters.splice(0, 1);
  await site.returnToTab();
  assert.equal(site.modalKind(), 'selected_gone');
});

test('132: 사본이 없는데 서버가 멈추면 빈 타이머를 보여주지 않는다', async (t) => {
  const first = await openSite(t);
  first.server.planAll(silent);
  const site = await first.reopen({ storage: {} });
  assert.equal(site.mode(), 'loading');
  await site.pass(5000);
  assert.equal(site.mode(), 'offline');
  assert.deepEqual(site.bosses(), [], '빈 타이머처럼 보임: 기록이 모두 사라진 줄 아는 것을 막기 위한 규칙');
  assert.equal(site.canEditCharacters(), false);
});

test('133: 서버가 권한이 없다고 하면 사본을 지우고 화면에도 남기지 않는다', async (t) => {
  const first = await openWithRecord(t);
  first.server.timers.clear();
  const site = await first.reopen();
  assert.equal(site.mode(), 'no_permission');
  assert.equal(site.copiedCharacters(), null);
  assert.deepEqual(site.bosses(), []);
  assert.equal(site.canEditCharacters(), false);
});

test('133: 서버에 없는 타이머면 새로 시작할 수 있고, 확인하기 전에는 수정 키를 지우지 않는다', async (t) => {
  const first = await openWithRecord(t);
  const [oldKey] = first.server.timers.keys();
  first.server.timers.clear();
  const site = await first.reopen();
  await site.pressStatusButton();
  await site.cancel();
  assert.equal(site.mode(), 'no_permission');
  assert.equal(site.editKey(), oldKey, '새로 시작하겠다고 하지 않았는데 수정 키를 지움');

  await site.pressStatusButton();
  await site.accept();
  assert.equal(site.mode(), 'ready');
  assert.deepEqual(site.nicknames(), [FIRST]);
  await site.start('새로시작');
  assert.deepEqual(onlyTimer(site.server).characters.map(({ nickname }) => nickname), ['새로시작']);
});

test('133: 다른 탭에서 이미 새로 시작했으면 그 타이머를 연다', async (t) => {
  const first = await openWithRecord(t);
  first.server.timers.clear();
  const site = await first.reopen();
  const otherTab = await first.reopen();
  await otherTab.pressStatusButton();
  await otherTab.accept();
  await otherTab.start('새로시작');
  // 진짜 브라우저에서는 두 탭이 같은 저장 공간을 쓴다.
  for (const [key, value] of Object.entries(otherTab.stored())) site.window.localStorage.setItem(key, value);

  await site.pressStatusButton();
  await site.accept();
  assert.deepEqual(site.nicknames(), ['새로시작'], '다른 탭에서 만든 타이머의 수정 키를 지움: 방금 남긴 기록을 잃는 것을 막기 위한 규칙');
  assert.equal(site.server.timers.size, 1);
});

test('133: 예전 수정 키로 불러오는 중에 새로 시작해도 빈 타이머가 열린다', async (t) => {
  const first = await openWithRecord(t);
  first.server.timers.clear();
  const site = await first.reopen();
  const late = hold();
  site.server.plan('GET /timer', late);
  await site.returnToTab();
  await site.pressStatusButton();
  await site.accept();
  late.release();
  await site.settle();
  assert.equal(site.mode(), 'ready', '새로 시작했는데 열 수 없는 타이머로 돌아감');
});

test('136: 최신 내용을 기다리는 동안 사본을 보여주고, 받은 뒤에 수정할 수 있다', async (t) => {
  const first = await openWithRecord(t);
  onlyTimer(first.server).characters[0].nickname = '최신';
  const late = hold();
  first.server.plan('GET /timer', late);
  const site = await first.reopen();

  assert.equal(site.mode(), 'loading');
  assert.ok(site.recordOf('zakum'), '사본을 먼저 보여주지 않음');
  const before = site.timeLeft('zakum');
  await site.pass(1000);
  assert.notEqual(site.timeLeft('zakum'), before, '남은 시간이 멈춤');
  assert.equal(site.canRecord('zakum'), false, '최신 내용을 받기 전에 수정할 수 있음');
  assert.equal(site.canEditCharacters(), false);

  late.release();
  await site.settle();
  assert.deepEqual(site.nicknames(), ['최신']);
  assert.equal(site.canRecord('zakum'), true);
});

test('136: 사본이 없으면 로딩을 보여준다', async (t) => {
  const first = await openSite(t);
  const late = hold();
  first.server.plan('GET /timer', late);
  const site = await first.reopen({ storage: {} });
  assert.equal(site.mode(), 'loading');
  assert.deepEqual(site.bosses(), []);
  late.release();
  await site.settle();
  assert.equal(site.mode(), 'ready');
});

test('151, 152: 서버에서 바꾼 보스 이름, 순서, 쿨타임이 코드를 고치지 않아도 반영된다', async (t) => {
  const site = await openWithRecord(t);
  const [papulatus, pianus, zakum] = BOSSES;
  site.server.setBosses([{ ...zakum, name: '새 자쿰', cooldownMinutes: 90 }, { id: 'new', name: '새 보스', cooldownMinutes: 60 }, pianus, papulatus]);
  await site.returnToTab();

  assert.deepEqual(site.bosses(), ['zakum', 'new', 'pianus', 'papulatus']);
  assert.ok(site.document.body.textContent.includes('새 자쿰'));
  assert.equal(site.recordOf('zakum').respawn, shownTime(NOW + 90 * MINUTE), '진행 중인 기록에 바뀐 쿨타임이 적용되지 않음');
  assert.equal(site.repeating.size, 1, '화면을 바꿀 때마다 1초마다 실행하는 타이머가 쌓임');
});

test('160: 쿨타임이 1일보다 긴 보스만 입장 가능 시각에 요일이 붙는다', async (t) => {
  const site = await openWithRecord(t);
  await site.recordNow('pianus');
  const [, pianus, zakum] = BOSSES;
  const weekday = (time) => '일월화수목금토'[new Date(time).getDay()];

  assert.equal(site.weekdayOf('zakum'), null, '쿨타임이 1일인 보스에 요일이 붙음');
  assert.ok(site.weekdayOf('pianus')?.includes(weekday(NOW + pianus.cooldownMinutes * MINUTE)), '1일보다 긴 보스에 맞는 요일이 붙지 않음: 다음 입장이 무슨 요일인지 바로 알 수 없음');
  assert.equal(site.recordOf('pianus').respawn, shownTime(NOW + pianus.cooldownMinutes * MINUTE), '요일을 붙이면서 입장 가능 시각이 달라짐');

  site.server.setBosses(BOSSES.map((boss) => (boss.id === 'zakum' ? { ...zakum, cooldownMinutes: 24 * 60 + 1 } : boss)));
  await site.returnToTab();
  assert.ok(site.weekdayOf('zakum')?.includes(weekday(NOW + (24 * 60 + 1) * MINUTE)), '쿨타임을 1일보다 길게 바꿨는데 요일이 붙지 않음: 코드를 고쳐야 보스 목록 변경이 반영됨');
});

test('006: 불러올 때 새로고침이 필요하면 안내하고, 다시 보내지 않고, 저장된 값을 지우지 않는다', async (t) => {
  const first = await openWithRecord(t);
  const before = first.stored();
  first.server.plan('GET /timer', reject('update_required'));
  const loads = first.server.requests.length;
  const site = await first.reopen();

  assert.equal(site.modalKind(), 'update_required');
  assert.equal(site.server.requests.length, loads + 1, '자동으로 다시 보냄');
  assert.deepEqual(site.stored(), before);
  await site.pressEscape();
  assert.equal(site.modalKind(), 'update_required', '새로고침하지 않고 예전 화면을 계속 씀');
  assert.equal(site.reloads(), 0);
  await site.accept();
  assert.equal(site.reloads(), 1, '버튼을 눌러도 새로고침하지 않음');
});

test('시간이 지나면 남은 시간이 줄고 입장 가능으로 바뀐다', async (t) => {
  const site = await openWithRecord(t);
  const before = site.timeLeft('zakum');
  await site.pass(1000);
  assert.notEqual(site.timeLeft('zakum'), before, '남은 시간이 멈춤');
  assert.equal(site.isReady('zakum'), false, '쿨타임이 남았는데 입장 가능으로 표시함');
  await site.returnToTab();
  assert.equal(site.repeating.size, 1, '화면을 바꿀 때마다 1초마다 실행하는 타이머가 쌓임');

  await site.pass(24 * HOUR - 1000);
  assert.equal(site.isReady('zakum'), true, '쿨타임이 끝났는데 입장 가능으로 바뀌지 않음');
  assert.equal(site.repeating.size, 0, '끝난 타이머가 계속 실행됨');
});

// ── 기존 기록 옮기기 ──

const WHY = '기존 유저의 기록이 사라지는 것을 막기 위한 규칙';
// 서버를 쓰기 전의 사이트가 유저의 브라우저에 쓰던 이름들. 코드에서 가져오지 않고 직접 적는다.
// 코드에서 가져오면, 코드의 이름을 바꿨을 때 이 목록도 함께 바뀌어 실수를 찾지 못한다.
const OLD_CHARACTERS = Array.from({ length: 18 }, (_, i) => `char${i + 1}`);
const OLD_BOSSES = [
  'papulatus', 'pianus', 'crimsonwood', 'spookyworld', 'zakum', 'bergamot', 'dunas', 'nibelung', 'masu',
  'bluemushmom', 'toadboss', 'pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3',
];
const oldRecord = (clearTime) => JSON.stringify({ clearTime, respawnTime: clearTime + 24 * HOUR });
const keepsOriginal = (site, storage) => {
  for (const [key, value] of Object.entries(storage)) assert.equal(site.stored()[key], value, `브라우저의 원본(${key})이 바뀜: ${WHY}`);
};

test('141: 지금까지 쓰던 모든 캐릭터와 보스의 기록을 묻지 않고 옮긴다', async (t) => {
  const storage = {};
  const nicknameOf = (character) => character.padEnd(20, '가');
  const expected = OLD_CHARACTERS.map((character, i) => {
    storage[`nick_${character}`] = nicknameOf(character);
    for (const [j, boss] of OLD_BOSSES.entries()) storage[`boss_${character}_${boss}`] = oldRecord(NOW - i * HOUR - j * MINUTE);
    return { nickname: nicknameOf(character), records: Object.fromEntries(OLD_BOSSES.map((boss, j) => [boss, NOW - i * HOUR - j * MINUTE])) };
  });
  const site = await openSite(t, { storage });

  const saved = onlyTimer(site.server).characters.map(({ nickname, records }) => ({ nickname, records }));
  assert.deepEqual(saved, expected, `옮긴 내용이 다름: ${WHY}`);
  assert.equal(site.modalKind(), null);
  assert.equal(site.mode(), 'ready');
  assert.deepEqual(site.nicknames(), OLD_CHARACTERS.map(nicknameOf));
  assert.ok(site.recordOf('zakum'));
  keepsOriginal(site, storage);
});

test('142: 빈 캐릭터와 깨진 기록은 건너뛰고 나머지를 옮긴다', async (t) => {
  const storage = {
    nick_char2: '가'.repeat(25),
    nick_char3: '   ',
    boss_char4_zakum: '{깨짐',
    boss_char5_zakum: oldRecord(NOW - 100 * 24 * HOUR), // 쿨타임이 이미 지났다
    boss_char5_pianus: '{"clearTime":"어제"}',
    boss_char5_papulatus: 'null',
    boss_char12_pianus: oldRecord(NOW),
  };
  const site = await openSite(t, { storage });
  assert.deepEqual(onlyTimer(site.server).characters.map(({ nickname, records }) => ({ nickname, records })), [
    { nickname: '가'.repeat(20), records: {} },
    { nickname: '닉네임5', records: { zakum: NOW - 100 * 24 * HOUR } },
    { nickname: '닉네임12', records: { pianus: NOW } },
  ]);
  await site.select(1);
  assert.equal(site.isReady('zakum'), true, `입장 가능하던 보스가 기록이 없는 것처럼 보임: ${WHY}`);
});

const OLD = { nick_char1: '달빛궁수', boss_char1_zakum: oldRecord(NOW - HOUR), nick_char3: '별빛법사' };

test('143: 옮기는 중에 응답이 끊기면, 다시 열었을 때 같은 ID로 보낸다', async (t) => {
  for (const route of ['POST /timer/new', 'POST /timer/import']) {
    const first = await openSite(t);
    first.server.plan(route, lost, lost);
    const stopped = await first.reopen({ storage: OLD });
    assert.equal(stopped.mode(), 'import_failed', '빈 타이머나 장애로 보임: 기록이 사라진 줄 아는 것을 막기 위한 규칙');
    assert.equal(stopped.canEditCharacters(), false);

    const site = await stopped.reopen();
    assert.equal(site.server.timers.size, 1, '타이머가 중복으로 생김');
    assert.deepEqual(onlyTimer(site.server).characters.map(({ nickname }) => nickname), ['달빛궁수', '별빛법사'], '캐릭터가 중복으로 생김');
    assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사']);
  }
});

test('167: 두 탭에서 기록을 함께 옮겨도, 서로 적은 값을 모르는 채로 타이머와 캐릭터가 하나씩만 생긴다', async (t) => {
  for (const route of ['POST /timer/new', 'POST /timer/import']) {
    const { clock, server } = await openSite(t);
    const held = hold();
    server.plan(route, held);
    const first = await openSite(t, { clock, server, storage: OLD });
    const second = await first.openOtherTab(); // 첫 탭이 답을 기다리는 사이에 끝까지 옮긴다
    held.release();
    await first.settle();
    const third = await first.openOtherTab(); // 모두 끝난 뒤에도 모르는 탭

    assert.equal(server.timers.size, 1, '타이머가 두 개 생김: 한 타이머의 수정 키를 잃는다');
    assert.deepEqual(onlyTimer(server).characters.map(({ nickname }) => nickname), ['달빛궁수', '별빛법사'], '캐릭터가 중복으로 생김');
    for (const site of [first, second, third]) assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사'], WHY);
  }
});

test('169: IndexedDB를 쓰지 못하는 브라우저에서도 모두 쓸 수 있고, 서버에 그 오류 이름을 남긴다', async (t) => {
  const names = { open_throws: 'SecurityError', open_fails: 'InvalidStateError', transaction_throws: 'NotFoundError', transaction_aborts: 'UnknownError', missing: 'TypeError' };
  for (const [how, name] of Object.entries(names)) {
    const beforeRun = (window) => { window.indexedDB = how === 'missing' ? undefined : { open: brokenDatabases[how] }; };
    const imported = await openSite(t, { storage: OLD, beforeRun });
    assert.deepEqual(imported.nicknames(), ['달빛궁수', '별빛법사'], how);
    assert.equal(onlyTimer(imported.server).indexedDbError, name, '그런 유저가 있는지 셀 수 없음');

    const first = await openSite(t, { beforeRun });
    first.server.plan('POST /timer/new', lost, lost);
    await first.recordNow('zakum');
    // 그 사이에 IndexedDB가 다시 되더라도 적어 둔 ID를 계속 쓴다.
    const again = await first.reopen({ beforeRun() {} });
    await again.recordNow('zakum');
    assert.equal(again.server.timers.size, 1, `${how}: 다시 보낼 때 ID가 바뀌어 타이머가 두 개 생김`);
    assert.ok(again.recordOf('zakum'));

    // 로그인하면서 계정으로 옮긴 타이머의 ID는 바꿔서 쓴다.
    const account = await again.logIn('me');
    await account.logOut();
    await account.recordNow('pianus');
    assert.deepEqual(Object.keys(onlyTimer(account.server).characters[0].records), ['pianus'], how);
  }
});

test('169: IndexedDB를 쓸 수 있으면 서버에 오류 이름을 보내지 않는다', async (t) => {
  const site = await openSite(t, { storage: OLD });
  assert.equal(onlyTimer(site.server).indexedDbError, null, '쓸 수 있는 브라우저도 오류가 난 것으로 셈');
});

test('144: 옮긴 뒤에 다시 열면 원본을 다시 옮기지 않는다', async (t) => {
  const first = await openSite(t, { storage: OLD });
  await first.reset('zakum');
  const site = await first.reopen();
  assert.equal(site.server.sent('POST /timer/import').length, 1);
  assert.equal(site.recordOf('zakum'), null, '초기화한 기록이 되살아남');
  keepsOriginal(site, OLD);
});

test('166: 브라우저가 저장을 막으면 빈 화면 대신 이유를 알리고 서버에 요청하지 않는다', async (t) => {
  const blocked = {
    '읽으면 오류': () => { throw new Error('SecurityError'); },
    '값이 없음': () => null,
  };
  for (const [how, get] of Object.entries(blocked)) {
    for (const address of ['', 'invite/?code=abc']) {
      const site = await openSite(t, {
        address,
        beforeRun: (window) => Object.defineProperty(window, 'localStorage', { configurable: true, get }),
      });
      assert.equal(site.mode(), 'storage_blocked', how);
      assert.equal(site.canAdd(), false);
      assert.deepEqual(site.server.requests, [], how);
    }
  }
});

test('159: 옮기다가 거절되면 원본을 두고 다음에 열 때 다시 옮긴다', async (t) => {
  for (const route of ['POST /timer/new', 'POST /timer/import']) {
    const first = await openSite(t);
    first.server.plan(route, reject('too_many_requests'));
    const limited = await first.reopen({ storage: OLD });
    assert.equal(limited.mode(), 'import_failed');
    assert.equal(limited.server.sent(route).length, 1, '거절됐는데 자동으로 다시 보냄');
    keepsOriginal(limited, OLD);

    const site = await limited.reopen();
    assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사'], `다음에 열 때 옮기지 않음: ${WHY}`);
  }
});

test('기존 기록을 옮길 때 권한이 없거나 새로고침이 필요하면 그 이유를 알린다', async (t) => {
  const site = await openSite(t);
  for (const code of ['no_permission', 'update_required']) {
    site.server.plan('POST /timer/import', reject(code));
    const reopened = await site.reopen({ storage: OLD });
    assert.equal(reopened.mode(), code);
  }
});

test('165: 저장 공간이 부족해 기록을 옮기지 못하면 서버 장애가 아니라 그 이유를 알리고, 다시 시도하면 옮긴다', async (t) => {
  const site = await openSite(t, { storage: OLD, beforeRun: fillStorage });
  assert.equal(site.mode(), 'storage_full');
  assert.deepEqual(site.server.saves(), []);
  await site.askLogIn();
  await site.accept();
  assert.deepEqual([site.modalKind(), site.sentTo()], ['storage_full', null], `기록을 옮기지 않고 로그인하러 감: ${WHY}`);
  await site.accept();
  site.setStorageFull(false);
  await site.pressStatusButton();
  assert.deepEqual(site.nicknames(), ['달빛궁수', '별빛법사']);
});

test('128: 불러올 때 Cloudflare의 오류나 JSON이 아닌 응답은 서버 장애로 본다', async (t) => {
  const first = await openWithRecord(t);
  for (const how of [answer(429, 'error code: 1027'), answer(500, { error: {} }), answer(200, '<html>')]) {
    first.server.plan('GET /timer', how);
    const site = await first.reopen();
    assert.equal(site.mode(), 'offline');
    assert.ok(site.copiedCharacters(), '사본을 지움');
  }
});

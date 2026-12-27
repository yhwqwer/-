// 할 일 탭의 이벤트. 번호는 docs/할-일/todo-test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BOSSES, ITEMS, down, hold, lost, reject } from './fake-server.js';
import { FIRST, HOUR, MINUTE, NOW, SITE, createClock, openSite, shownTime, startServer } from './open-site.js';

const DAY = 24 * HOUR;
const event = (id, dueAt, change = {}) => ({ id, name: id, icon: 'bulb', dueAt, ...change });
const NEWYEAR = event('newyear', NOW + 12 * DAY, { name: '새해 출석 이벤트' });
const CHRISTMAS = event('christmas', NOW + 2 * DAY, { name: '크리스마스 이벤트' });

// 캐릭터 하나(달빛궁수)가 저장된 브라우저에서 할 일 탭을 연다.
async function openTodo(t, { events = [NEWYEAR, CHRISTMAS], start = true } = {}) {
  const clock = createClock();
  const site = await openSite(t, { clock, server: startServer(clock, { events }) });
  if (start) await site.start('달빛궁수');
  await site.openTab('todo');
  site.server.requests.length = 0;
  return site;
}
const savedCharacters = (site) => [...site.server.timers.values()][0].characters;
const loads = (site) => site.server.requests.filter(({ route }) => route === 'GET /timer');

test('941, 948: 이벤트를 기한이 가까운 순서로 보여주고, 보스 타이머 탭에는 보스와 기간제 아이템만 보인다', async (t) => {
  const same = NOW + 5 * DAY;
  const site = await openTodo(t, { events: [NEWYEAR, event('b', same, { name: '나' }), event('a', same, { name: '가' }), CHRISTMAS] });

  assert.deepEqual(site.events(), ['christmas', 'a', 'b', 'newyear']);
  assert.deepEqual(site.bosses(), []);
  assert.deepEqual(site.items(), []);
  const { name, due, left, image } = site.eventOf('newyear');
  assert.deepEqual({ name, due, left, image }, { name: NEWYEAR.name, due: shownTime(NEWYEAR.dueAt), left: '12일 0시간 남음', image: `${SITE}img/todos/bulb.png` });
  await site.pressEvent('newyear');
  assert.deepEqual(site.server.saves(), [], '가림 설정 모드가 아닌데 이벤트를 눌러 무언가 저장함');

  await site.openTab('boss');
  assert.deepEqual(site.bosses(), BOSSES.map(({ id }) => id));
  assert.deepEqual(site.items(), ITEMS.map(({ id }) => id));
  assert.deepEqual(site.events(), []);
});

test('942: 7일 안이면 주황색, 3일 안이면 빨간색 단계이고, 1시간 안이면 초까지 보여준다', async (t) => {
  const site = await openTodo(t, { events: [event('e', NOW + 7 * DAY + MINUTE)] });
  const stages = [site.eventOf('e').stage];
  for (const passed of [MINUTE, 4 * DAY - MINUTE, MINUTE]) {
    await site.pass(passed);
    stages.push(site.eventOf('e').stage);
  }
  assert.deepEqual(stages, ['ok', 'soon', 'soon', 'urgent']);

  assert.equal(site.eventOf('e').left, '3일 0시간 남음');
  await site.pass(3 * DAY - HOUR);
  assert.equal(site.eventOf('e').left, '1시간 0분 남음');
  await site.pass(1000);
  assert.equal(site.eventOf('e').left, '59분 59초 남음');
});

test('943, 960: 화면을 열어 둔 채 기한이 지나면 사라지고, 하나도 없으면 없다고 알린다', async (t) => {
  const site = await openTodo(t, { events: [event('soon', NOW + MINUTE), event('later', NOW + HOUR)] });
  await site.toggleHiding();
  await site.pressEvent('later');
  await site.toggleHiding();
  assert.equal(site.hiddenCount(), 1);

  await site.pass(MINUTE);
  assert.deepEqual(site.events(), [], '기한이 지난 이벤트가 화면에 남음');
  assert.equal(site.isNoEventsShown(), false, '가린 이벤트가 있는데 진행 중인 이벤트가 없다고 함');
  assert.equal(site.isAllHiddenShown(), true);

  await site.pass(HOUR);
  assert.equal(site.hiddenCount(), null, '기한이 지난 이벤트를 가린 항목으로 셈');
  assert.equal(site.isNoEventsShown(), true);

  const again = await site.reopen();
  await again.openTab('todo');
  assert.equal(again.hasTabs(), true, '이벤트가 없다고 탭까지 사라짐');
  assert.equal(again.isNoEventsShown(), true);
  assert.deepEqual(again.events(), []);
});

test('949, 958: 이벤트를 누르면 그 캐릭터에서만 가려지고, 가린 항목은 탭마다 따로 센다', async (t) => {
  const site = await openTodo(t);
  await site.addCharacter('별빛법사');
  await site.select(0);
  await site.toggleHiding();
  await site.pressEvent('christmas');
  const [{ id: characterId }] = savedCharacters(site);
  assert.deepEqual(site.server.sent('POST /timer/hidden'), [{ characterId, eventId: 'christmas', hidden: true }]);
  assert.deepEqual(site.fadedEvents(), ['christmas']);

  await site.openTab('boss');
  assert.equal(site.isHidingOn(), true, '탭을 옮겼더니 가림 설정 모드가 꺼짐');
  await site.pressCard('zakum');
  await site.pressCard('pianus');
  await site.toggleHiding();
  assert.equal(site.hiddenCount(), 2);

  await site.openTab('todo');
  assert.equal(site.hiddenCount(), 1);
  assert.deepEqual(site.events(), ['newyear']);
  await site.select(1);
  assert.deepEqual(site.events(), ['christmas', 'newyear'], '한 캐릭터에서 가린 이벤트가 다른 캐릭터에서도 가려짐');

  await site.select(0);
  await site.pressHiddenCount();
  await site.pressEvent('christmas');
  await site.toggleHiding();
  assert.deepEqual(site.events(), ['christmas', 'newyear'], '흐린 이벤트를 눌렀는데 다시 보이지 않음');
});

test('949: 이벤트를 이어서 가려도 앞에서 가린 것과 다른 캐릭터에서 가린 것이 그대로다', async (t) => {
  const site = await openTodo(t);
  await site.addCharacter('별빛법사');
  await site.toggleHiding();
  await site.pressEvent('newyear');
  await site.select(0);
  site.server.requests.length = 0;
  await site.pressEvent('christmas');
  await site.pressEvent('newyear');
  assert.deepEqual(site.fadedEvents(), ['christmas', 'newyear'], '이벤트를 하나 더 가렸더니 앞에서 가린 것이 풀림');

  await site.pressEvent('newyear');
  assert.deepEqual(site.fadedEvents(), ['christmas'], '하나만 다시 보이게 했는데 다른 것도 풀림');
  await site.select(1);
  assert.deepEqual(site.fadedEvents(), ['newyear'], '다른 캐릭터에서 가렸더니 이 캐릭터의 가린 것이 바뀜');
  assert.equal(loads(site).length, 0, '다시 불러온 내용이 틀린 화면을 고쳐서 이 테스트가 확인하는 것이 없음');
});

test('949: 가림 설정 모드에서는 키보드로도 가리고, 누르고 있어도 한 번만 바뀐다', async (t) => {
  const site = await openTodo(t);
  await site.pressKeyOnEvent('christmas', 'Enter');
  assert.deepEqual(site.server.saves(), [], '가림 설정 모드가 아닌데 가려짐');

  await site.toggleHiding();
  await site.pressKeyOnEvent('christmas', 'Enter');
  await site.pressKeyOnEvent('christmas', 'Enter', { repeat: true });
  await site.pressKeyOnEvent('newyear', ' ');
  await site.pressKeyOnEvent('newyear', 'Tab');
  assert.deepEqual(site.fadedEvents(), ['christmas', 'newyear'], '마우스를 쓰지 않는 유저가 가리지 못하거나, 누르고 있는 동안 되풀이됨');
});

test('962: 가리기 버튼으로 이벤트를 가리고, 알림이나 펼친 목록에서 되돌린다', async (t) => {
  const site = await openTodo(t);
  await site.hide('christmas');
  const [{ id: characterId }] = savedCharacters(site);
  assert.deepEqual(site.server.sent('POST /timer/hidden'), [{ characterId, eventId: 'christmas', hidden: true }]);
  assert.deepEqual(site.events(), ['newyear']);
  assert.ok(site.hiddenNotice()?.includes(CHRISTMAS.name));
  await site.undoHide();
  assert.deepEqual(site.events(), ['christmas', 'newyear']);

  await site.hide('newyear');
  await site.pressHiddenCount();
  assert.deepEqual(site.hiddenList(), ['newyear']);
  await site.showAgain('newyear');
  assert.deepEqual(site.events(), ['christmas', 'newyear']);
});

test('950: 서버가 확인한 뒤에 가리고, 실패하면 무엇을 하려던 것인지 알린다', async (t) => {
  const site = await openTodo(t);
  await site.toggleHiding();
  const late = hold();
  site.server.plan('POST /timer/hidden', late);
  await site.pressEvent('christmas');
  assert.equal(site.isEventSaving('christmas'), true);
  assert.deepEqual(site.fadedEvents(), [], '서버가 확인하기 전에 흐려짐');
  await site.pressEvent('christmas');
  assert.equal(site.server.sent('POST /timer/hidden').length, 1, '저장하는 동안 다시 눌림');
  late.release();
  await site.settle();
  assert.equal(site.isEventSaving('christmas'), false);
  assert.deepEqual(site.fadedEvents(), ['christmas']);

  site.server.plan('POST /timer/hidden', reject('too_many_requests'));
  await site.pressEvent('christmas');
  for (const word of ['달빛궁수', CHRISTMAS.name, '다시 보이기']) assert.ok(site.modalText().includes(word), site.modalText());
  await site.accept();
  assert.deepEqual(site.fadedEvents(), ['christmas'], '거절됐는데 다시 보임');

  // 저장은 됐지만 응답을 받지 못했다. 사이트는 한 번 다시 보내고, 최신 내용을 불러온다.
  site.server.plan('POST /timer/hidden', lost, lost);
  await site.pressEvent('newyear');
  assert.equal(site.eventMessageOf('newyear'), 'unconfirmed');
  assert.deepEqual(site.fadedEvents(), ['christmas', 'newyear'], '확인 못 함 뒤에 불러온 최신 내용을 보여주지 않음');
});

test('950: 저장하는 사이에 보스 타이머 탭으로 가면, 보이지 않는 카드 대신 창으로 알린다', async (t) => {
  const site = await openTodo(t);
  await site.toggleHiding();
  const late = hold(down);
  site.server.plan('POST /timer/hidden', late, down);
  await site.pressEvent('christmas');
  await site.openTab('boss');
  late.release();
  await site.settle();
  assert.equal(site.modalKind(), 'unconfirmed');
  assert.ok(site.modalText().includes(CHRISTMAS.name), site.modalText());
});

test('950: 운영자가 뺀 이벤트를 가리면 이유를 알리고 최신 목록을 보여준다', async (t) => {
  const site = await openTodo(t);
  await site.toggleHiding();
  site.server.setEvents([NEWYEAR]);
  await site.pressEvent('christmas');
  assert.equal(site.modalKind(), 'event_gone');
  assert.deepEqual(site.events(), ['newyear']);
});

test('951: 저장하지 않은 첫 캐릭터에서 가리면 캐릭터를 먼저 저장한다', async (t) => {
  const site = await openTodo(t, { start: false });
  assert.deepEqual(site.events(), ['christmas', 'newyear'], '처음 온 유저에게 이벤트가 보이지 않음');
  await site.toggleHiding();
  await site.pressEvent('christmas');

  const [{ id: characterId, nickname }] = savedCharacters(site);
  assert.equal(nickname, FIRST);
  assert.deepEqual(site.server.sent('POST /timer/hidden'), [{ characterId, eventId: 'christmas', hidden: true }]);
  assert.deepEqual(site.fadedEvents(), ['christmas']);

  const again = await site.reopen();
  await again.openTab('todo');
  assert.deepEqual(again.events(), ['newyear']);
});

test('952: 이름은 글자로만 보이고, 잘못된 그림 이름이나 모양이 틀린 이벤트는 쓰지 않는다', async (t) => {
  const html = '<img src=x onerror="alert(1)">';
  const later = NOW + DAY;
  const site = await openTodo(t, { events: [
    event('html', later, { name: html, icon: '../../evil' }), event('no-icon', later + 1, { icon: null }),
    event('no-name', later, { name: null }), event('no-due', '내일'), event('too-far', 9e15), null,
  ] });
  assert.deepEqual(site.events(), ['html', 'no-icon']);
  const { name, image } = site.eventOf('html');
  assert.deepEqual({ name, image }, { name: html, image: null });
  assert.equal(site.eventOf('no-icon').image, null);
});

test('952: 그림을 불러오지 못하면 깨진 그림 대신 이름만 보인다', async (t) => {
  const site = await openTodo(t);
  site.failEventImage('christmas');
  const { name, image } = site.eventOf('christmas');
  assert.deepEqual({ name, image }, { name: CHRISTMAS.name, image: null });
});

test('961: 공지가 있는 이벤트만 공지를 새 창으로 열 수 있고, 가림 설정 모드에서는 공지 대신 가리기만 한다', async (t) => {
  const noticeUrl = 'https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn';
  const site = await openTodo(t, { events: [event('with', NOW + DAY, { noticeUrl }), event('without', NOW + DAY, { noticeUrl: null })] });

  assert.equal(site.eventOf('without').notice, null);
  assert.equal(site.pressNotice('with'), noticeUrl);
  assert.equal(site.canFocusNotice('with'), true, '키보드로는 공지를 열 수 없음');
  assert.deepEqual(site.server.saves(), [], '공지를 눌렀는데 무언가 저장함');

  await site.toggleHiding();
  assert.equal(site.pressNotice('with'), null, '가리려고 눌렀는데 공지가 열림');
  assert.equal(site.canFocusNotice('with'), false, '카드가 하나의 버튼인데 키보드가 그 안의 공지에서도 멈춤');
  await site.settle();
  assert.deepEqual(site.fadedEvents(), ['with']);
});

test('952: 메이플랜드 공식 사이트의 글이 아닌 공지는 링크로 만들지 않는다', async (t) => {
  const urls = ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', '', 1, {},
    // 다른 사이트이거나 공식 사이트처럼 보이는 주소
    'https://example.com/board/events/abc', 'http://maple.land/board/events/abc', '//maple.land/board/events/abc',
    'https://maple.land.example.com/board/events/abc', 'https://maple.land@example.com/board/events/abc', 'https://mapleXland/board/events/abc',
    // 공식 사이트가 다른 곳으로 보낼 수 있는 주소
    'https://maple.land/', 'https://maple.land/redirect/abc', 'https://maple.land/board/events/abc?url=https://example.com',
    'https://maple.land/board/events/abc#x', 'https://maple.land/board/events/../../redirect', 'https://maple.land/board/events/%2e%2e', 'https://maple.land/board/events/abc\n'];
  const site = await openTodo(t, { events: urls.map((noticeUrl, i) => event(`e${i}`, NOW + DAY + i, { noticeUrl })) });

  assert.equal(site.events().length, urls.length, '공지가 잘못됐다고 이벤트까지 사라짐');
  for (const [i, url] of urls.entries()) assert.equal(site.eventOf(`e${i}`).notice, null, `누르면 위험한 주소가 링크가 됨: ${url}`);
});

test('953: 공유받은 타이머에는 할 일 탭이 없다', async (t) => {
  const clock = createClock();
  const server = startServer(clock, { events: [NEWYEAR] });
  const { inviteCode } = server.addShare('owner');
  const site = await openSite(t, { clock, server, address: `invite/?code=${inviteCode}` });
  assert.equal(site.mode(), 'view_only');
  assert.equal(site.hasTabs(), false);
  assert.deepEqual(site.bosses(), BOSSES.map(({ id }) => id));
  assert.deepEqual(site.events(), []);
});

test('957: 다른 캐릭터로 가도 할 일 탭 그대로이고, 다시 열면 보스 타이머 탭이다', async (t) => {
  const site = await openTodo(t);
  await site.addCharacter('별빛법사');
  await site.select(0);
  assert.deepEqual(site.events(), ['christmas', 'newyear']);
  const running = site.repeating.size;
  for (const tab of ['boss', 'todo', 'boss', 'todo']) await site.openTab(tab);
  assert.equal(site.repeating.size, running, '탭을 옮길 때마다 1초마다 실행하는 타이머가 쌓임');

  const again = await site.reopen();
  assert.deepEqual(again.events(), []);
  assert.deepEqual(again.bosses(), BOSSES.map(({ id }) => id));
});

// ── 캐싱 (docs/할-일/todo-design.md 3장) ──

// 이벤트 하나를 가려 두고 다시 연 사이트. 사본에 할 일과 변경 번호가 있다.
async function openWithCopy(t) {
  const first = await openTodo(t);
  await first.toggleHiding();
  await first.pressEvent('christmas');
  await first.returnToTab();
  return first;
}

test('954: 서버가 그대로라고 답하면 사본의 할 일을 보여주고, 그 뒤에도 사본에 남긴다', async (t) => {
  let site = await openWithCopy(t);
  for (let i = 0; i < 2; i += 1) {
    site.server.requests.length = 0;
    site = await site.reopen();
    const [{ known }] = loads(site);
    assert.ok(known.events && known.todos, '사본이 있는데 변경 번호를 보내지 않아 모두 다시 받음');
    await site.openTab('todo');
    assert.deepEqual(site.events(), ['newyear'], '서버가 그대로라고 답한 할 일이 사라짐');
    assert.equal(site.hiddenCount(), 1);
  }
});

test('954: 사본이 없거나 깨졌으면 변경 번호 없이 요청하고, 받은 할 일을 보여준다', async (t) => {
  const first = await openWithCopy(t);
  const broken = [
    ['예전 사이트의 사본', ({ events, todos, ...copy }) => copy],
    ['내용이 없는 사본', ({ events, todos, ...copy }) => ({ ...copy, events: { revision: events.revision }, todos: { revision: todos.revision } })],
    ['모양이 틀린 사본', (copy) => ({ ...copy, events: '깨짐', todos: 3 })],
    ['헤더에 넣을 수 없는 번호', ({ events, todos, ...copy }) => ({ ...copy, events: { ...events, revision: '깨짐\n' }, todos: { ...todos, revision: 7 } })],
  ];
  for (const [what, change] of broken) {
    first.changeCopy(change);
    first.server.requests.length = 0;
    const site = await first.reopen();
    const [{ known }] = loads(site);
    assert.deepEqual(known, { events: undefined, todos: undefined }, what);
    await site.openTab('todo');
    assert.deepEqual(site.events(), ['newyear'], what);
    await first.returnToTab(); // 사본을 되돌린다
  }
});

test('955: 가린 뒤에 탭으로 돌아오면, 그 사이에 다른 기기에서 가린 것도 받는다', async (t) => {
  const site = await openTodo(t, { events: [NEWYEAR, CHRISTMAS, event('spring', NOW + 60 * DAY)] });
  await site.returnToTab();
  savedCharacters(site)[0].hiddenEvents = ['spring']; // 폰에서 가렸다
  site.server.requests.length = 0;

  await site.toggleHiding();
  await site.pressEvent('christmas');
  await site.returnToTab();
  assert.deepEqual(site.fadedEvents(), ['christmas', 'spring'], '다른 기기에서 가린 이벤트가 보이지 않음');
});

test('955: 가린 뒤에 서버의 DB를 그 전으로 되돌리면, 화면도 서버를 따라간다', async (t) => {
  const site = await openTodo(t);
  await site.returnToTab();
  await site.returnToTab();
  const before = loads(site).at(-1).known;
  assert.ok(before.todos, '비교할 번호가 없음');
  await site.toggleHiding();
  await site.pressEvent('christmas');
  site.server.requests.length = 0;
  await site.returnToTab();
  assert.notEqual(loads(site)[0].known.todos, before.todos, '가리기 전의 번호를 보내서, DB를 되돌리면 서버에 없는 것이 이 기기에만 남음');
});

test('955: 저장과 겹쳐서 버린 응답 뒤에도, 할 일이 최신 내용으로 맞춰진다', async (t) => {
  const site = await openWithCopy(t);
  const late = hold();
  site.server.plan('GET /timer', late); // 그대로라는 답이 늦게 온다
  await site.returnToTab();
  await site.pressEvent('newyear');
  late.release();
  await site.settle();
  assert.deepEqual(site.fadedEvents(), ['christmas', 'newyear'], '늦게 온 "그대로"라는 답이 방금 가린 것을 되돌림');
  assert.deepEqual((await site.reopen().then(async (again) => {
    await again.openTab('todo');
    return again;
  })).events(), []);
});

test('955: 로그아웃하고 다른 계정으로 로그인하면 앞 계정의 가린 이벤트가 보이지 않는다', async (t) => {
  const first = await openWithCopy(t);
  const mine = await first.logIn('나');
  await mine.openTab('todo');
  assert.deepEqual(mine.events(), ['newyear'], '로그인했더니 가린 이벤트가 사라짐');

  await mine.logOut();
  const other = await mine.logIn('다른사람');
  await other.openTab('todo');
  assert.deepEqual(other.events(), ['christmas', 'newyear']);
});

test('956: 서버에 닿지 않아도 사본의 할 일이 보이고, 가릴 수는 없다', async (t) => {
  const first = await openWithCopy(t);
  first.server.planAll(down);
  const site = await first.reopen();
  await site.openTab('todo');
  assert.equal(site.mode(), 'offline');
  assert.deepEqual(site.events(), ['newyear']);
  assert.equal(site.canHide(), false);
});

test('960: 이벤트 목록을 아직 받지 못했으면 이벤트가 없다고 말하지 않는다', async (t) => {
  const first = await openWithCopy(t);
  first.changeCopy(({ events, todos, ...copy }) => copy); // 할 일이 생기기 전의 사본
  first.server.planAll(down);
  const site = await first.reopen();
  await site.openTab('todo');
  assert.equal(site.isNoEventsShown(), false);
});

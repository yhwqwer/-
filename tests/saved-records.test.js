// 브라우저에 저장된 기존 유저의 기록을 그대로 읽고, 같은 형식으로 저장하는지 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bosses } from '../js/boss-list.js';
import { buildPage, openSite, ui } from './open-site.js';

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-20T12:00:00').getTime();
const zakum = bosses.find((boss) => boss.id === 'zakum');
const record = (clearTime) => ({ clearTime, respawnTime: clearTime + zakum.hours * HOUR });

// 운영 사이트가 유저의 브라우저에 쓰고 있는 이름들. 코드에서 가져오지 않고 직접 적는다.
// 코드에서 가져오면, 코드의 이름을 바꿨을 때 이 목록도 함께 바뀌어 실수를 찾지 못한다. 새 보스는 더하기만 한다.
const SAVED_CHARACTERS = Array.from({ length: 18 }, (_, i) => `char${i + 1}`);
const SAVED_BOSSES = [
  'papulatus', 'pianus', 'crimsonwood', 'spookyworld', 'zakum', 'bergamot', 'dunas', 'nibelung', 'masu',
  'bluemushmom', 'toadboss', 'pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3',
];

const WHY = '기존 유저의 기록이 사라지는 것을 막기 위한 규칙';
const page = await buildPage();

// 진짜 시간을 기다리지 않도록 시계와 1초마다 실행하는 타이머를 가짜로 바꾼다.
async function openWithFakeClock(t, storage, ask) {
  const clock = { now: NOW, repeating: new Map() };
  const site = await openSite(page, {
    storage,
    ask,
    beforeRun(window) {
      let lastId = 0;
      window.Date.now = () => clock.now;
      window.setInterval = (run) => { clock.repeating.set(++lastId, run); return lastId; };
      window.clearInterval = (id) => clock.repeating.delete(id);
    },
  });
  t.after(() => site.window.close());
  assert.deepEqual(site.errors, [], '페이지 실행 중 오류 발생');

  const pass = (ms) => {
    clock.now += ms;
    for (const run of [...clock.repeating.values()]) run();
  };
  const saved = (key) => JSON.parse(site.window.localStorage.getItem(key));
  return { ...site, clock, pass, saved };
}

test('저장된 기록과 닉네임을 캐릭터마다 보여준다', async (t) => {
  const { document } = await openWithFakeClock(t, {
    nick_char2: '달빛궁수',
    boss_char1_zakum: JSON.stringify(record(NOW - HOUR)),
    boss_char2_pianus: JSON.stringify(record(NOW - HOUR)),
  });
  const shown = () => bosses.filter((boss) => ui.hasRecord(document, boss.id)).map((boss) => boss.id);

  assert.deepEqual(shown(), ['zakum'], `저장된 기록을 읽지 못함: ${WHY}`);
  const second = ui.characters(document)[1];
  assert.equal(second.textContent, '달빛궁수', `저장된 닉네임을 읽지 못함: ${WHY}`);
  second.click();
  assert.deepEqual(shown(), ['pianus'], `다른 캐릭터의 기록을 보여줌: ${WHY}`);
});

test('운영 사이트에서 저장한 모든 캐릭터와 보스의 기록이 보인다', async (t) => {
  const storage = {};
  for (const character of SAVED_CHARACTERS) {
    storage[`nick_${character}`] = `이름-${character}`;
    for (const boss of SAVED_BOSSES) storage[`boss_${character}_${boss}`] = JSON.stringify(record(NOW - HOUR));
  }
  const { document } = await openWithFakeClock(t, storage);

  for (const character of SAVED_CHARACTERS) {
    const tab = ui.characters(document).find((element) => element.textContent === `이름-${character}`);
    assert.ok(tab, `${character}의 닉네임이 보이지 않음: ${WHY}`);
    tab.click();
    const missing = SAVED_BOSSES.filter((boss) => !ui.hasRecord(document, boss));
    assert.deepEqual(missing, [], `${character}의 보스 기록이 보이지 않음: ${WHY}`);
  }
});

test('바꾼 닉네임을 선택한 캐릭터에 저장한다', async (t) => {
  const { document, window } = await openWithFakeClock(t, { nick_char1: '달빛궁수' }, () => '  별빛법사 ');
  ui.characters(document)[2].click();
  ui.rename(document);

  assert.equal(window.localStorage.getItem('nick_char3'), '별빛법사', `바꾼 닉네임이 저장되지 않음: ${WHY}`);
  assert.equal(window.localStorage.getItem('nick_char1'), '달빛궁수', `다른 캐릭터의 닉네임이 바뀜: ${WHY}`);
});

test('격파와 초기화를 선택한 캐릭터에 지금 형식으로 저장한다', async (t) => {
  const { document, saved } = await openWithFakeClock(t, { boss_char1_zakum: JSON.stringify(record(NOW - HOUR)) });
  ui.characters(document)[2].click();

  ui.recordNow(document, 'zakum');
  assert.deepEqual(saved('boss_char3_zakum'), record(NOW), `저장 형식이 바뀜: ${WHY}`);

  ui.recordAt(document, 'zakum', '2026-12-20T09:30');
  assert.deepEqual(saved('boss_char3_zakum'), record(NOW - 2.5 * HOUR), '고른 시각이 저장되지 않음');

  ui.recordAt(document, 'zakum', '');
  assert.deepEqual(saved('boss_char3_zakum'), record(NOW - 2.5 * HOUR), '시각을 고르지 않았는데 기록이 바뀜');

  ui.reset(document, 'zakum');
  assert.equal(saved('boss_char3_zakum'), null, '초기화한 기록이 남음');
  assert.equal(ui.hasRecord(document, 'zakum'), false, '초기화한 기록이 화면에 남음');
  assert.deepEqual(saved('boss_char1_zakum'), record(NOW - HOUR), `다른 캐릭터의 기록이 바뀜: ${WHY}`);
});

test('시간이 지나면 남은 시간이 줄고 입장 가능으로 바뀐다', async (t) => {
  const { document, clock, pass } = await openWithFakeClock(t, {});
  ui.recordNow(document, 'zakum');
  const before = ui.timeLeft(document, 'zakum');

  pass(1000);
  assert.notEqual(ui.timeLeft(document, 'zakum'), before, '남은 시간이 멈춤');
  assert.equal(ui.isReady(document, 'zakum'), false, '쿨타임이 남았는데 입장 가능으로 표시함');

  pass(zakum.hours * HOUR - 1000);
  assert.equal(ui.isReady(document, 'zakum'), true, '쿨타임이 끝났는데 입장 가능으로 바뀌지 않음');
  assert.equal(clock.repeating.size, 0, '끝난 타이머가 계속 실행됨');
});

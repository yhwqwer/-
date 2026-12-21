// 입장마다 따로 도는 보스와 기록 버튼 문구. 번호는 docs/보스-기록-개선/boss-record-test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_BUTTON_TEXT, DEFAULT_TIME_LABEL } from '../js/timer-rules.js';
import { down, hold, reject } from './fake-server.js';
import { HOUR, NOW, createClock, openSite, shownTime, startServer } from './open-site.js';

const DAY = 24 * HOUR;
const ZAKUM = { id: 'zakum', name: '일반자쿰', cooldownMinutes: 1440, entrySlots: 2, buttonText: null, timeLabel: null };
const HORNTAIL = { id: 'horntail', name: '혼테일', cooldownMinutes: 1440, entrySlots: 1, buttonText: null, timeLabel: null };
const PIANUS = { id: 'pianus', name: '피아누스', cooldownMinutes: 10080, entrySlots: 1, buttonText: '⚔️ 피아누스의 비늘 수령 완료', timeLabel: '수령 시각' };

// 캐릭터 하나(달빛궁수)가 저장된 브라우저
async function openEntries(t) {
  const clock = createClock();
  const site = await openSite(t, { clock, server: startServer(clock, { bosses: [ZAKUM, HORNTAIL, PIANUS] }) });
  await site.start('달빛궁수');
  site.server.requests.length = 0;
  return site;
}
const savedEntries = (site) => {
  const [character] = [...site.server.timers.values()][0].characters;
  return { records: character.records, extraRecords: character.extraRecords ?? {} };
};

test('611: 입장 기록마다 타이머가 따로 돈다', async (t) => {
  const site = await openEntries(t);
  assert.equal(site.entrySummary('zakum').kind, 'idle');
  assert.equal(site.entrySummary('zakum').free, 2);

  await site.recordEntry('zakum', 1);
  await site.pass(2 * HOUR);
  await site.recordEntry('zakum', 2);
  assert.deepEqual(site.server.sent('POST /timer/record').map(({ entryNo }) => entryNo), [1, 2]);
  assert.deepEqual(savedEntries(site), { records: { zakum: NOW }, extraRecords: { zakum: { 2: NOW + 2 * HOUR } } });
  assert.deepEqual(site.entriesOf('zakum').map(({ respawn }) => respawn), [shownTime(NOW + DAY), shownTime(NOW + 2 * HOUR + DAY)]);
  assert.equal(site.entrySummary('zakum').free, 0);

  await site.pass(22 * HOUR);
  assert.equal(site.entrySummary('zakum').free, 1, '먼저 들어간 입장이 풀렸는데 들어갈 수 없다고 보임');
  assert.equal(site.entrySummary('zakum').kind, 'some');
  assert.equal(site.entriesOf('zakum')[0].timeLeft.includes('남음'), false);
  await site.pass(2 * HOUR);
  assert.equal(site.entrySummary('zakum').free, 2);
  assert.equal(site.entrySummary('zakum').kind, 'ready');
});

test('612: 남은 입장이 없으면 먼저 풀리는 입장의 입장 가능 시각을 보여준다', async (t) => {
  const site = await openEntries(t);
  await site.recordEntry('zakum', 2);
  await site.pass(3 * HOUR);
  await site.recordEntry('zakum', 1);
  const summary = site.entrySummary('zakum');
  assert.equal(summary.kind, 'waiting');
  assert.equal(summary.next, shownTime(NOW + DAY).split(' ')[1], '두 번째 입장이 먼저 풀리는데 그 시각을 보여주지 않음');
});

test('613: 입장 기록마다 기록하고 초기화하며, 저장하는 동안 그 카드를 누를 수 없다', async (t) => {
  const site = await openEntries(t);
  await site.recordEntry('zakum', 1);
  const late = hold();
  site.server.plan('POST /timer/record', late);
  await site.recordEntry('zakum', 2);
  assert.equal(site.isEntrySaving('zakum', 2), true);
  assert.equal(site.isEntrySaving('zakum', 1), false);
  assert.equal(site.canRecordEntry('zakum', 1), false, '저장하는 동안 다른 입장도 누를 수 있음');
  late.release();
  await site.settle();
  assert.equal(site.canRecordEntry('zakum', 1), true);

  await site.resetEntry('zakum', 2);
  const { characterId } = site.server.sent('POST /timer/record')[0];
  assert.deepEqual(site.server.sent('POST /timer/record/reset'), [{ characterId, bossId: 'zakum', entryNo: 2 }]);
  assert.deepEqual(savedEntries(site), { records: { zakum: NOW }, extraRecords: { zakum: {} } }, '두 번째 입장을 지웠더니 첫 번째도 바뀜');
  assert.equal(site.entriesOf('zakum')[1], null);
  assert.ok(site.entriesOf('zakum')[0]);
});

test('614: 과거 시간 입력은 입장을 골라 저장하고, 모두 초기화는 입장 기록을 모두 지운다', async (t) => {
  const site = await openEntries(t);
  assert.equal(site.canRecord('zakum'), false, '어느 입장에 기록할지 모르는 기록 버튼이 있음');
  await site.recordEntry('zakum', 1);

  await site.askRecordAt('zakum');
  assert.deepEqual(site.entryChoices(), [1, 2]);
  assert.equal(site.chosenEntry(), 2, '쿨타임 중인 입장을 골라 둠');
  site.chooseEntry(2);
  await site.chooseTime(NOW - HOUR);
  const { entryNo, clearedAt } = site.server.sent('POST /timer/record').at(-1);
  assert.deepEqual({ entryNo, clearedAt }, { entryNo: 2, clearedAt: NOW - HOUR });

  await site.askRecordAt('zakum');
  assert.equal(site.chosenEntry(), 2, '모두 쿨타임 중이면 먼저 풀리는 입장을 골라 둬야 함');
  await site.cancel();

  await site.reset('zakum');
  assert.equal(site.server.sent('POST /timer/record/reset').at(-1).entryNo, undefined);
  assert.deepEqual(site.entriesOf('zakum'), [null, null]);
});

test('155: 두 번째 입장 기록도 잘못된 시각은 보내지 않는다', async (t) => {
  const site = await openEntries(t);
  await site.askRecordAt('zakum');
  site.chooseEntry(2);
  await site.chooseTime(NOW - DAY);
  assert.equal(site.modalKind(), 'wrong_time_cooldown_over');
  assert.deepEqual(site.server.saves(), []);
});

test('615: 입장 기록을 저장하지 못하면 몇 번째 입장인지 알린다', async (t) => {
  const site = await openEntries(t);
  site.server.plan('POST /timer/record', reject('boss_gone'));
  await site.recordEntry('zakum', 2);
  assert.ok(site.modalText().includes('일반자쿰 두 번째 입장'), '어느 입장을 저장하지 못했는지 알 수 없음');
});

test('616: 입장 기록이 하나인 보스는 지금처럼 기록한다', async (t) => {
  const site = await openEntries(t);
  await site.askRecordAt('horntail');
  assert.deepEqual(site.entryChoices(), [], '입장 기록이 하나인데 입장을 고르게 함');
  await site.chooseTime(NOW - HOUR);
  await site.recordNow('pianus');
  assert.deepEqual(savedEntries(site).records, { horntail: NOW - HOUR, pianus: NOW });
  assert.ok(site.recordOf('horntail'));

  await site.reset('horntail');
  assert.equal(site.recordOf('horntail'), null);
});

test('617: 따로 정하지 않은 보스는 기본 문구를 쓴다', async (t) => {
  const site = await openEntries(t);
  assert.equal(site.recordLabel('pianus'), PIANUS.buttonText);
  assert.equal(site.timeLabel('pianus'), PIANUS.timeLabel);
  assert.equal(site.recordLabel('horntail'), DEFAULT_BUTTON_TEXT);
  assert.equal(site.timeLabel('horntail'), DEFAULT_TIME_LABEL);
  assert.equal(site.timeLabel('zakum'), DEFAULT_TIME_LABEL);
});

test('619: 서버가 멈추면 사본의 입장 기록을 보여주고, 업데이트 전의 사본도 읽는다', async (t) => {
  const first = await openEntries(t);
  await first.recordEntry('zakum', 1);
  await first.pass(HOUR);
  await first.recordEntry('zakum', 2);
  first.server.planAll(down);

  const site = await first.reopen();
  assert.equal(site.mode(), 'offline');
  assert.equal(site.entriesOf('zakum').filter(Boolean).length, 2, '사본의 두 번째 입장 기록이 보이지 않음');
  const before = site.entriesOf('zakum')[1].timeLeft;
  await site.pass(1000);
  assert.notEqual(site.entriesOf('zakum')[1].timeLeft, before, '남은 시간이 멈춤');
  assert.equal(site.canRecordEntry('zakum', 1), false);

  // 입장 기록 수와 두 번째부터의 기록이 없던 때의 사본
  first.changeCopy((copy) => ({
    ...copy,
    bosses: copy.bosses.map(({ id, name, cooldownMinutes }) => ({ id, name, cooldownMinutes })),
    characters: copy.characters.map(({ extraRecords: _, ...character }) => character),
  }));
  const old = await first.reopen();
  assert.equal(old.recordOf('zakum')?.clear, shownTime(NOW), '업데이트 전의 사본을 읽지 못함');
});

test('160: 입장 기록마다 쿨타임이 1일보다 길면 요일이 붙는다', async (t) => {
  const clock = createClock();
  const chaos = { ...ZAKUM, id: 'chaoszakum', name: '카오스자쿰', cooldownMinutes: 7 * 24 * 60 };
  const site = await openSite(t, { clock, server: startServer(clock, { bosses: [ZAKUM, chaos] }) });
  await site.recordEntry('chaoszakum', 1);
  await site.recordEntry('zakum', 1);
  assert.equal(site.weekdayOf('zakum'), null);
  assert.ok(site.weekdayOf('chaoszakum')?.includes('일월화수목금토'[new Date(NOW + 7 * DAY).getDay()]), '7일 보스의 입장 기록에 맞는 요일이 없음');
  assert.equal(site.entriesOf('chaoszakum')[0].respawn, shownTime(NOW + 7 * DAY));

  // 남은 입장이 없을 때 보이는 다음 입장에도 같은 규칙으로 요일이 붙는다
  await site.recordEntry('chaoszakum', 2);
  await site.recordEntry('zakum', 2);
  assert.equal(site.entrySummary('zakum').kind, 'waiting');
  assert.equal(site.entrySummary('zakum').weekday, null);
  assert.ok(site.entrySummary('chaoszakum').weekday?.includes('일월화수목금토'[new Date(NOW + 7 * DAY).getDay()]), '7일 보스의 다음 입장에 맞는 요일이 없음');
});

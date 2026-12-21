// 보스 카드의 그림. 번호는 docs/보스-기록-개선/boss-record-test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SITE, createClock, openSite, startServer } from './open-site.js';

const FOLDER = `${SITE}img/bosses/`;
const ZAKUM = { id: 'zakum', name: '일반자쿰 🗿', cooldownMinutes: 1440, entrySlots: 2, image: 'zakum' };
const PET = { id: 'pet1', name: '펫 1번 🐾', cooldownMinutes: 43200, image: 'water' };
const NEW_BOSS = { id: 'newboss', name: '새 보스 🛡️', cooldownMinutes: 1440, image: null };

const openWith = (t, bosses, options = () => ({})) => {
  const clock = createClock();
  const server = startServer(clock, { bosses });
  return openSite(t, { clock, server, ...options(server) });
};

test('631: 그림 이름을 받은 보스는 그 그림을, 받지 않은 보스는 이모지를 보여준다', async (t) => {
  const site = await openWith(t, [ZAKUM, PET, NEW_BOSS]);

  assert.deepEqual(site.bossArt('zakum'), { image: `${FOLDER}zakum.png`, emoji: null });
  assert.deepEqual(site.bossArt('pet1'), { image: `${FOLDER}water.png`, emoji: null }, '펫은 보스 id가 아니라 받은 그림 이름의 그림이어야 한다');
  assert.deepEqual(site.bossArt('newboss'), { image: null, emoji: '🛡️' }, '그림을 사이트에 넣기 전에 더한 보스는 이모지가 보여야 한다');
  assert.deepEqual(['zakum', 'pet1', 'newboss'].map(site.bossName), ['일반자쿰', '펫 1번', '새 보스'], '그림이나 이모지가 있으므로 이름에는 이모지를 붙이지 않는다');
});

test('632: 그림을 불러오지 못하면 이모지를 보여준다', async (t) => {
  const site = await openWith(t, [ZAKUM, PET]);
  site.failImage('zakum');

  assert.deepEqual(site.bossArt('zakum'), { image: null, emoji: '🗿' });
  assert.deepEqual(site.bossArt('pet1'), { image: `${FOLDER}water.png`, emoji: null }, '다른 보스의 그림은 그대로여야 한다');
});

test('633: 주소를 바꾸는 그림 이름은 쓰지 않는다', async (t) => {
  const attacks = ['../index', 'https://evil.test/x', '//evil.test/x', 'a/b', 'zakum.png?x', 'a"><script>window.hacked=1</script>', 'Zakum', ' zakum', '', 7, { toString: () => 'zakum' }];
  const bosses = attacks.map((image, i) => ({ id: `boss${i}`, name: `보스 ${i} 👹`, cooldownMinutes: 1440, image }));
  const site = await openWith(t, bosses);

  for (const [i, image] of attacks.entries()) {
    assert.deepEqual(site.bossArt(`boss${i}`), { image: null, emoji: '👹' }, `그림 이름 ${JSON.stringify(image)}로 주소를 만들었다`);
  }
  assert.equal(site.window.hacked, undefined);
});

test('634: 초대 링크와 공유받은 타이머의 주소에서도 사이트 맨 위 주소 기준으로 그림을 불러온다', async (t) => {
  let share;
  const site = await openWith(t, [ZAKUM, PET], (server) => {
    share = server.addShare('owner');
    return { address: `invite/?code=${share.inviteCode}` };
  });
  assert.equal(site.address(), `timer/?id=${share.address}`);
  assert.equal(site.bossArt('zakum').image, `${FOLDER}zakum.png`);

  const again = await site.reopen({ address: `timer/?id=${share.address}` });
  assert.equal(again.bossArt('zakum').image, `${FOLDER}zakum.png`);
});

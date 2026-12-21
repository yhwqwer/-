// 문의 창을 확인한다. 번호는 docs/문의/test-scenarios.md와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_INQUIRY_LENGTH } from '../js/timer-rules.js';
import { answer, down, hold, reject } from './fake-server.js';
import { createClock, openSite, startServer } from './open-site.js';

const SENT_ROUTE = 'POST /inquiry';

// 로그인한 사이트
async function openLoggedIn(t) {
  const server = startServer(createClock());
  const site = await (await openSite(t, { server })).logIn('me');
  await site.toggleInquiry();
  return { site, server };
}

test('513: 로그인하지 않았으면 문의 대신 로그인 안내가 나오고, 로그인 버튼은 로그인 모달을 연다', async (t) => {
  const site = await openSite(t);
  await site.toggleInquiry();
  assert.ok(site.isInquiryOpen());
  assert.equal(site.canWriteInquiry(), false, '누가 보냈는지 모르는 문의를 쓰게 한다');
  assert.deepEqual(site.server.sent(SENT_ROUTE), []);
  await site.logInFromInquiry();
  assert.equal(site.modalKind(), 'login');
});

test('514: 쓴 내용을 보내고, 받은 이슈 주소로 가는 링크를 보여준다', async (t) => {
  const { site, server } = await openLoggedIn(t);
  assert.equal(site.canSendInquiry(), false, '빈 문의를 보낼 수 있다');
  await site.writeInquiry('  자쿰 쿨타임이 이상해요\n두 번째 줄  ');
  await site.sendInquiry();

  const [sent] = server.sent(SENT_ROUTE);
  assert.equal(sent.text, '자쿰 쿨타임이 이상해요\n두 번째 줄');
  assert.equal(site.inquiryLink(), server.inquiries.get(sent.requestId).issueUrl, '답을 확인할 이슈를 찾아갈 수 없다');

  await site.writeNewInquiry();
  assert.equal(site.writtenInquiry(), '', '보낸 문의가 입력란에 남아 한 번 더 보낼 수 있다');
  assert.ok(site.canWriteInquiry());
});

test('514: 최대 길이를 넘으면 보낼 수 없다', async (t) => {
  const { site, server } = await openLoggedIn(t);
  await site.writeInquiry('🍁'.repeat(MAX_INQUIRY_LENGTH));
  assert.ok(site.canSendInquiry(), '이모지를 두 글자로 세어 보낼 수 있는 문의를 막는다');
  await site.writeInquiry('🍁'.repeat(MAX_INQUIRY_LENGTH + 1));
  assert.equal(site.canSendInquiry(), false);
  assert.deepEqual(server.sent(SENT_ROUTE), []);
});

test('515: 서버가 준 이슈 주소가 GitHub 주소가 아니면 링크로 만들지 않는다', async (t) => {
  for (const issueUrl of ['javascript:alert(1)', 'https://evil.example/issues/1', ' https://github.com/x']) {
    const { site, server } = await openLoggedIn(t);
    server.plan(SENT_ROUTE, answer(200, { issueUrl }));
    await site.writeInquiry('문의');
    await site.sendInquiry();
    assert.ok(site.isInquirySent());
    assert.equal(site.inquiryLink(), null, `${issueUrl}: 누르면 남이 심은 스크립트가 실행되거나 다른 사이트로 간다 (C-1)`);
  }
});

test('516: 보내는 중에 다시 눌러도 요청은 하나이고, 응답 전에는 보낸 것으로 보이지 않는다', async (t) => {
  const { site, server } = await openLoggedIn(t);
  const late = hold();
  server.plan(SENT_ROUTE, late);
  await site.writeInquiry('문의');
  await site.sendInquiry();
  await site.sendInquiry();
  assert.equal(server.sent(SENT_ROUTE).length, 1, '같은 문의를 두 번 보낸다');
  assert.equal(site.isInquirySent(), false, '서버가 확인하기 전에 보냈다고 보여준다 (C-2)');
  late.release();
  await site.settle();
  assert.ok(site.isInquirySent());
});

test('517, 518: 보내지 못하면 이유를 보여주고 쓴 내용을 지키며, 같은 내용은 같은 문의로, 고친 내용은 새 문의로 보낸다', async (t) => {
  const { site, server } = await openLoggedIn(t);
  server.plan(SENT_ROUTE, reject('too_many_inquiries'), down, down);
  await site.writeInquiry('첫 문의');

  await site.sendInquiry();
  assert.equal(site.inquiryFailure(), 'too_many_inquiries');
  assert.equal(site.writtenInquiry(), '첫 문의', '보내지 못한 문의를 처음부터 다시 써야 한다');
  await site.sendInquiry();
  assert.equal(site.inquiryFailure(), 'unconfirmed', '보냈는지 모르는데 알리지 않는다');
  await site.sendInquiry();

  const ids = server.sent(SENT_ROUTE).map(({ requestId }) => requestId);
  assert.equal(new Set(ids).size, 1, '다시 보낸 문의를 서버가 앞의 문의와 같은 것으로 알아보지 못해 이슈가 두 개 생길 수 있다');
  assert.ok(site.isInquirySent());

  await site.writeNewInquiry();
  server.plan(SENT_ROUTE, reject('inquiry_unavailable'));
  await site.writeInquiry('둘째 문의');
  await site.sendInquiry();
  await site.writeInquiry('둘째 문의 고침');
  await site.sendInquiry();
  const [, , , , failed, edited] = server.sent(SENT_ROUTE);
  assert.notEqual(edited.requestId, failed.requestId, '고친 문의가 앞의 문의로 여겨져 보내지지 않는다');
  assert.notEqual(edited.requestId, ids[0]);
});

test('519: 문의 창을 연 사이에 로그인이 풀리면 로그인 안내로 바뀐다', async (t) => {
  const { site, server } = await openLoggedIn(t);
  server.accounts.get('me').version += 1; // 다른 기기에서 모든 기기 로그아웃
  await site.writeInquiry('문의');
  await site.sendInquiry();
  assert.equal(site.canWriteInquiry(), false, '로그인이 풀렸는데 계속 보내게 한다');
  assert.ok(site.isInquiryOpen());
});

test('520: 문의 창을 닫았다가 다시 열어도 쓰던 내용이 그대로 있다', async (t) => {
  const { site } = await openLoggedIn(t);
  await site.writeInquiry('쓰던 문의');
  await site.closeInquiry();
  assert.equal(site.isInquiryOpen(), false);
  await site.toggleInquiry();
  assert.equal(site.writtenInquiry(), '쓰던 문의');
});

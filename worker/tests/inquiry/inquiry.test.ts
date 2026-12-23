import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vitest';
import { MAX_INQUIRY_LENGTH } from '../../../js/timer-rules.js';
import { TOKEN_WARNING_TIME } from '../../src/inquiry/github';
import { ACCOUNT_DAILY_LIMIT, KEEP_TIME, SITE_DAILY_LIMIT } from '../../src/inquiry/sql';
import worker from '../../src/index';
import { fakeGitHub, logIn, NOW, send } from '../server';

const REPO = 'inquiry-bot/test-inquiries';
const DAY = 24 * 60 * 60 * 1000;

// 문의를 보낸다. token이 없으면 로그인하지 않은 것이다.
const ask = (token: string | undefined, text = '보스 쿨타임이 틀려요', requestId: string = crypto.randomUUID()) =>
  send('POST /inquiry', { token, body: { requestId, text }, env: { INQUIRY_REPO: REPO } });

// 마크다운의 \ 는 뒤의 기호를 글자 그대로 보이게 하고 사라진다. GitHub는 이렇게 보인 글자에서 멘션과 링크를 찾는다.
const unescaped = (markdown: string) => markdown.replace(/\\([!-/:-@[-`{-~])/g, '$1');
// 보이지 않는 글자(서식 문자)는 사람이 읽지 못한다.
const visible = (text: string) => text.replace(/\p{Cf}/gu, '');
// 이슈 내용에서 사람이 읽는 글자를 대강 흉내 낸다. \ 가 없는 서식 기호(굵게, 기울임, 코드, 제목, 태그, 링크)는 서식이 되어 글자로 보이지 않는다.
const readable = (markdown: string) => visible(markdown.replace(/\\([!-/:-@[-`{-~])|[*_`#<>[\]]/g, (_, escaped = '') => escaped));

const inquiryRows = async () => (await env.DB.prepare('SELECT * FROM inquiries ORDER BY created_at').all()).results;

describe('문의', () => {
  test('501: 로그인하지 않았거나 로그인이 풀린 사람의 문의는 거절하고 이슈를 만들지 않는다', async () => {
    const me = await logIn('1');
    await send('POST /account/logout-all', { token: me.token });
    const issues = fakeGitHub();

    const withoutLogin = await ask(undefined);
    const withOldToken = await ask(me.token);

    const rows = await inquiryRows();

    expect(withoutLogin, '로그인하지 않았다').toMatchObject({ status: 401, code: 'login_expired' });
    expect(withOldToken, '모든 기기에서 로그아웃했다').toMatchObject({ status: 401, code: 'login_expired' });
    expect(issues, '누구인지 모르는 사람이 봇 계정으로 이슈를 만들 수 있다').toEqual([]);
    expect(rows).toEqual([]);
  });

  test('502: 문의 하나에 정한 저장소의 이슈 하나가 생기고, 이슈에는 보낸 사람을 알 수 있는 값이 없다', async () => {
    const me = await logIn('1');
    const issues = fakeGitHub();
    const answer = await ask(me.token, '타이머가 멈춰요');

    expect(answer.status).toBe(200);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.repo, '개발 문의가 운영 저장소에 올라가거나 그 반대가 된다').toBe(REPO);
    expect(answer.content.issueUrl).toMatch(new RegExp(`^https://github.com/${REPO}/issues/\\d+$`));
    const { id: accountId } = (await env.DB.prepare('SELECT id FROM accounts').first<{ id: string }>())!;
    const published = `${issues[0]!.title}\n${issues[0]!.body}`;
    for (const secret of ['user1', accountId, me.token]) {
      expect(published, '공개된 이슈로 보낸 사람의 디스코드 이름, 계정, 로그인 토큰이 드러난다').not.toContain(secret);
    }
  });

  test('503: 이슈에서 사람이 읽는 내용은 보낸 그대로이고, 제목은 [문의]와 첫 줄의 앞부분이다', async () => {
    const me = await logIn('1');
    const issues = fakeGitHub();
    const text = '자쿰 쿨타임이 *이상해요* 🍁\n1. 잡고\n2. 새로고침하면\n# 사라짐\n<b>굵게</b> `코드` [링크](x) \\ 끝';
    await ask(me.token, text);

    expect(readable(issues[0]!.body).startsWith(`${text}\n\n`), '이슈에 보낸 문의와 다른 내용이 보여 답하는 사람이 잘못 이해한다').toBe(true);
    expect(visible(issues[0]!.title), '제목은 마크다운이 아니다').toBe('[문의] 자쿰 쿨타임이 *이상해요* 🍁');

    const long = '가'.repeat(MAX_INQUIRY_LENGTH);
    await ask(me.token, long);
    const title = visible(issues[1]!.title).replace(/^\[문의\] /, '').replace(/…$/, '');
    expect(title.length, '제목이 문의 전체여서 이슈 목록을 읽을 수 없다').toBeLessThan(long.length);
    expect(long.startsWith(title)).toBe(true);
  });

  test('504: 문의 속 @아이디, #번호, 링크가 사람을 부르거나 다른 이슈에 흔적을 남기지 않는다', async () => {
    const me = await logIn('1');
    const issues = fakeGitHub();
    await ask(me.token, '@octocat @org/team #1 owner/repo#2 GH-3 https://github.com/a/b/issues/4 www.example.com mailto:a@b.c');
    for (const shown of [issues[0]!.title, unescaped(issues[0]!.body)]) {
      for (const [pattern, problem] of [
        [/@[\w-]/, '봇 계정이 GitHub 유저를 불러(멘션) 알림을 보낸다'],
        [/#\d|\bgh-\d/i, '다른 이슈에 이 문의가 언급됐다는 흔적이 남는다'],
        [/[a-z]+:\/\/|\bwww\./i, '링크가 만들어지고 링크한 이슈에 흔적이 남는다'],
      ] as const) {
        expect(shown, `문제: ${problem}`).not.toMatch(pattern);
      }
    }
  });

  test('505: 비었거나 너무 긴 내용, UUID v4가 아닌 요청 ID는 거절하고 이슈를 만들지 않는다', async () => {
    const me = await logIn('1');
    const issues = fakeGitHub();
    for (const text of ['', '   \n ', 'a'.repeat(MAX_INQUIRY_LENGTH + 1), '🍁'.repeat(MAX_INQUIRY_LENGTH + 1)]) {
      const answer = await ask(me.token, text);
      expect(answer, `${text.length}자`).toMatchObject({ code: 'invalid_input', field: 'text' });
    }

    const wrongId = await ask(me.token, '문의', 'char1');

    expect(wrongId).toMatchObject({ code: 'invalid_input', field: 'requestId' });
    expect(issues).toEqual([]);

    const longest = await ask(me.token, '🍁'.repeat(MAX_INQUIRY_LENGTH));

    expect(longest.status, '이모지도 한 글자로 센다').toBe(200);
  });

  test('506: 같은 문의가 두 번 와도 이슈는 하나이고, 남의 요청 ID는 쓸 수 없다', async () => {
    const [me, other] = [await logIn('1'), await logIn('2')];
    const issues = fakeGitHub();
    const requestId = crypto.randomUUID();

    const first = await ask(me.token, '문의', requestId);
    const again = await ask(me.token, '문의', requestId);

    expect(issues, '응답을 받지 못해 다시 보낸 문의가 이슈를 하나 더 만든다').toHaveLength(1);
    expect(again.content.issueUrl).toBe(first.content.issueUrl);

    const fromOther = await ask(other.token, '문의', requestId);

    expect(fromOther).toMatchObject({ code: 'invalid_input', field: 'requestId' });
    expect(issues).toHaveLength(1);
  });

  test('507: 한 계정과 사이트 전체가 하루에 보낼 수 있는 개수를 넘으면 거절하고, 24시간이 지나면 다시 보낼 수 있다', async () => {
    const phone = await logIn('1');
    const computer = await logIn('1');
    const others = [];
    for (let i = 2; i <= SITE_DAILY_LIMIT / ACCOUNT_DAILY_LIMIT + 1; i++) others.push(await logIn(String(i)));
    const issues = fakeGitHub();

    for (let i = 0; i < ACCOUNT_DAILY_LIMIT; i++) {
      const answer = await ask([phone, computer][i % 2]!.token);
      expect(answer.status).toBe(200);
    }

    const overLimit = await ask(phone.token);

    expect(overLimit, '기기를 바꿔 가며 개수 제한을 피한다').toMatchObject({ status: 429, code: 'too_many_inquiries' });
    expect(issues).toHaveLength(ACCOUNT_DAILY_LIMIT);

    for (const person of others) {
      for (let i = 0; i < ACCOUNT_DAILY_LIMIT && issues.length < SITE_DAILY_LIMIT; i++) await ask(person.token);
    }
    expect(issues).toHaveLength(SITE_DAILY_LIMIT);

    const siteOver = await ask(others.at(-1)!.token);

    expect(siteOver, '계정을 많이 만들어 봇 계정이 스팸으로 막힌다').toMatchObject({ code: 'too_many_inquiries' });
    expect(issues).toHaveLength(SITE_DAILY_LIMIT);

    vi.setSystemTime(NOW + DAY + 1);
    const nextDay = await ask(phone.token);

    expect(nextDay.status, '하루가 지나도 문의를 보낼 수 없다').toBe(200);
  });

  test('508: GitHub가 이슈를 만들지 않으면 보낼 수 없다고 답하고, 개수에 넣지 않으며 다시 보낼 수 있다', async () => {
    const me = await logIn('1');
    fakeGitHub('refused');
    const requestId = crypto.randomUUID();
    for (let i = 0; i < ACCOUNT_DAILY_LIMIT; i++) {
      const answer = await ask(me.token, '문의', i === 0 ? requestId : undefined);
      expect(answer).toMatchObject({ status: 503, code: 'inquiry_unavailable' });
    }

    const issues = fakeGitHub();

    const retried = await ask(me.token, '문의', requestId);
    const another = await ask(me.token);

    expect(retried.status, 'GitHub가 거절한 문의를 다시 보낼 수 없다').toBe(200);
    expect(another.status, 'GitHub가 거절한 문의가 하루 개수를 써 버린다').toBe(200);
    expect(issues).toHaveLength(2);
  });

  test('509: GitHub의 답을 받지 못하면 확인 못 함으로 답하고, 다시 보내도 이슈가 두 개 생기지 않는다', async () => {
    const me = await logIn('1');
    fakeGitHub('no_answer');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const requestId = crypto.randomUUID();

    const first = await ask(me.token, '문의', requestId);

    expect(first.status).toBe(500);
    expect(first.code, 'code가 있으면 사이트가 거절로 보고 보냈는지 확인하지 못했다고 알리지 않는다').toBeUndefined();

    // GitHub에는 이슈가 생겼을 수 있다.
    const issues = fakeGitHub();

    const again = await ask(me.token, '문의', requestId);

    expect(again).toMatchObject({ status: 409, code: 'inquiry_pending' });
    expect(issues, '같은 문의로 이슈가 두 개 생긴다').toEqual([]);
  });

  test('510: GitHub가 거절하거나 답하지 않아도 로그와 응답에 봇 토큰과 문의 내용이 없다', async () => {
    const me = await logIn('1');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const text = '비밀스러운 문의 내용';
    const answers = [];
    for (const answer of ['refused', 'no_answer'] as const) {
      fakeGitHub(answer);
      answers.push(await ask(me.token, text));
    }
    expect(log).toHaveBeenCalled();
    const logged = log.mock.calls.flat().map((value) => (value instanceof Error ? `${value.stack} ${value.message} ${value.cause}` : JSON.stringify(value))).join();
    for (const shown of [logged, JSON.stringify(answers.map(({ content }) => content))]) {
      expect(shown, '로그를 보는 사람이 봇 토큰으로 봇 계정을 쓸 수 있다').not.toContain(env.INQUIRY_BOT_TOKEN);
      expect(shown, '로그를 보는 사람이 문의 내용을 본다').not.toContain(text);
    }
  });

  test('523: 봇 토큰의 만료가 가까우면 경고 로그를 남기고, 문의는 그대로 받는다', async () => {
    const me = await logIn('1');
    const other = await logIn('2'); // 한 계정은 하루에 몇 개까지만 보낼 수 있다
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // GitHub가 보내는 만료 시각의 모양: 2027-01-05 09:00:00 +0900
    const githubTime = (time: number) => new Date(time + 9 * 60 * 60 * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' +0900');
    const utcTime = (time: number) => new Date(time).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');

    for (const expiration of [undefined, githubTime(NOW + TOKEN_WARNING_TIME + DAY), utcTime(NOW + TOKEN_WARNING_TIME + DAY)]) {
      fakeGitHub('made', expiration);
      const answer = await ask(me.token);
      expect(answer.status).toBe(200);
    }
    expect(warn, '만료일이 없거나 먼 토큰인데 경고가 쌓여 진짜 경고를 놓친다').not.toHaveBeenCalled();

    for (const expiration of [githubTime(NOW + TOKEN_WARNING_TIME - DAY), utcTime(NOW + DAY)]) {
      warn.mockClear();
      fakeGitHub('made', expiration);
      const answer = await ask(other.token);
      expect(answer.status, '경고 때문에 문의를 받지 못한다').toBe(200);
      expect(warn, `${expiration}: 토큰이 만료돼 문의를 받지 못할 때까지 아무도 모른다`).toHaveBeenCalledOnce();
      expect(JSON.stringify(warn.mock.calls)).not.toContain(env.INQUIRY_BOT_TOKEN);
    }
  });

  test('511: 하루 한 번의 정리는 7일 지난 문의 기록만 지우고, 탈퇴하면 그 계정의 기록이 바로 지워진다', async () => {
    const me = await logIn('1');
    const other = await logIn('2');
    fakeGitHub();
    vi.setSystemTime(NOW - KEEP_TIME - 1);
    await ask(me.token, '오래된 문의');
    vi.setSystemTime(NOW - KEEP_TIME + 1);
    await ask(me.token, '최근 문의');
    await ask(other.token, '다른 사람의 문의');
    vi.setSystemTime(NOW);

    await worker.scheduled(createScheduledController({ scheduledTime: NOW, cron: '0 18 * * *' }), env);

    const rowsAfterCleanup = await inquiryRows();

    expect(rowsAfterCleanup.map(({ created_at }) => created_at), '7일이 지난 문의 기록이 남거나, 지나지 않은 기록이 지워진다')
      .toEqual([NOW - KEEP_TIME + 1, NOW - KEEP_TIME + 1]);

    await send('POST /account/delete', { token: me.token });

    const rowsAfterDeletion = await inquiryRows();

    expect(rowsAfterDeletion, '탈퇴한 계정의 문의 기록이 남는다').toHaveLength(1);
  });
});

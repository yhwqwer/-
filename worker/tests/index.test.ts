import { env } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vitest';
import { IMPORT_SIZE, NORMAL_SIZE } from '../src/common/request-body';
import { createTimer, runSql, savedData, send } from './server';

describe('응답', () => {
  test('007: 예상하지 못한 오류는 code 없이 500으로 답하고, 로그에 키와 내용을 남기지 않는다', async () => {
    const editKey = await createTimer();
    const createRequestId = crypto.randomUUID();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runSql("CREATE TRIGGER broken BEFORE INSERT ON characters BEGIN SELECT RAISE(ABORT, '고장'); END");
    const body = { createRequestId, nickname: '비밀이름' };
    const answer = await send('POST /timer/character/new', { editKey, body });

    expect(answer).toMatchObject({ status: 500, content: { error: {} } });
    expect(answer.code, 'code가 있으면 사이트가 거절로 보고 다시 보내지 않는다').toBeUndefined();
    expect(log).toHaveBeenCalled();
    const logged = log.mock.calls.flat().map((value) => (value instanceof Error ? `${value.stack} ${value.message} ${value.cause}` : JSON.stringify(value))).join();
    expect(logged, '오류의 이유가 로그에 없다').toContain('고장');
    for (const secret of [editKey, createRequestId, '비밀이름']) expect(logged, '로그를 보는 사람이 유저의 키나 내용을 알게 된다').not.toContain(secret);
  });

  test('154: 너무 크거나 JSON이 아닌 요청을 거절한다', async () => {
    const editKey = await createTimer();
    const before = await savedData();
    const sized = (size: number) => JSON.stringify({ characters: [], x: '' }).replace('""', `"${'a'.repeat(size - 24)}"`);
    expect(sized(NORMAL_SIZE)).toHaveLength(NORMAL_SIZE);

    const biggest = await send('POST /timer/import', { editKey, rawBody: sized(IMPORT_SIZE) });

    expect(biggest.status).toBe(200);

    for (const [route, rawBody] of [
      ['POST /timer/import', sized(IMPORT_SIZE + 1)],
      ['POST /timer/record', sized(NORMAL_SIZE + 1)],
      ['POST /timer/record', '{'],
      ['POST /timer/record', ''],
      ['POST /timer/record', 'null'],
      ['POST /timer/record', '[]'],
    ] as const) {
      const answer = await send(route, { editKey, rawBody });
      expect(answer, `${route} ${rawBody.slice(0, 20)}`).toMatchObject({ code: 'invalid_input', field: 'body' });
    }

    // 크기가 딱 맞으면 다음 검사로 넘어간다.
    const exact = await send('POST /timer/record', { editKey, rawBody: sized(NORMAL_SIZE) });

    const after = await savedData();

    expect(exact.field).toBe('characterId');
    expect(after).toEqual(before);
  });

  test('우리 사이트에서 온 브라우저 요청만 처리한다', async () => {
    const siteOrigin = new URL(env.SITE_URL).origin;
    const body = { createRequestId: crypto.randomUUID() };

    const fromOtherSite = await send('POST /timer/new', { body, headers: { Origin: 'https://evil.example' } });

    const { timers } = await savedData();

    expect(fromOtherSite.status).toBe(403);
    expect(timers).toEqual([]);

    const asked = await send('OPTIONS /timer/new', { headers: { Origin: siteOrigin } });

    expect(asked.status).toBe(204);
    const allowed = asked.headers.get('Access-Control-Allow-Headers');
    for (const header of ['X-Edit-Key', 'Authorization', 'X-Event-Revision', 'X-Todo-Revision']) expect(allowed, `${header}를 보낼 수 없다`).toContain(header);
    expect(allowed, '브라우저가 저장 요청을 보내지 않는다: 모든 유저가 저장할 수 없다').toContain('Content-Type');

    const answer = await send('POST /timer/new', { body, headers: { Origin: siteOrigin } });
    const rejected = await send('POST /timer/record', { headers: { Origin: siteOrigin } });

    expect(rejected.code).toBeDefined();
    for (const { headers } of [asked, answer, rejected]) {
      expect(headers.get('Access-Control-Allow-Origin'), '사이트가 응답을 읽지 못한다: 거절된 이유를 유저에게 알릴 수 없다').toBe(siteOrigin);
    }
  });
});

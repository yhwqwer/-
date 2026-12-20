// 타이머를 바꾸는 SQL은 모두 여기를 거쳐 실행한다. 다른 파일에서 save를 직접 부르지 않는다.

import { save, saveNew, sql, type Statements } from '../common/database';
import type { NewRequester, SaveRequester } from '../common/requester';

export function changeTimer<Rows extends object[]>(env: Env, requester: SaveRequester, statements: Statements<Rows>) {
  return save<Rows>(env, requester, statements);
}

// 같은 createRequestId로 이미 만든 타이머가 있으면 그 타이머의 수정 키를 준다 (3.2).
// 그 타이머가 계정으로 옮겨져 수정 키가 없으면 null을 준다.
export async function createTimer(env: Env, requester: NewRequester, createRequestId: string, now: number) {
  const [, [timer]] = await saveNew<[object, { editKey: string | null }]>(env, requester, [
    sql`
      INSERT INTO timers (edit_key, create_request_id, created_at)
      VALUES (${crypto.randomUUID()}, ${createRequestId}, ${now})
      ON CONFLICT (create_request_id) DO NOTHING`,
    sql`SELECT edit_key AS editKey FROM timers WHERE create_request_id = ${createRequestId}`,
  ]);
  return timer?.editKey ?? null;
}

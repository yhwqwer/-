// 타이머를 바꾸는 SQL은 모두 여기를 거쳐 실행한다. 다른 파일에서 save를 직접 부르지 않는다.
//
// 지금 쓰는 D1은 저장을 하나씩 처리해서 잠그지 않는다. 저장을 동시에 처리하는 DB로 옮기면 여기서 statements보다 먼저
// 계정 → 계정의 타이머 → 비로그인 타이머 순서로 행을 잠근다. 그러지 않으면 캐릭터가 최대 개수를 넘거나, 합치는 사이에 추가한 캐릭터가 사라진다.
// 그래서 각 함수는 어느 계정과 타이머를 바꾸는지 받는다. 이름이 _로 시작하는 값은 그때 쓴다.

import { save, saveNew, saveViewer, sql, type Statements } from '../common/database';
import type { AccountRequester, NewRequester, SaveRequester, ViewerChange } from '../common/requester';
import type { NewTimer } from './input';

// 요청한 사람의 계정이나 타이머 하나를 바꾼다.
export function changeTimer<Rows extends object[]>(env: Env, requester: SaveRequester, statements: Statements<Rows>) {
  return save<Rows>(env, requester, statements);
}

// 요청한 사람의 타이머와 비로그인 타이머를 함께 바꾼다.
export function changeBothTimers<Rows extends object[]>(env: Env, requester: AccountRequester, _guestEditKey: string, statements: Statements<Rows>) {
  return save<Rows>(env, requester, statements);
}

// 공유받은 사람의 읽기 권한을 바꾼다. 타이머는 바꾸지 않는다.
// 저장을 동시에 처리하는 DB로 옮기면 초대 값으로 찾은 타이머를 공유 잠금(FOR SHARE)으로 잠근다. 공유 초기화와는 순서를 지키고,
// 같은 타이머에 들어오는 사람끼리는 서로 기다리지 않는다. 잠그지 않으면 초기화한 직후에 예전 초대 링크로 권한이 생길 수 있다.
export function changeReadPermission<Rows extends object[]>(env: Env, requester: ViewerChange, statements: Statements<Rows>) {
  return saveViewer<Rows>(env, requester, statements);
}

// 로그인하면서 계정을 만들고 타이머를 옮긴다. 디스코드에 누구인지 확인한 뒤에만 부른다.
export function changeTimerAtLogin<Rows extends object[]>(
  env: Env, requester: NewRequester, _discordId: string, _guestEditKey: string | null, statements: Statements<Rows>,
) {
  return saveNew<Rows>(env, requester, statements);
}

// 같은 createRequestId로 이미 만든 타이머가 있으면 그 타이머의 수정 키를 준다 (3.2).
// 그 타이머가 계정으로 옮겨져 수정 키가 없으면 null을 준다.
export async function createTimer(env: Env, requester: NewRequester, { createRequestId, indexedDbError }: NewTimer, now: number) {
  const [, [timer]] = await saveNew<[object, { editKey: string | null }]>(env, requester, [
    sql`
      INSERT INTO timers (edit_key, create_request_id, indexed_db_error, created_at)
      VALUES (${crypto.randomUUID()}, ${createRequestId}, ${indexedDbError}, ${now})
      ON CONFLICT (create_request_id) DO NOTHING`,
    sql`SELECT edit_key AS editKey FROM timers WHERE create_request_id = ${createRequestId}`,
  ]);
  return timer?.editKey ?? null;
}

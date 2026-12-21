// 문의 기록. 개수를 세고, 같은 문의로 이슈가 두 번 생기지 않게 한다 (Q-6, Q-7).
//
// 지금 쓰는 D1은 저장을 하나씩 처리해서 잠그지 않는다. 저장을 동시에 처리하는 DB로 옮기면 startInquiry에서 개수를 세기 전에
// 사이트 전체의 문의 개수를 지키는 행 하나(예: 날짜별 개수 행)를 잠근다. 그러지 않으면 동시에 온 문의가 함께 개수를 넘는다.

import { saveInquiry, saveScheduled, sql } from '../common/database';
import { Rejection } from '../common/rejection';
import type { AccountRequester, ScheduledRun } from '../common/requester';

const DAY = 24 * 60 * 60 * 1000;
export const ACCOUNT_DAILY_LIMIT = 3;
export const SITE_DAILY_LIMIT = 30;
export const KEEP_TIME = 7 * DAY; // 이보다 오래된 기록은 하루 한 번 지운다 (Q-11)

// 문의 기록을 새로 남겼으면 null을 준다. 같은 요청 ID로 이미 이슈를 만들었으면 그 주소를 준다.
export async function startInquiry(env: Env, requester: AccountRequester, requestId: string, now: number): Promise<string | null> {
  const { accountId, tokenVersion } = requester;
  const [inserted, [same], [login]] = await saveInquiry<[object, { isMine: number; issueUrl: string | null }, { isValid: number }]>(env, requester, [
    // 개수와 로그인을 같은 문장의 조건으로 확인한다.
    sql`
      INSERT INTO inquiries (request_id, account_id, created_at)
      SELECT ${requestId}, id, ${now} FROM accounts
      WHERE id = ${accountId} AND token_version = ${tokenVersion}
        AND (SELECT COUNT(*) FROM inquiries WHERE account_id = ${accountId} AND created_at > ${now - DAY}) < ${ACCOUNT_DAILY_LIMIT}
        AND (SELECT COUNT(*) FROM inquiries WHERE created_at > ${now - DAY}) < ${SITE_DAILY_LIMIT}
      ON CONFLICT (request_id) DO NOTHING
      RETURNING request_id`,
    sql`SELECT account_id = ${accountId} AS isMine, issue_url AS issueUrl FROM inquiries WHERE request_id = ${requestId}`,
    sql`SELECT COUNT(*) AS isValid FROM accounts WHERE id = ${accountId} AND token_version = ${tokenVersion}`,
  ]);
  if (inserted.length > 0) return null;
  if (same && !same.isMine) throw new Rejection('invalid_input', { field: 'requestId' });
  if (!login?.isValid) throw new Rejection('login_expired');
  if (!same) throw new Rejection('too_many_inquiries');
  // 이슈를 아직 만드는 중이거나, 만들었는지 확인하지 못했다.
  if (same.issueUrl === null) throw new Rejection('inquiry_pending');
  return same.issueUrl;
}

export async function finishInquiry(env: Env, requester: AccountRequester, requestId: string, issueUrl: string) {
  await saveInquiry<[object]>(env, requester, [
    sql`UPDATE inquiries SET issue_url = ${issueUrl} WHERE request_id = ${requestId} AND account_id = ${requester.accountId}`,
  ]);
}

// GitHub가 이슈를 만들지 않았다. 개수에서 빼고, 같은 요청 ID로 다시 보낼 수 있게 한다.
export async function cancelInquiry(env: Env, requester: AccountRequester, requestId: string) {
  await saveInquiry<[object]>(env, requester, [
    sql`DELETE FROM inquiries WHERE request_id = ${requestId} AND account_id = ${requester.accountId} AND issue_url IS NULL`,
  ]);
}

export async function deleteOldInquiries(env: Env, run: ScheduledRun, now: number) {
  await saveScheduled<[object]>(env, run, [sql`DELETE FROM inquiries WHERE created_at <= ${now - KEEP_TIME}`]);
}

// 요청한 사람의 계정과 타이머를 찾는 SQL 조각. 맞는 것이 없으면 NULL이라서, 이것을 조건으로 쓴 저장은 아무것도 바꾸지 않는다.

import { sql, type Sql } from '../common/database';
import { Rejection } from '../common/rejection';
import type { Login } from '../common/login-token';
import type { ReadRequester, SaveRequester } from '../common/requester';

export type Owner = { account: Sql; timer: Sql };

export const timerOfAccount = (account: Sql) => sql`(SELECT id FROM timers WHERE account_id = ${account})`;
export const timerOfEditKey = (editKey: string | null) => sql`(SELECT id FROM timers WHERE edit_key = ${editKey})`;

// 모든 기기에서 로그아웃하면 토큰 버전이 달라진다 (L-6).
export const accountOf = ({ accountId, tokenVersion }: Login) => sql`(SELECT id FROM accounts WHERE id = ${accountId} AND token_version = ${tokenVersion})`;

export function ownerOf(requester: ReadRequester | SaveRequester): Owner {
  if (requester.kind === 'guest') return { account: sql`NULL`, timer: timerOfEditKey(requester.editKey) };
  const account = accountOf(requester);
  return { account, timer: timerOfAccount(account) };
}

// 계정이나 타이머를 찾지 못했을 때의 거절
export const notOwner = (requester: ReadRequester | SaveRequester) =>
  new Rejection(requester.kind === 'account' ? 'login_expired' : 'no_permission');

// 로그인했지만 타이머가 없는 계정이면 만든다. 비로그인이면 아무것도 하지 않는다.
export const createAccountTimer = ({ account }: Owner, now: number) => sql`
  INSERT INTO timers (account_id, created_at)
  SELECT id, ${now} FROM accounts WHERE id = ${account}
  ON CONFLICT (account_id) DO NOTHING`;

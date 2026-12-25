// 계정을 만들고 지운다. 타이머와 기록은 timer/가 준 SQL로 함께 바꾼다.

import { MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { sql } from '../common/database';
import type { Login } from '../common/login-token';
import { Rejection } from '../common/rejection';
import type { AccountRequester, NewRequester } from '../common/requester';
import { changeBothTimers, changeTimer, changeTimerAtLogin } from '../timer/change-timer';
import { moveReadPermissions } from '../share/shared-sql';
import { deleteGuestTimer, guestCharacterCount, moveToAccount } from '../timer/move-to-account';
import { notOwner, ownerOf, timerOfAccount } from '../timer/owner';
import { ownTimerStatements, toOwnTimerContent, type OwnTimerRows } from '../timer/sql';
import type { DiscordUser } from './discord';

type Count = { characterCount: number };

// 계정이 없으면 만들고, 이 브라우저의 타이머와 읽기 권한을 계정으로 옮긴다. 양쪽에 모두 캐릭터가 있으면 옮기지 않고 합칠지 묻게 한다 (U-2).
export async function logIn(env: Env, requester: NewRequester, user: DiscordUser, { editKey, guestKey }: { editKey: string | null; guestKey: string | null }, now: number) {
  const account = sql`(SELECT id FROM accounts WHERE discord_id = ${user.id})`;
  const [[login], , , , , , , [left], ...timer] = await changeTimerAtLogin<[Login, object, object, object, object, object, object, Count, ...OwnTimerRows]>(env, requester, user.id, editKey, [
    sql`
      INSERT INTO accounts (id, discord_id, discord_name, avatar_url, created_at)
      VALUES (${crypto.randomUUID()}, ${user.id}, ${user.name}, ${user.avatarUrl}, ${now})
      ON CONFLICT (discord_id) DO UPDATE SET discord_name = excluded.discord_name, avatar_url = excluded.avatar_url
      RETURNING id AS accountId, token_version AS tokenVersion`,
    ...moveToAccount(account, editKey, 'one_side_empty'),
    ...moveReadPermissions(account, guestKey),
    guestCharacterCount(editKey),
    ...ownTimerStatements({ account, timer: timerOfAccount(account) }),
  ]);
  if (!login || !left) throw new Error('로그인했는데 계정이 없다');
  return { login, ...toOwnTimerContent(timer), askMerge: left.characterCount > 0 ? left : null };
}

// 이 브라우저의 캐릭터를 계정의 캐릭터 뒤에 더한다 (5.3). 이미 합쳤으면 계정의 타이머를 그대로 준다.
export async function mergeGuestTimer(env: Env, requester: AccountRequester, editKey: string) {
  const owner = ownerOf(requester);
  const [, , , , [left], ...timer] = await changeBothTimers<[object, object, object, object, Count, ...OwnTimerRows]>(env, requester, editKey, [
    ...moveToAccount(owner.account, editKey, 'within_limit'),
    guestCharacterCount(editKey),
    ...ownTimerStatements(owner),
  ]);
  const content = toOwnTimerContent(timer);
  if (!content.account) throw notOwner(requester);
  // 남았으면 합치지 않은 것이다.
  if (left && left.characterCount > 0) {
    const total = (content.timer?.characters.length ?? 0) + left.characterCount;
    throw new Rejection('too_many_characters', { deleteCount: total - MAX_CHARACTERS });
  }
  return content;
}

export async function dropGuestTimer(env: Env, requester: AccountRequester, editKey: string) {
  const owner = ownerOf(requester);
  const [, ...timer] = await changeBothTimers<[object, ...OwnTimerRows]>(env, requester, editKey, [
    deleteGuestTimer(owner.account, editKey),
    ...ownTimerStatements(owner),
  ]);
  const content = toOwnTimerContent(timer);
  if (!content.account) throw notOwner(requester);
  return content;
}

// 토큰 버전을 올려 지금까지 발급한 토큰을 모두 끊는다 (L-7).
export async function logOutEverywhere(env: Env, requester: AccountRequester) {
  const [changed] = await changeTimer<[object]>(env, requester, [
    sql`UPDATE accounts SET token_version = token_version + 1 WHERE id = ${ownerOf(requester).account} RETURNING id`,
  ]);
  if (changed.length === 0) throw notOwner(requester);
}

// 타이머, 기록, 공유 권한이 함께 지워진다 (U-5).
export async function deleteAccount(env: Env, requester: AccountRequester) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`DELETE FROM accounts WHERE id = ${ownerOf(requester).account} RETURNING id`,
  ]);
  if (deleted.length === 0) throw notOwner(requester);
}

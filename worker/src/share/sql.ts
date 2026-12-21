// 공유하는 쪽. 초대 링크와 타이머 이름을 만들고 바꾼다. 로그인한 사람만 할 수 있다 (G-14).

import { sql, type Sql } from '../common/database';
import type { AccountRequester } from '../common/requester';
import { changeTimer } from '../timer/change-timer';
import { createAccountTimer, notOwner, ownerOf } from '../timer/owner';
import { createFirstCharacter } from '../timer/sql';
import { makeShareCode } from './share-code';

type Share = { name: string; inviteCode: string; viewerCount: number };

// 공유 화면에 보여줄 내용. 처음이면 초대 링크를 만들고, 캐릭터가 없으면 첫 캐릭터도 만든다 (S-1).
export const openShare = (env: Env, requester: AccountRequester, now: number) =>
  changeShare(env, requester, now, createFirstCharacter);

export const renameTimer = (env: Env, requester: AccountRequester, name: string, now: number) =>
  changeShare(env, requester, now, (timer) => sql`UPDATE timers SET share_name = ${name} WHERE id = ${timer}`);

// 예전 초대 링크만 막는다. 이미 들어온 사람의 권한은 그대로다 (S-3).
export const makeNewInvite = (env: Env, requester: AccountRequester, now: number) =>
  changeShare(env, requester, now, (timer) => sql`UPDATE timers SET invite_code = ${makeShareCode()} WHERE id = ${timer}`);

// 타이머 주소, 초대 링크, 이미 준 권한을 모두 막는다 (S-4).
export const resetShare = (env: Env, requester: AccountRequester, now: number) =>
  changeShare(
    env, requester, now,
    (timer) => sql`UPDATE timers SET share_address = ${makeShareCode()}, invite_code = ${makeShareCode()} WHERE id = ${timer}`,
    (timer) => sql`DELETE FROM read_permissions WHERE timer_id = ${timer}`,
  );

// 아직 공유하지 않은 타이머면 먼저 공유한 상태로 만든다. 그래서 어느 요청이 먼저 와도 된다.
async function changeShare(env: Env, requester: AccountRequester, now: number, ...changes: ((timer: Sql) => Sql)[]) {
  const owner = ownerOf(requester);
  const results = await changeTimer<object[]>(env, requester, [
    createAccountTimer(owner, now),
    // 이름은 처음 공유할 때만 정한다. 그 뒤에 닉네임을 바꿔도 그대로다 (S-15).
    sql`
      UPDATE timers
      SET share_address = ${makeShareCode()},
        invite_code = ${makeShareCode()},
        share_name = COALESCE(
          (SELECT nickname || '의 타이머' FROM characters WHERE timer_id = timers.id ORDER BY sort_order, id LIMIT 1),
          '보스 타이머'
        )
      WHERE id = ${owner.timer} AND share_address IS NULL`,
    ...changes.map((change) => change(owner.timer)),
    sql`
      SELECT share_name AS name, invite_code AS inviteCode,
        (SELECT COUNT(*) FROM read_permissions WHERE timer_id = timers.id) AS viewerCount
      FROM timers
      WHERE id = ${owner.timer}`,
  ]);
  const [share] = results.at(-1) as Share[];
  if (!share) throw notOwner(requester);
  const { inviteCode, ...content } = share;
  return { ...content, inviteUrl: new URL(`invite/?code=${inviteCode}`, env.SITE_URL).href };
}

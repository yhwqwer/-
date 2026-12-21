// 공유하는 쪽. 캐릭터마다 초대 링크를 만들고 바꾼다 (S-1). 로그인한 사람만 할 수 있다 (G-14).

import { sql, type Sql } from '../common/database';
import type { AccountRequester } from '../common/requester';
import { changeTimer } from '../timer/change-timer';
import { createAccountTimer, ownerOf } from '../timer/owner';
import { createFirstCharacter, findWhyNotSaved, unknownReason } from '../timer/sql';
import { makeShareCode } from './share-code';

type Share = { characterId: number; name: string; inviteCode: string; viewerCount: number };

// characterId가 null이면 첫 캐릭터다. 캐릭터가 없으면 첫 캐릭터를 만들어 공유한다 (S-1).
export const openShare = (env: Env, requester: AccountRequester, characterId: number | null, now: number) =>
  changeShare(env, requester, characterId, now);

// 예전 초대 링크만 막는다. 이미 들어온 사람의 권한은 그대로다 (S-3).
export const makeNewInvite = (env: Env, requester: AccountRequester, characterId: number | null, now: number) =>
  changeShare(env, requester, characterId, now, (character) => sql`UPDATE characters SET invite_code = ${makeShareCode()} WHERE id = ${character}`);

// 그 캐릭터의 타이머 주소, 초대 링크, 이미 준 권한을 모두 막는다. 다른 캐릭터의 공유는 그대로다 (S-4).
export const resetShare = (env: Env, requester: AccountRequester, characterId: number | null, now: number) =>
  changeShare(
    env, requester, characterId, now,
    (character) => sql`UPDATE characters SET share_address = ${makeShareCode()}, invite_code = ${makeShareCode()} WHERE id = ${character}`,
    (character) => sql`DELETE FROM read_permissions WHERE character_id = ${character}`,
  );

// 아직 공유하지 않은 캐릭터면 먼저 공유한 상태로 만든다. 그래서 어느 요청이 먼저 와도 된다.
// 내 타이머의 캐릭터만 고른다. 남의 캐릭터나 비로그인 타이머의 캐릭터는 NULL이라 아무것도 바뀌지 않는다.
async function changeShare(env: Env, requester: AccountRequester, characterId: number | null, now: number, ...changes: ((character: Sql) => Sql)[]) {
  const owner = ownerOf(requester);
  const character = characterId === null
    ? sql`(SELECT id FROM characters WHERE timer_id = ${owner.timer} ORDER BY sort_order, id LIMIT 1)`
    : sql`(SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${owner.timer})`;
  const results = await changeTimer<object[]>(env, requester, [
    createAccountTimer(owner, now),
    ...(characterId === null ? [createFirstCharacter(owner.timer)] : []),
    sql`
      UPDATE characters SET share_address = ${makeShareCode()}, invite_code = ${makeShareCode()}
      WHERE id = ${character} AND share_address IS NULL`,
    ...changes.map((change) => change(character)),
    sql`
      SELECT id AS characterId, nickname AS name, invite_code AS inviteCode,
        (SELECT COUNT(*) FROM read_permissions WHERE character_id = characters.id) AS viewerCount
      FROM characters
      WHERE id = ${character}`,
  ]);
  const [share] = results.at(-1) as Share[];
  if (!share) {
    await findWhyNotSaved(env, requester, characterId === null ? {} : { characterId });
    throw unknownReason();
  }
  const { inviteCode, ...content } = share;
  return { ...content, inviteUrl: new URL(`invite/?code=${inviteCode}`, env.SITE_URL).href };
}

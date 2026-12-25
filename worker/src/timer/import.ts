// 브라우저에 있던 기존 기록을 서버로 옮긴다 (G-11). 보낸 캐릭터가 하나라도 이미 있으면 전에 옮긴 것으로 보고 아무것도 바꾸지 않는다.
// 그러지 않으면 옮긴 뒤에 초기화한 기록이나 지운 캐릭터가 되살아난다.

import { MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { sql } from '../common/database';
import { legacyPetBosses, legacyPetSlots } from '../item/sql';
import { Rejection } from '../common/rejection';
import type { SaveRequester } from '../common/requester';
import { changeTimer } from './change-timer';
import type { ImportedCharacter } from './input';
import { createAccountTimer, notOwner, ownerOf } from './owner';
import { isOwner, ownTimerStatements, toOwnTimerContent, type OwnTimerRows } from './sql';

export async function importCharacters(env: Env, requester: SaveRequester, characters: ImportedCharacter[], now: number) {
  const json = JSON.stringify(characters);
  const owner = ownerOf(requester);

  const [, , , , [sent], ...timer] = await changeTimer<[object, object, object, object, { savedCount: number }, ...OwnTimerRows]>(env, requester, [
    createAccountTimer(owner, now),
    // 넣은 뒤 최대 개수를 넘으면 하나도 넣지 않는다.
    sql`
      INSERT INTO characters (timer_id, create_request_id, nickname, sort_order)
      SELECT t.id, sent.value ->> 'createRequestId', sent.value ->> 'nickname',
        (SELECT COALESCE(MAX(sort_order), 0) FROM characters WHERE timer_id = t.id) + sent.key + 1
      FROM timers t, json_each(${json}) sent
      WHERE t.id = ${owner.timer}
        AND (SELECT COUNT(*) FROM characters WHERE timer_id = t.id) + ${characters.length} <= ${MAX_CHARACTERS}
        AND NOT EXISTS (
          SELECT 1 FROM json_each(${json}) other
          JOIN characters c ON c.create_request_id = other.value ->> 'createRequestId'
        )`,
    // changes()는 바로 앞 문장이 넣은 캐릭터 수다. 이번에 캐릭터를 넣었을 때만 기록도 넣는다.
    // 예전 사이트의 기록은 보스마다 하나라서 첫 번째 입장 기록으로 넣는다 (B-7).
    // 예전 펫 카드의 기록도 넣어 두고, 다음 문장에서 펫 칸의 자리로 옮긴다 (I-22). 예전 펫 카드는 사용하지 않는 보스라 불러올 때 빠진다.
    sql`
      INSERT INTO boss_records (character_id, boss_id, entry_no, cleared_at)
      SELECT c.id, b.id, 1, record.value
      FROM json_each(${json}) sent
      JOIN characters c ON c.timer_id = ${owner.timer} AND c.create_request_id = sent.value ->> 'createRequestId'
      JOIN json_each(sent.value, '$.records') record
      JOIN bosses b ON b.id = record.key AND (b.is_active = 1 OR b.id IN ${legacyPetBosses})
      WHERE changes() > 0`,
    // 바로 앞 문장이 기록을 넣었을 때만 옮긴다. 기록이 없던 캐릭터는 옮길 펫 기록도 없다.
    sql`
      INSERT INTO item_slots (character_id, item_id, slot_no, option_id, used_at)
      SELECT characterId, itemId, slotNo, optionId, usedAt FROM (${legacyPetSlots(sql`
        SELECT r.* FROM json_each(${json}) sent
        JOIN characters c ON c.timer_id = ${owner.timer} AND c.create_request_id = sent.value ->> 'createRequestId'
        JOIN boss_records r ON r.character_id = c.id`)})
      WHERE changes() > 0`,
    sql`
      SELECT COUNT(*) AS savedCount FROM json_each(${json}) sent
      JOIN characters c ON c.timer_id = ${owner.timer} AND c.create_request_id = sent.value ->> 'createRequestId'`,
    ...ownTimerStatements(owner),
  ]);

  const content = toOwnTimerContent(timer);
  if (!isOwner(requester, content)) throw notOwner(requester);
  if (characters.length > 0 && !sent?.savedCount) throw new Rejection('invalid_input', { field: 'characters' });
  return content;
}

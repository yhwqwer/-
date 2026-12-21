// 아이템 칸 자리의 사용 기록과 펫 이름을 저장한다 (docs/기간제-아이템). 주인인지, 캐릭터가 내 것인지는 저장하는 SQL의 조건으로 함께 확인한다.

import { read, sql } from '../common/database';
import { Rejection } from '../common/rejection';
import type { SaveRequester } from '../common/requester';
import { itemAccepts, itemNameAccepts } from '../item/sql';
import { changeTimer } from './change-timer';
import { notOwner, ownerOf } from './owner';

type Slot = { itemId: string; slotNo: number };
type SavedUse = { characterId: number; itemId: string; slotNo: number; optionId: string; usedAt: number };

const myCharacter = (requester: SaveRequester, characterId: number) =>
  sql`(SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer})`;

// 같은 자리에 다시 쓰면 덮어쓴다. 이름은 건드리지 않는다 (I-10). 같은 요청이 두 번 와도 결과가 같다 (3.2).
export async function useItem(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo }: Slot, optionId: string, usedAt: number, now: number) {
  const [[saved]] = await changeTimer<[SavedUse]>(env, requester, [
    sql`
      INSERT INTO item_slots (character_id, item_id, slot_no, option_id, used_at)
      SELECT id, ${itemId}, ${slotNo}, ${optionId}, ${usedAt} FROM characters
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer} AND ${itemAccepts(itemId, slotNo, optionId, usedAt, now)}
      ON CONFLICT (character_id, item_id, slot_no) DO UPDATE SET option_id = excluded.option_id, used_at = excluded.used_at
      RETURNING character_id AS characterId, item_id AS itemId, slot_no AS slotNo, option_id AS optionId, used_at AS usedAt`,
  ]);
  if (saved) return saved;

  const { durationMinutes } = await findWhyNotSaved(env, requester, characterId, { itemId, slotNo, optionId });
  throw usedAt + durationMinutes * 60_000 <= now ? new Rejection('invalid_input', { field: 'usedAt' }) : unknownReason();
}

// 기록만 지우고 이름은 남긴다. 이름도 없으면 행을 지운다 (I-10). 기록이 없거나 사용하지 않는 칸이어도 성공이다 (3.3).
export async function resetItem(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo }: Slot) {
  const mine = myCharacter(requester, characterId);
  const [deleted, cleared] = await changeTimer<[object, object]>(env, requester, [
    sql`
      DELETE FROM item_slots
      WHERE character_id = ${mine} AND item_id = ${itemId} AND slot_no = ${slotNo} AND name IS NULL
      RETURNING character_id`,
    sql`
      UPDATE item_slots SET option_id = NULL, used_at = NULL
      WHERE character_id = ${mine} AND item_id = ${itemId} AND slot_no = ${slotNo}
      RETURNING character_id`,
  ]);
  if (deleted.length === 0 && cleared.length === 0) await findWhyNotSaved(env, requester, characterId, {});
}

// name이 null이면 이름을 지운다. 기록도 없으면 행을 지운다 (I-10). 이름을 붙일 수 있는 칸만 바꾼다 (I-9).
export async function nameItemSlot(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo }: Slot, name: string | null) {
  const saved = name === null ? await clearName(env, requester, characterId, { itemId, slotNo }) : await saveName(env, requester, characterId, { itemId, slotNo }, name);
  if (!saved) {
    await findWhyNotSaved(env, requester, characterId, { itemId, slotNo, named: true });
    // 지울 이름이 이미 없으면 성공이다 (3.3). 이름을 저장하지 못했는데 이유가 없으면 그 사이에 내용이 바뀐 것이다.
    if (name !== null) throw unknownReason();
  }
  return { characterId, itemId, slotNo, name };
}

async function saveName(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo }: Slot, name: string) {
  const [changed] = await changeTimer<[object]>(env, requester, [
    sql`
      INSERT INTO item_slots (character_id, item_id, slot_no, name)
      SELECT id, ${itemId}, ${slotNo}, ${name} FROM characters
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer} AND ${itemNameAccepts(itemId, slotNo)}
      ON CONFLICT (character_id, item_id, slot_no) DO UPDATE SET name = excluded.name
      RETURNING character_id`,
  ]);
  return changed.length > 0;
}

async function clearName(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo }: Slot) {
  const mine = myCharacter(requester, characterId);
  const [deleted, cleared] = await changeTimer<[object, object]>(env, requester, [
    sql`
      DELETE FROM item_slots
      WHERE character_id = ${mine} AND item_id = ${itemId} AND slot_no = ${slotNo} AND used_at IS NULL AND ${itemNameAccepts(itemId, slotNo)}
      RETURNING character_id`,
    sql`
      UPDATE item_slots SET name = NULL
      WHERE character_id = ${mine} AND item_id = ${itemId} AND slot_no = ${slotNo} AND ${itemNameAccepts(itemId, slotNo)}
      RETURNING character_id`,
  ]);
  return deleted.length > 0 || cleared.length > 0;
}

// ── 아이템 칸 가리기 (I-15) ──

type SavedHiddenItem = { characterId: number; itemId: string; hidden: boolean };

// 가린 칸만 행으로 둔다. 이미 그 상태면 바뀐 행이 없어도 성공이다 (H-9). 가린 보스와 같은 규칙이다.
// 사용하지 않는 칸은 가릴 수 없다. 다시 보이기는 그 칸이 빠졌어도 행을 지운다.
export async function saveHiddenItem(env: Env, requester: SaveRequester, characterId: number, itemId: string, hidden: boolean): Promise<SavedHiddenItem> {
  const [changed] = await changeTimer<[object]>(env, requester, [
    hidden
      ? sql`
        INSERT INTO hidden_items (character_id, item_id)
        SELECT id, ${itemId} FROM characters
        WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer} AND EXISTS (SELECT 1 FROM items WHERE id = ${itemId} AND is_active = 1)
        ON CONFLICT (character_id, item_id) DO NOTHING
        RETURNING character_id`
      : sql`
        DELETE FROM hidden_items
        WHERE item_id = ${itemId} AND character_id = ${myCharacter(requester, characterId)}
        RETURNING character_id`,
  ]);
  if (changed.length === 0) await findWhyNotSaved(env, requester, characterId, hidden ? { itemId } : {});
  return { characterId, itemId, hidden };
}

// ── 저장되지 않은 이유 ──

// 바뀐 행이 없을 때만 부른다. 주인이 아니거나 캐릭터, 칸, 선택지, 자리가 없으면 여기서 거절한다. 모두 있으면 그대로 돌아간다.
// named: 이름을 붙일 수 있는 칸이어야 하는지
type Wanted = { itemId?: string; slotNo?: number; optionId?: string; named?: boolean };
async function findWhyNotSaved(env: Env, requester: SaveRequester, characterId: number, { itemId, slotNo, optionId, named = false }: Wanted) {
  type Row = { isOwner: number; hasCharacter: number; slots: number | null; namedSlots: number | null; durationMinutes: number | null };
  const { account, timer } = ownerOf(requester);
  const [[row]] = await read<[Row]>(env, requester, [
    sql`
      SELECT
        ${requester.kind === 'account' ? account : timer} IS NOT NULL AS isOwner,
        EXISTS (SELECT 1 FROM characters WHERE id = ${characterId} AND timer_id = ${timer}) AS hasCharacter,
        (SELECT slots FROM items WHERE id = ${itemId ?? null} AND is_active = 1) AS slots,
        (SELECT named_slots FROM items WHERE id = ${itemId ?? null} AND is_active = 1) AS namedSlots,
        (SELECT duration_minutes FROM item_options WHERE item_id = ${itemId ?? null} AND id = ${optionId ?? null} AND is_active = 1) AS durationMinutes`,
  ]);
  if (!row?.isOwner) throw notOwner(requester);
  if (!row.hasCharacter) throw new Rejection('character_gone');
  if (itemId === undefined) return { durationMinutes: 0 };
  if (row.slots === null || (optionId !== undefined && row.durationMinutes === null)) throw new Rejection('item_gone');
  if (named && !row.namedSlots) throw new Rejection('invalid_input', { field: 'itemId' });
  if (slotNo !== undefined && slotNo > row.slots) throw new Rejection('invalid_input', { field: 'slotNo' });
  return { durationMinutes: row.durationMinutes ?? 0 };
}

// 저장을 시도한 뒤 이유를 찾는 사이에 내용이 바뀐 경우다. 사이트는 "확인 못 함"으로 보고 다시 보낸다.
const unknownReason = () => new Error('저장되지 않은 이유를 찾지 못했다');

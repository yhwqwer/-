// 아이템 칸 목록. 바꿀 때는 migrations/에 파일을 더한다. 규칙은 docs/기간제-아이템/expiring-items-requirements.md에 있다.

import { sql, type Sql } from '../common/database';

// 아이템 칸과 선택지를 한 문장으로 읽는다. 행 하나가 선택지 하나다.
export type ItemOptionRow = {
  itemId: string; itemName: string; slots: number; namedSlots: number; itemImage: string | null;
  optionId: string; optionName: string; durationMinutes: number; optionImage: string | null;
};
export type ItemOption = { id: string; name: string; durationMinutes: number; image: string | null };
export type Item = { id: string; name: string; slots: number; namedSlots: boolean; image: string | null; options: ItemOption[] };

// 사용 중인 칸의 사용 중인 선택지만 읽는다 (I-11). 선택지가 하나도 없는 칸은 쓸 수 없으므로 빠진다.
export const activeItemOptions = sql`
  SELECT i.id AS itemId, i.name AS itemName, i.slots, i.named_slots AS namedSlots, i.image AS itemImage,
    o.id AS optionId, o.name AS optionName, o.duration_minutes AS durationMinutes, o.image AS optionImage
  FROM items i
  JOIN item_options o ON o.item_id = i.id AND o.is_active = 1
  WHERE i.is_active = 1
  ORDER BY i.sort_order, i.id, o.sort_order, o.id`;

export function toItems(rows: ItemOptionRow[]): Item[] {
  const items = new Map<string, Item>();
  for (const row of rows) {
    let item = items.get(row.itemId);
    if (!item) {
      item = { id: row.itemId, name: row.itemName, slots: row.slots, namedSlots: row.namedSlots === 1, image: row.itemImage, options: [] };
      items.set(row.itemId, item);
    }
    item.options.push({ id: row.optionId, name: row.optionName, durationMinutes: row.durationMinutes, image: row.optionImage });
  }
  return [...items.values()];
}

// 사용 중인 칸의 자리이고, 사용 중인 선택지로 쓴 이 시각이 아직 끝나지 않았는지 (I-4)
export const itemAccepts = (itemId: string, slotNo: number, optionId: string, usedAt: number, now: number) => sql`
  EXISTS (
    SELECT 1 FROM items i
    JOIN item_options o ON o.item_id = i.id AND o.id = ${optionId} AND o.is_active = 1
    WHERE i.id = ${itemId} AND i.is_active = 1 AND ${slotNo} <= i.slots AND ${usedAt} + o.duration_minutes * 60000 > ${now}
  )`;

// 이름을 붙일 수 있는 사용 중인 칸의 자리인지 (I-9)
export const itemNameAccepts = (itemId: string, slotNo: number) => sql`
  EXISTS (SELECT 1 FROM items WHERE id = ${itemId} AND is_active = 1 AND named_slots = 1 AND ${slotNo} <= slots)`;

// 예전 펫 카드의 기록을 펫 칸의 자리로 바꾼다 (I-20, I-21). records는 boss_records에서 고른 행이다.
// 같은 번호에 둘 다 있으면 나중에 쓴 쪽, 시각까지 같으면 프리미엄이다. migrations/0008_expiring_items.sql과 같은 규칙이다.
export const legacyPetBosses = sql`('pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3')`;
export const legacyPetSlots = (records: Sql) => sql`
  SELECT character_id AS characterId, 'pet' AS itemId, slot_no AS slotNo, option_id AS optionId, cleared_at AS usedAt FROM (
    SELECT character_id, cleared_at,
      CAST(substr(boss_id, -1) AS INTEGER) AS slot_no,
      CASE WHEN boss_id LIKE 'premium%' THEN 'premium-water' ELSE 'water' END AS option_id,
      ROW_NUMBER() OVER (PARTITION BY character_id, substr(boss_id, -1) ORDER BY cleared_at DESC, boss_id DESC) AS latest
    FROM (${records})
    WHERE boss_id IN ${legacyPetBosses} AND entry_no = 1
  )
  WHERE latest = 1`;

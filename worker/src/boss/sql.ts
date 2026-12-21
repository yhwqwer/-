// 보스 목록. 바꿀 때는 migrations/에 파일을 더한다.

import { sql } from '../common/database';

// entrySlots: 입장 기록을 몇 개까지 두는지 (B-9). buttonText, timeLabel: 기록 버튼 문구와 시각 이름. null이면 사이트의 기본값 (B-11, B-12)
// image: 그림 이름. null이면 사이트가 이모지를 보여준다 (B-14, B-15)
export type Boss = { id: string; name: string; cooldownMinutes: number; entrySlots: number; buttonText: string | null; timeLabel: string | null; image: string | null };

export const activeBosses = sql`
  SELECT id, name, cooldown_minutes AS cooldownMinutes, entry_slots AS entrySlots, button_text AS buttonText, time_label AS timeLabel, image
  FROM bosses
  WHERE is_active = 1
  ORDER BY sort_order, id`;

// 목록에 있는 보스에 둘 수 있는 입장 기록이고, 이 시각의 쿨타임이 아직 끝나지 않았는지 (T-16, B-10)
export const bossAccepts = (bossId: string, entryNo: number, clearedAt: number, now: number) => sql`
  EXISTS (
    SELECT 1 FROM bosses
    WHERE id = ${bossId} AND is_active = 1 AND ${entryNo} <= entry_slots AND ${clearedAt} + cooldown_minutes * 60000 > ${now}
  )`;

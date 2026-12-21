// 보스 목록. 바꿀 때는 migrations/에 파일을 더한다.

import { sql } from '../common/database';

export type Boss = { id: string; name: string; cooldownMinutes: number };

export const activeBosses = sql`
  SELECT id, name, cooldown_minutes AS cooldownMinutes
  FROM bosses
  WHERE is_active = 1
  ORDER BY sort_order, id`;

// 목록에 있는 보스이고, 이 격파 시각의 쿨타임이 아직 끝나지 않았는지 (T-16)
export const bossAccepts = (bossId: string, clearedAt: number, now: number) => sql`
  EXISTS (
    SELECT 1 FROM bosses
    WHERE id = ${bossId} AND is_active = 1 AND ${clearedAt} + cooldown_minutes * 60000 > ${now}
  )`;

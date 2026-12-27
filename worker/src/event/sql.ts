// 이벤트 목록. 운영자가 DB에 직접 넣고 고친다 (docs/할-일/db-schema.md 5장).

import { sql } from '../common/database';

export type EventRow = { id: string; name: string; icon: string; dueAt: number; noticeUrl: string | null };

export const eventListRevision = sql`SELECT revision FROM event_list`;

// 순서는 사이트가 정한다 (D-2).
export const activeEvents = sql`SELECT id, name, icon, due_at AS dueAt, notice_url AS noticeUrl FROM events WHERE is_active = 1`;

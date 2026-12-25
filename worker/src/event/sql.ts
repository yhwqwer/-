// 이벤트 목록. 운영자가 DB에 직접 넣고 고친다 (docs/할-일/db-schema.md 5장).

import { sql, type Results, type Statements } from '../common/database';
import { showRevision } from '../common/revision';

type Event = { id: string; name: string; icon: string; dueAt: number };
export type EventRows = [{ revision: string }, Event];

// known: 사이트가 이미 가진 목록의 변경 번호. 같으면 목록을 읽지 않는다. CROSS JOIN은 번호부터 보게 한다.
export const eventStatements = (known: string | null): Statements<EventRows> => [
  sql`SELECT revision FROM event_list`,
  sql`
    SELECT e.id, e.name, e.icon, e.due_at AS dueAt
    FROM event_list l
    CROSS JOIN events e
    WHERE l.revision IS NOT ${known} AND e.is_active = 1`,
];

// list가 null이면 사이트가 가진 목록 그대로다. 순서는 사이트가 정한다 (D-2).
export function toEvents([[list], events]: Results<EventRows>, known: string | null) {
  if (!list) throw new Error('이벤트 목록의 변경 번호가 없다');
  return { revision: showRevision(list.revision), list: list.revision === known ? null : events };
}

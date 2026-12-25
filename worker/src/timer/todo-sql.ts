// 할 일 탭의 내용을 불러온다 (docs/할-일). 주인에게만 보낸다 (D-25).

import { sql, type Results, type Sql, type Statements } from '../common/database';
import { newRevision, showRevision } from '../common/revision';
import { eventStatements, toEvents, type EventRows } from '../event/sql';

// 사이트가 이미 가진 내용의 변경 번호. 없으면 null이고, 그 내용은 모두 보낸다.
export type KnownRevisions = { events: string | null; todos: string | null };
export const NOTHING_KNOWN: KnownRevisions = { events: null, todos: null };

type HiddenEventRow = { characterId: number; eventId: string };
export type TodoRows = [{ revision: string }, HiddenEventRow, ...EventRows];

// 변경 번호가 같으면 캐릭터와 가린 이벤트를 읽지 않는다. CROSS JOIN은 번호부터 보게 한다.
export const todoStatements = (timer: Sql, known: KnownRevisions): Statements<TodoRows> => [
  sql`SELECT COALESCE(todo_revision, '') AS revision FROM timers WHERE id = ${timer}`,
  sql`
    SELECT h.character_id AS characterId, h.event_id AS eventId
    FROM timers t
    CROSS JOIN characters c ON c.timer_id = t.id
    CROSS JOIN hidden_events h ON h.character_id = c.id
    WHERE t.id = ${timer} AND COALESCE(t.todo_revision, '') IS NOT ${known.todos}`,
  ...eventStatements(known.events),
];

// byCharacter가 null이면 사이트가 가진 내용 그대로다. 아직 타이머가 없으면 todos가 null이다.
export function toTodoContent([[timer], hiddenEvents, ...events]: Results<TodoRows>, known: KnownRevisions) {
  return {
    events: toEvents(events, known.events),
    todos: timer ? { revision: showRevision(timer.revision), byCharacter: timer.revision === known.todos ? null : byCharacter(hiddenEvents) } : null,
  };
}

// 캐릭터 id → 그 캐릭터의 할 일. 아무것도 없는 캐릭터는 빠진다.
// 가린 이벤트는 사용 중인 이벤트로 거르지 않는다. 사이트가 목록에 없는 이벤트를 무시한다.
function byCharacter(rows: HiddenEventRow[]) {
  const todos: Record<number, { hiddenEvents: string[] }> = {};
  for (const { characterId, eventId } of rows) (todos[characterId] ??= { hiddenEvents: [] }).hiddenEvents.push(eventId);
  return todos;
}

// 할 일이 바뀌면 같은 트랜잭션에서 바로 다음 문장으로 실행한다. changes()는 바로 앞 문장이 바꾼 행의 수다.
export const changeTodoRevision = (timer: Sql) => sql`
  UPDATE timers SET todo_revision = ${newRevision} WHERE id = ${timer} AND changes() > 0`;

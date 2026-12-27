// 할 일 탭의 내용을 불러온다 (docs/할-일). 주인에게만 보낸다 (D-25).

import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import type { ReadRequester } from '../common/requester';
import { newRevision, showRevision } from '../common/revision';
import { activeEvents, eventListRevision, type EventRow } from '../event/sql';

// 사이트가 이미 가진 내용의 변경 번호. 없으면 null이고, 그 내용은 모두 보낸다.
export type KnownRevisions = { events: string | null; todos: string | null };

type HiddenEventRow = { characterId: number; eventId: string };

// 지금의 변경 번호: 내 할 일, 이벤트 목록
export type RevisionRows = [{ revision: string }, { revision: string }];
export const revisionStatements = (timer: Sql): Statements<RevisionRows> => [
  sql`SELECT COALESCE(todo_revision, '') AS revision FROM timers WHERE id = ${timer}`,
  eventListRevision,
];

// 변경 번호로 나누는 내용: 가린 이벤트, 이벤트 목록
export type TodoRows = [HiddenEventRow, EventRow];
export const todoStatements = (timer: Sql): Statements<TodoRows> => [
  // 가린 이벤트는 사용 중인 이벤트로 거르지 않는다. 사이트가 목록에 없는 이벤트를 무시한다.
  sql`
    SELECT h.character_id AS characterId, h.event_id AS eventId
    FROM characters c
    JOIN hidden_events h ON h.character_id = c.id
    WHERE c.timer_id = ${timer}`,
  activeEvents,
];

// 사이트가 가진 것과 변경 번호가 다른 내용만 읽는다. 같으면 읽지 않고 null을 준다.
// 번호를 먼저 읽고 부른다. 그 사이에 내용이 바뀌면 예전 번호와 함께 보내게 되어, 다음에 불러올 때 다시 받는다.
export async function readChangedTodos(env: Env, requester: ReadRequester, timer: Sql, [[todos], [events]]: Results<RevisionRows>, known: KnownRevisions) {
  const [hiddenEvents, eventList] = todoStatements(timer);
  const [hiddenEventRows, eventRows] = await Promise.all([
    !todos || todos.revision === known.todos ? null : read<[HiddenEventRow]>(env, requester, [hiddenEvents]),
    events?.revision === known.events ? null : read<[EventRow]>(env, requester, [eventList]),
  ]);
  return { hiddenEvents: hiddenEventRows && hiddenEventRows[0], events: eventRows && eventRows[0] };
}

// 내용이 null이면 사이트가 가진 그대로다. 아직 타이머가 없으면 todos가 null이다.
type TodoContent = { hiddenEvents: HiddenEventRow[] | null; events: EventRow[] | null };
export function toTodoContent([[timer], [list]]: Results<RevisionRows>, { hiddenEvents, events }: TodoContent) {
  if (!list) throw new Error('이벤트 목록의 변경 번호가 없다');
  return {
    events: { revision: showRevision(list.revision), list: events },
    todos: timer ? { revision: showRevision(timer.revision), byCharacter: hiddenEvents && byCharacter(hiddenEvents) } : null,
  };
}

// 캐릭터 id → 그 캐릭터의 할 일. 아무것도 없는 캐릭터는 빠진다.
function byCharacter(rows: HiddenEventRow[]) {
  const todos: Record<number, { hiddenEvents: string[] }> = {};
  for (const { characterId, eventId } of rows) (todos[characterId] ??= { hiddenEvents: [] }).hiddenEvents.push(eventId);
  return todos;
}

// 할 일이 바뀌면 같은 트랜잭션에서 바로 다음 문장으로 실행한다. changes()는 바로 앞 문장이 바꾼 행의 수다.
export const changeTodoRevision = (timer: Sql) => sql`
  UPDATE timers SET todo_revision = ${newRevision} WHERE id = ${timer} AND changes() > 0`;

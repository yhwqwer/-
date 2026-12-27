// 사본에 이미 있는 할 일을 서버에서 다시 받지 않는다 (docs/할-일/todo-design.md 3장).
//   events  { revision, list }          이벤트 목록
//   todos   { revision, byCharacter }   캐릭터 id → { hiddenEvents }
// 내용과 변경 번호는 언제나 함께 둔다. revision이 null이면 화면에는 쓰지만 다음에 모두 다시 받는다.

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasEvents = (events) => Array.isArray(events?.list);
const hasTodos = (todos) => isObject(todos?.byCharacter);

// 헤더에 넣을 수 없는 글자가 있으면 요청이 나가지 않는다. 깨진 사본 때문에 타이머를 열지 못하는 일을 막는다.
const usableRevision = (revision) => (typeof revision === 'string' && /^[\x21-\x7e]{1,100}$/.test(revision) ? revision : null);

// 예전 사이트가 적었거나 깨진 사본이면 할 일을 없는 것으로 본다.
export const cleanTodos = (copy) => ({ ...copy, events: hasEvents(copy.events) ? copy.events : null, todos: hasTodos(copy.todos) ? copy.todos : null });

// 서버에 보낼 변경 번호. 내용이 없으면 null이고, 서버가 모두 보낸다.
export const revisionsOf = ({ events, todos }) => ({
  events: hasEvents(events) ? usableRevision(events.revision) : null,
  todos: hasTodos(todos) ? usableRevision(todos.revision) : null,
});

// 서버가 그대로라고 답한 것(null)을 채운다. known: 그 요청에 변경 번호를 보낼 때 갖고 있던 내용
// 서버가 할 일을 보내지 않았으면 (아직 타이머가 없는 유저의 todos도 그렇다) null이다.
export const fillTodos = ({ events, timer }, known) => ({
  events: hasEvents(events) ? events : events ? known.events : null,
  todos: hasTodos(timer?.todos) ? timer.todos : timer?.todos ? known.todos : null,
});

// 변경 번호. 내용이 바뀌면 함께 바뀌는 무작위 값이다. 사이트가 가진 번호와 같으면 내용을 다시 보내지 않는다 (docs/할-일/todo-design.md 3장).

import { sql } from './database';

// 응답의 모양을 바꾸면 올린다. 그러면 예전 모양으로 적은 사본의 번호와 달라져 모두 다시 보낸다.
const FORMAT = '2:';

export const newRevision = sql`lower(hex(randomblob(16)))`;

// 사이트에 보내는 모양. 예: 2:9c41…
export const showRevision = (saved: string) => FORMAT + saved;

// 사이트가 보낸 번호에서 DB에 저장된 번호를 꺼낸다. 보내지 않았거나 모양이 예전 것이면 null이고, 무엇과도 같지 않다.
export const readRevision = (sent: string | null) => (sent?.startsWith(FORMAT) ? sent.slice(FORMAT.length) : null);

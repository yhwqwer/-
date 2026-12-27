// 비로그인 타이머를 계정의 타이머로 옮기는 SQL (5.1, 5.3). 실행은 account/에서 다른 SQL과 한 번에 한다.

import { MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { sql, type Sql, type Statements } from '../common/database';
import { timerOfAccount, timerOfEditKey } from './owner';
import { changeTodoRevision } from './todo-sql';

const characterCount = (timer: Sql) => sql`(SELECT COUNT(*) FROM characters WHERE timer_id = ${timer})`;

type When = 'one_side_empty' | 'within_limit';

// when: 계정에 이미 타이머가 있을 때 합쳐도 되는 조건.
// 로그인할 때는 한쪽에 캐릭터가 없을 때만 합치고, 유저가 합치기를 골랐으면 최대 개수를 넘지 않을 때 합친다.
export function moveToAccount(account: Sql, editKey: string | null, when: When): Statements<[object, object, object, object]> {
  const from = timerOfEditKey(editKey);
  const to = timerOfAccount(account);
  const canJoin = when === 'one_side_empty'
    ? sql`${characterCount(to)} = 0`
    : sql`${characterCount(to)} + ${characterCount(from)} <= ${MAX_CHARACTERS}`;
  return [
    // 계정에 타이머가 없으면 주인만 바꾼다. 수정 키는 무효가 된다 (U-3).
    sql`
      UPDATE timers SET account_id = ${account}, edit_key = NULL
      WHERE id = ${from} AND ${account} IS NOT NULL AND ${to} IS NULL`,
    // 계정에 타이머가 있으면 캐릭터를 그 뒤쪽으로 옮긴다. 기록은 캐릭터를 따라온다.
    sql`
      UPDATE characters
      SET timer_id = ${to},
        sort_order = sort_order + (SELECT COALESCE(MAX(sort_order), 0) FROM characters WHERE timer_id = ${to})
      WHERE timer_id = ${from} AND ${to} IS NOT NULL AND ${canJoin}`,
    // 가린 이벤트도 캐릭터를 따라온다. 계정을 쓰던 다른 기기가 새로 받게 한다.
    changeTodoRevision(to),
    // 옮길 것이 남지 않은 비로그인 타이머를 지운다.
    sql`
      DELETE FROM timers
      WHERE id = ${from} AND ${to} IS NOT NULL AND ${characterCount(from)} = 0`,
  ];
}

// 합치지 않기로 한 비로그인 타이머를 지운다. 캐릭터와 기록이 함께 지워진다.
export const deleteGuestTimer = (account: Sql, editKey: string) => sql`
  DELETE FROM timers WHERE id = ${timerOfEditKey(editKey)} AND ${account} IS NOT NULL`;

// 계정으로 옮기지 않고 남은 캐릭터 수
export const guestCharacterCount = (editKey: string | null) => sql`SELECT ${characterCount(timerOfEditKey(editKey))} AS characterCount`;

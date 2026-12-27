// 공유받는 쪽. 초대 링크로 캐릭터 하나의 읽기 권한을 얻고, 그 캐릭터를 불러온다 (S-1).

import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import { Rejection } from '../common/rejection';
import type { Viewer, ViewerChange } from '../common/requester';
import { changeReadPermission } from '../timer/change-timer';
import { accountOf, timerOfAccount } from '../timer/owner';
import { timerStatements, toTimerContent, type TimerRows } from '../timer/sql';

const characterOfAddress = (address: string) => sql`(SELECT id FROM characters WHERE share_address = ${address})`;
const characterOfInvite = (inviteCode: string) => sql`(SELECT id FROM characters WHERE invite_code = ${inviteCode})`;
const timerOfCharacter = (character: Sql) => sql`(SELECT timer_id FROM characters WHERE id = ${character})`;

// 로그인했으면 계정, 아니면 브라우저의 읽기 키 중 하나만 있고 나머지는 NULL이다. NULL과는 무엇도 같지 않다.
function columnsOf(viewer: Viewer | ViewerChange) {
  return viewer.kind === 'account' ? { account: accountOf(viewer), guestKey: null } : { account: sql`NULL`, guestKey: viewer.guestKey };
}
type Columns = ReturnType<typeof columnsOf>;

const isMine = ({ account, guestKey }: Columns) => sql`(read_permissions.account_id = ${account} OR read_permissions.guest_key = ${guestKey})`;

// ── 캐릭터 하나 ──

type StatusRow = { hasAccount: number; isOwner: number | null };
type ShareRow = { address: string; name: string };
type SharedRows = [StatusRow, ShareRow, ...TimerRows];

// 권한이 없으면 첫 문장 말고는 아무 행도 나오지 않는다.
// 이름은 그 캐릭터의 닉네임이다 (S-15).
function sharedStatements(columns: Columns, character: Sql): Statements<SharedRows> {
  const visible = sql`(SELECT character_id FROM read_permissions WHERE character_id = ${character} AND ${isMine(columns)})`;
  return [
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount, ${timerOfCharacter(character)} = ${timerOfAccount(columns.account)} AS isOwner`,
    sql`SELECT share_address AS address, nickname AS name FROM characters WHERE id = ${visible}`,
    ...timerStatements({ account: sql`NULL`, timer: timerOfCharacter(visible) }, visible),
  ];
}

// 주인의 디스코드 정보와 createRequestId는 넣지 않는다. 가린 보스는 공유받은 사람에게도 가린다 (H-11).
// 할 일은 읽지도 않는다 (docs/할-일 D-25).
function toSharedContent(viewer: Viewer | ViewerChange, [[status], [share], ...rows]: Results<SharedRows>, whyNot: 'no_permission' | 'invite_invalid') {
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
  if (status?.isOwner) return { mine: true }; // 사이트가 내 타이머를 연다 (S-14)
  if (!share) throw new Rejection(whyNot);
  const { bosses, items, timer } = toTimerContent(rows);
  const characters = timer?.characters.map(({ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems }) => ({ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems })) ?? [];
  return { ...share, bosses, items, timer: { characters } };
}

export async function loadSharedTimer(env: Env, viewer: Viewer, address: string) {
  const rows = await read<SharedRows>(env, viewer, sharedStatements(columnsOf(viewer), characterOfAddress(address)));
  return toSharedContent(viewer, rows, 'no_permission');
}

// 초대 링크를 가진 것이 곧 초대받은 것이다 (S-2). 다시 들어와도 권한은 하나다.
export async function joinTimer(env: Env, viewer: ViewerChange, inviteCode: string, now: number) {
  const columns = columnsOf(viewer);
  const { account, guestKey } = columns;
  const [, ...rows] = await changeReadPermission<[object, ...SharedRows]>(env, viewer, [
    sql`
      INSERT INTO read_permissions (character_id, account_id, guest_key, created_at)
      SELECT id, ${account}, ${guestKey}, ${now} FROM characters
      WHERE invite_code = ${inviteCode}
        AND (${account} IS NOT NULL OR ${guestKey} IS NOT NULL)
        AND timer_id IS NOT ${timerOfAccount(account)}
      ON CONFLICT DO NOTHING`,
    ...sharedStatements(columns, characterOfInvite(inviteCode)),
  ]);
  return toSharedContent(viewer, rows, 'invite_invalid');
}

// ── 목록 ──

export async function listSharedTimers(env: Env, viewer: Viewer) {
  const columns = columnsOf(viewer);
  const [[status], timers] = await read<[{ hasAccount: number }, ShareRow]>(env, viewer, [
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount`,
    sql`
      SELECT c.share_address AS address, c.nickname AS name
      FROM read_permissions
      JOIN characters c ON c.id = read_permissions.character_id
      WHERE ${isMine(columns)}
      ORDER BY read_permissions.created_at, c.id`,
  ]);
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
  return timers;
}

// 이미 지운 캐릭터면 성공이다.
export async function leaveTimer(env: Env, viewer: ViewerChange, address: string) {
  const columns = columnsOf(viewer);
  const [, [status]] = await changeReadPermission<[object, { hasAccount: number }]>(env, viewer, [
    sql`DELETE FROM read_permissions WHERE character_id = ${characterOfAddress(address)} AND ${isMine(columns)}`,
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount`,
  ]);
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
}

// ── 로그인 ──

// 이 브라우저가 받은 읽기 권한을 계정으로 옮긴다 (U-4). 계정에 이미 있는 것과 내 캐릭터에 대한 것은 지운다.
// 실행은 account/에서 다른 SQL과 한 번에 한다. 타이머를 계정으로 옮긴 뒤에 실행해야 한다.
export const moveReadPermissions = (account: Sql, guestKey: string | null): Statements<[object, object]> => [
  sql`
    UPDATE read_permissions SET account_id = ${account}, guest_key = NULL
    WHERE guest_key = ${guestKey}
      AND ${account} IS NOT NULL
      AND character_id NOT IN (SELECT id FROM characters WHERE timer_id = ${timerOfAccount(account)})
      AND character_id NOT IN (SELECT character_id FROM read_permissions WHERE account_id = ${account})`,
  sql`DELETE FROM read_permissions WHERE guest_key = ${guestKey} AND ${account} IS NOT NULL`,
];

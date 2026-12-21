// 공유받는 쪽. 초대 링크로 읽기 권한을 얻고, 권한이 있는 타이머를 불러온다.

import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import { Rejection } from '../common/rejection';
import type { Viewer, ViewerChange } from '../common/requester';
import { changeReadPermission } from '../timer/change-timer';
import { accountOf, timerOfAccount } from '../timer/owner';
import { timerStatements, toTimerContent, type TimerRows } from '../timer/sql';

const timerOfAddress = (address: string) => sql`(SELECT id FROM timers WHERE share_address = ${address})`;
const timerOfInvite = (inviteCode: string) => sql`(SELECT id FROM timers WHERE invite_code = ${inviteCode})`;

// 로그인했으면 계정, 아니면 브라우저의 읽기 키 중 하나만 있고 나머지는 NULL이다. NULL과는 무엇도 같지 않다.
function columnsOf(viewer: Viewer | ViewerChange) {
  return viewer.kind === 'account' ? { account: accountOf(viewer), guestKey: null } : { account: sql`NULL`, guestKey: viewer.guestKey };
}
type Columns = ReturnType<typeof columnsOf>;

const isMine = ({ account, guestKey }: Columns) => sql`(read_permissions.account_id = ${account} OR read_permissions.guest_key = ${guestKey})`;

// ── 타이머 하나 ──

type StatusRow = { hasAccount: number; isOwner: number | null };
type ShareRow = { address: string; name: string };
type SharedRows = [StatusRow, ShareRow, ...TimerRows];

// 권한이 없으면 첫 문장 말고는 아무 행도 나오지 않는다.
function sharedStatements(columns: Columns, timer: Sql): Statements<SharedRows> {
  const visible = sql`(SELECT timer_id FROM read_permissions WHERE timer_id = ${timer} AND ${isMine(columns)})`;
  return [
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount, ${timer} = ${timerOfAccount(columns.account)} AS isOwner`,
    sql`SELECT share_address AS address, share_name AS name FROM timers WHERE id = ${visible}`,
    ...timerStatements({ account: sql`NULL`, timer: visible }),
  ];
}

// 주인의 디스코드 정보와 createRequestId는 넣지 않는다. 가린 보스는 공유받은 사람에게도 가린다 (H-11).
function toSharedContent(viewer: Viewer | ViewerChange, [[status], [share], ...rows]: Results<SharedRows>, whyNot: 'no_permission' | 'invite_invalid') {
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
  if (status?.isOwner) return { mine: true }; // 사이트가 내 타이머를 연다 (S-14)
  if (!share) throw new Rejection(whyNot);
  const { bosses, items, timer } = toTimerContent(rows);
  const characters = timer?.characters.map(({ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems }) => ({ id, nickname, records, extraRecords, hiddenBosses, itemSlots, hiddenItems })) ?? [];
  return { ...share, bosses, items, timer: { characters } };
}

export async function loadSharedTimer(env: Env, viewer: Viewer, address: string) {
  const rows = await read<SharedRows>(env, viewer, sharedStatements(columnsOf(viewer), timerOfAddress(address)));
  return toSharedContent(viewer, rows, 'no_permission');
}

// 초대 링크를 가진 것이 곧 초대받은 것이다 (S-2). 다시 들어와도 권한은 하나다.
export async function joinTimer(env: Env, viewer: ViewerChange, inviteCode: string, now: number) {
  const columns = columnsOf(viewer);
  const { account, guestKey } = columns;
  const [, ...rows] = await changeReadPermission<[object, ...SharedRows]>(env, viewer, [
    sql`
      INSERT INTO read_permissions (timer_id, account_id, guest_key, created_at)
      SELECT id, ${account}, ${guestKey}, ${now} FROM timers
      WHERE invite_code = ${inviteCode}
        AND (${account} IS NOT NULL OR ${guestKey} IS NOT NULL)
        AND id IS NOT ${timerOfAccount(account)}
      ON CONFLICT DO NOTHING`,
    ...sharedStatements(columns, timerOfInvite(inviteCode)),
  ]);
  return toSharedContent(viewer, rows, 'invite_invalid');
}

// ── 목록 ──

export async function listSharedTimers(env: Env, viewer: Viewer) {
  const columns = columnsOf(viewer);
  const [[status], timers] = await read<[{ hasAccount: number }, ShareRow]>(env, viewer, [
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount`,
    sql`
      SELECT t.share_address AS address, t.share_name AS name
      FROM read_permissions
      JOIN timers t ON t.id = read_permissions.timer_id
      WHERE ${isMine(columns)}
      ORDER BY read_permissions.created_at, t.id`,
  ]);
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
  return timers;
}

// 이미 지운 타이머면 성공이다.
export async function leaveTimer(env: Env, viewer: ViewerChange, address: string) {
  const columns = columnsOf(viewer);
  const [, [status]] = await changeReadPermission<[object, { hasAccount: number }]>(env, viewer, [
    sql`DELETE FROM read_permissions WHERE timer_id = ${timerOfAddress(address)} AND ${isMine(columns)}`,
    sql`SELECT ${columns.account} IS NOT NULL AS hasAccount`,
  ]);
  if (viewer.kind === 'account' && !status?.hasAccount) throw new Rejection('login_expired');
}

// ── 로그인 ──

// 이 브라우저가 받은 읽기 권한을 계정으로 옮긴다 (U-4). 계정에 이미 있는 것과 내 타이머에 대한 것은 지운다.
// 실행은 account/에서 다른 SQL과 한 번에 한다. 타이머를 계정으로 옮긴 뒤에 실행해야 한다.
export const moveReadPermissions = (account: Sql, guestKey: string | null): Statements<[object, object]> => [
  sql`
    UPDATE read_permissions SET account_id = ${account}, guest_key = NULL
    WHERE guest_key = ${guestKey}
      AND ${account} IS NOT NULL
      AND timer_id IS NOT ${timerOfAccount(account)}
      AND timer_id NOT IN (SELECT timer_id FROM read_permissions WHERE account_id = ${account})`,
  sql`DELETE FROM read_permissions WHERE guest_key = ${guestKey} AND ${account} IS NOT NULL`,
];

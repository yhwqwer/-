// 내 타이머를 불러오고 저장한다. 주인인지, 캐릭터가 내 것인지는 저장하는 SQL의 조건으로 함께 확인한다.

import { FIRST_NICKNAME, MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { activeBosses, bossAccepts, type Boss } from '../boss/sql';
import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import { Rejection } from '../common/rejection';
import type { ReadRequester, SaveRequester } from '../common/requester';
import { changeTimer } from './change-timer';
import type { NewCharacter } from './input';
import { createAccountTimer, notOwner, ownerOf, type Owner } from './owner';

// ── 불러오기 ──

type AccountRow = { name: string; avatarUrl: string | null };
type CharacterRow = { id: number; createRequestId: string; nickname: string };
type RecordRow = { characterId: number; bossId: string; clearedAt: number };
export type TimerRows = [Boss, AccountRow, { id: number }, CharacterRow, RecordRow];

export const timerStatements = ({ account, timer }: Owner): Statements<TimerRows> => [
  activeBosses,
  sql`SELECT discord_name AS name, avatar_url AS avatarUrl FROM accounts WHERE id = ${account}`,
  sql`SELECT id FROM timers WHERE id = ${timer}`,
  sql`
    SELECT id, create_request_id AS createRequestId, nickname
    FROM characters
    WHERE timer_id = ${timer}
    ORDER BY sort_order, id`,
  sql`
    SELECT r.character_id AS characterId, r.boss_id AS bossId, r.cleared_at AS clearedAt
    FROM characters c
    JOIN boss_records r ON r.character_id = c.id
    JOIN bosses b ON b.id = r.boss_id AND b.is_active = 1
    WHERE c.timer_id = ${timer}`,
];

// 로그인하지 않았으면 account가, 아직 타이머가 없으면 timer가 null이다.
export function toTimerContent([bosses, [account], timers, characters, records]: Results<TimerRows>) {
  return {
    account: account ?? null,
    bosses,
    timer: timers.length === 0 ? null : {
      characters: characters.map((character) => ({
        ...character,
        records: Object.fromEntries(
          records.filter((record) => record.characterId === character.id).map((record) => [record.bossId, record.clearedAt]),
        ),
      })),
    },
  };
}

// 로그인이 풀렸거나 수정 키에 맞는 타이머가 없으면 주인이 아니다. 타이머가 아직 없는 계정은 주인이다.
export const isOwner = (requester: ReadRequester | SaveRequester, { account, timer }: ReturnType<typeof toTimerContent>) =>
  (requester.kind === 'account' ? account : timer) !== null;

export async function loadTimer(env: Env, requester: ReadRequester) {
  const content = toTimerContent(await read<TimerRows>(env, requester, timerStatements(ownerOf(requester))));
  const isNewcomer = requester.kind === 'guest' && requester.editKey === null;
  // 빈 타이머로 답하면 유저는 기록이 모두 사라진 줄 안다.
  if (!isNewcomer && !isOwner(requester, content)) throw notOwner(requester);
  return content;
}

// ── 보스 기록 ──

type SavedRecord = { characterId: number; clearedAt: number };

export async function saveRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string, clearedAt: number, now: number) {
  const [[saved]] = await changeTimer<[SavedRecord]>(env, requester, [
    sql`
      INSERT INTO boss_records (character_id, boss_id, cleared_at)
      SELECT id, ${bossId}, ${clearedAt} FROM characters
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer} AND ${bossAccepts(bossId, clearedAt, now)}
      ON CONFLICT (character_id, boss_id) DO UPDATE SET cleared_at = excluded.cleared_at
      RETURNING character_id AS characterId, cleared_at AS clearedAt`,
  ]);
  if (saved) return saved;

  const { cooldownMinutes } = await findWhyNotSaved(env, requester, { characterId, bossId });
  throw isCooldownOver(clearedAt, cooldownMinutes, now) ? new Rejection('invalid_input', { field: 'clearedAt' }) : unknownReason();
}

export async function resetRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`
      DELETE FROM boss_records
      WHERE boss_id = ${bossId}
        AND character_id = (SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer})
        AND EXISTS (SELECT 1 FROM bosses WHERE id = ${bossId} AND is_active = 1)
      RETURNING character_id`,
  ]);
  // 지울 기록이 이미 없으면 성공이다. 타이머, 캐릭터, 보스가 없을 때만 거절한다.
  if (deleted.length === 0) await findWhyNotSaved(env, requester, { characterId, bossId });
}

// ── 캐릭터 ──

type SavedCharacter = { characterId: number; nickname: string };

// 같은 createRequestId로 이미 만든 캐릭터가 있으면 새로 만들지 않고 이름만 보낸 값으로 바꾼다 (3.2).
export async function createCharacter(env: Env, requester: SaveRequester, { createRequestId, nickname }: NewCharacter, now: number) {
  const owner = ownerOf(requester);
  const [, [saved]] = await changeTimer<[object, SavedCharacter]>(env, requester, [
    createAccountTimer(owner, now),
    sql`
      INSERT INTO characters (timer_id, create_request_id, nickname, sort_order)
      SELECT t.id, ${createRequestId}, ${nickname},
        (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM characters WHERE timer_id = t.id)
      FROM timers t
      WHERE t.id = ${owner.timer}
        AND (
          (SELECT COUNT(*) FROM characters WHERE timer_id = t.id) < ${MAX_CHARACTERS}
          OR EXISTS (SELECT 1 FROM characters WHERE timer_id = t.id AND create_request_id = ${createRequestId})
        )
      ON CONFLICT (create_request_id) DO UPDATE SET nickname = excluded.nickname WHERE timer_id = excluded.timer_id
      RETURNING id AS characterId, nickname`,
  ]);
  if (saved) return saved;

  const { characterCount } = await findWhyNotSaved(env, requester, {});
  throw characterCount >= MAX_CHARACTERS ? new Rejection('invalid_input', { field: 'characters' }) : unknownReason();
}

// 캐릭터가 하나도 없으면 화면에 보이던 첫 캐릭터를 만든다 (T-18). 실행은 share/에서 다른 SQL과 한 번에 한다.
export const createFirstCharacter = (timer: Sql) => sql`
  INSERT INTO characters (timer_id, create_request_id, nickname, sort_order)
  SELECT id, ${crypto.randomUUID()}, ${FIRST_NICKNAME}, 1 FROM timers
  WHERE id = ${timer} AND NOT EXISTS (SELECT 1 FROM characters WHERE timer_id = ${timer})`;

export async function renameCharacter(env: Env, requester: SaveRequester, characterId: number, nickname: string) {
  const [[saved]] = await changeTimer<[SavedCharacter]>(env, requester, [
    sql`
      UPDATE characters SET nickname = ${nickname}
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer}
      RETURNING id AS characterId, nickname`,
  ]);
  if (saved) return saved;

  await findWhyNotSaved(env, requester, { characterId });
  throw unknownReason();
}

export async function deleteCharacter(env: Env, requester: SaveRequester, characterId: number) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`
      DELETE FROM characters
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer}
      RETURNING id`,
  ]);
  // 이미 지운 캐릭터면 성공이다 (3.3). 타이머가 없을 때만 거절한다.
  if (deleted.length === 0) await findWhyNotSaved(env, requester, {});
}

// ── 저장되지 않은 이유 ──

// 바뀐 행이 없을 때만 부른다. 주인이 아니거나 캐릭터, 보스가 없으면 여기서 거절한다.
async function findWhyNotSaved(env: Env, requester: SaveRequester, { characterId, bossId }: { characterId?: number; bossId?: string }) {
  type Row = { isOwner: number; hasCharacter: number; cooldownMinutes: number | null; characterCount: number };
  const { account, timer } = ownerOf(requester);
  const [[row]] = await read<[Row]>(env, requester, [
    sql`
      SELECT
        ${requester.kind === 'account' ? account : timer} IS NOT NULL AS isOwner,
        EXISTS (SELECT 1 FROM characters WHERE id = ${characterId ?? null} AND timer_id = ${timer}) AS hasCharacter,
        (SELECT cooldown_minutes FROM bosses WHERE id = ${bossId ?? null} AND is_active = 1) AS cooldownMinutes,
        (SELECT COUNT(*) FROM characters WHERE timer_id = ${timer}) AS characterCount`,
  ]);
  if (!row?.isOwner) throw notOwner(requester);
  if (characterId !== undefined && !row.hasCharacter) throw new Rejection('character_gone');
  if (bossId !== undefined && row.cooldownMinutes === null) throw new Rejection('boss_gone');
  return { cooldownMinutes: row.cooldownMinutes ?? 0, characterCount: row.characterCount };
}

const isCooldownOver = (clearedAt: number, cooldownMinutes: number, now: number) => clearedAt + cooldownMinutes * 60_000 <= now;

// 저장을 시도한 뒤 이유를 찾는 사이에 내용이 바뀐 경우다. 사이트는 "확인 못 함"으로 보고 다시 보낸다.
const unknownReason = () => new Error('저장되지 않은 이유를 찾지 못했다');

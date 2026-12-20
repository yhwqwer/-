// 내 타이머를 불러오고 저장한다. 주인인지, 캐릭터가 내 것인지는 저장하는 SQL의 조건으로 함께 확인한다.

import { MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { activeBosses, bossAccepts, type Boss } from '../boss/sql';
import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import { Rejection } from '../common/rejection';
import type { ReadRequester, SaveRequester } from '../common/requester';
import { changeTimer } from './change-timer';
import type { NewCharacter } from './input';

export const timerIdOf = (editKey: string) => sql`(SELECT id FROM timers WHERE edit_key = ${editKey})`;

// ── 불러오기 ──

type CharacterRow = { id: number; createRequestId: string; nickname: string };
type RecordRow = { characterId: number; bossId: string; clearedAt: number };
export type TimerRows = [Boss, { id: number }, CharacterRow, RecordRow];

export const timerStatements = (editKey: string): Statements<TimerRows> => [
  activeBosses,
  sql`SELECT id FROM timers WHERE edit_key = ${editKey}`,
  sql`
    SELECT id, create_request_id AS createRequestId, nickname
    FROM characters
    WHERE timer_id = ${timerIdOf(editKey)}
    ORDER BY sort_order, id`,
  sql`
    SELECT r.character_id AS characterId, r.boss_id AS bossId, r.cleared_at AS clearedAt
    FROM characters c
    JOIN boss_records r ON r.character_id = c.id
    JOIN bosses b ON b.id = r.boss_id AND b.is_active = 1
    WHERE c.timer_id = ${timerIdOf(editKey)}`,
];

export function toTimerContent([bosses, timers, characters, records]: Results<TimerRows>) {
  if (timers.length === 0) throw new Rejection('no_permission');
  return {
    account: null,
    bosses,
    timer: {
      characters: characters.map((character) => ({
        ...character,
        records: Object.fromEntries(
          records.filter((record) => record.characterId === character.id).map((record) => [record.bossId, record.clearedAt]),
        ),
      })),
    },
  };
}

export async function loadTimer(env: Env, requester: ReadRequester) {
  if (requester.editKey === null) {
    const [bosses] = await read<[Boss]>(env, requester, [activeBosses]);
    return { account: null, bosses, timer: null };
  }
  return toTimerContent(await read<TimerRows>(env, requester, timerStatements(requester.editKey)));
}

// ── 보스 기록 ──

type SavedRecord = { characterId: number; clearedAt: number };

const overwriteRecord = sql`
  ON CONFLICT (character_id, boss_id) DO UPDATE SET cleared_at = excluded.cleared_at
  RETURNING character_id AS characterId, cleared_at AS clearedAt`;

export async function saveRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string, clearedAt: number, now: number) {
  const [[saved]] = await changeTimer<[SavedRecord]>(env, requester, [
    sql`
      INSERT INTO boss_records (character_id, boss_id, cleared_at)
      SELECT id, ${bossId}, ${clearedAt} FROM characters
      WHERE id = ${characterId} AND timer_id = ${timerIdOf(requester.editKey)} AND ${bossAccepts(bossId, clearedAt, now)}
      ${overwriteRecord}`,
  ]);
  if (saved) return saved;

  const { cooldownMinutes } = await findWhyNotSaved(env, requester, { characterId, bossId });
  throw isCooldownOver(clearedAt, cooldownMinutes, now) ? new Rejection('invalid_input', 'clearedAt') : unknownReason();
}

// 캐릭터와 첫 기록을 함께 저장한다. 두 문장에 같은 조건이 있어 캐릭터만 남지 않는다.
export async function saveRecordWithNewCharacter(env: Env, requester: SaveRequester, character: NewCharacter, bossId: string, clearedAt: number, now: number) {
  const [, [saved]] = await changeTimer<[object, SavedRecord]>(env, requester, [
    sql`${insertCharacter(requester, character, bossAccepts(bossId, clearedAt, now))} DO NOTHING`,
    sql`
      INSERT INTO boss_records (character_id, boss_id, cleared_at)
      SELECT id, ${bossId}, ${clearedAt} FROM characters
      WHERE timer_id = ${timerIdOf(requester.editKey)} AND create_request_id = ${character.createRequestId}
        AND ${bossAccepts(bossId, clearedAt, now)}
      ${overwriteRecord}`,
  ]);
  if (saved) return saved;

  const { cooldownMinutes, characterCount } = await findWhyNotSaved(env, requester, { bossId });
  if (isCooldownOver(clearedAt, cooldownMinutes, now)) throw new Rejection('invalid_input', 'clearedAt');
  throw characterCount >= MAX_CHARACTERS ? new Rejection('invalid_input', 'newCharacter') : unknownReason();
}

export async function resetRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`
      DELETE FROM boss_records
      WHERE boss_id = ${bossId}
        AND character_id = (SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${timerIdOf(requester.editKey)})
        AND EXISTS (SELECT 1 FROM bosses WHERE id = ${bossId} AND is_active = 1)
      RETURNING character_id`,
  ]);
  // 지울 기록이 이미 없으면 성공이다. 타이머, 캐릭터, 보스가 없을 때만 거절한다.
  if (deleted.length === 0) await findWhyNotSaved(env, requester, { characterId, bossId });
}

// ── 캐릭터 ──

type SavedCharacter = { characterId: number; nickname: string };

export async function renameCharacter(env: Env, requester: SaveRequester, characterId: number, nickname: string) {
  const [[saved]] = await changeTimer<[SavedCharacter]>(env, requester, [
    sql`
      UPDATE characters SET nickname = ${nickname}
      WHERE id = ${characterId} AND timer_id = ${timerIdOf(requester.editKey)}
      RETURNING id AS characterId, nickname`,
  ]);
  if (saved) return saved;

  await findWhyNotSaved(env, requester, { characterId });
  throw unknownReason();
}

export async function renameNewCharacter(env: Env, requester: SaveRequester, character: NewCharacter) {
  const [[saved]] = await changeTimer<[SavedCharacter]>(env, requester, [
    sql`
      ${insertCharacter(requester, character, sql`TRUE`)} DO UPDATE SET nickname = excluded.nickname WHERE timer_id = excluded.timer_id
      RETURNING id AS characterId, nickname`,
  ]);
  if (saved) return saved;

  const { characterCount } = await findWhyNotSaved(env, requester, {});
  throw characterCount >= MAX_CHARACTERS ? new Rejection('invalid_input', 'newCharacter') : unknownReason();
}

export async function deleteCharacter(env: Env, requester: SaveRequester, characterId: number) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`
      DELETE FROM characters
      WHERE id = ${characterId} AND timer_id = ${timerIdOf(requester.editKey)}
      RETURNING id`,
  ]);
  // 이미 지운 캐릭터면 성공이다 (3.3). 타이머가 없을 때만 거절한다.
  if (deleted.length === 0) await findWhyNotSaved(env, requester, {});
}

// 같은 createRequestId의 캐릭터가 이미 있을 때 할 일(DO …)을 뒤에 붙여 쓴다.
const insertCharacter = ({ editKey }: SaveRequester, { createRequestId, nickname }: NewCharacter, condition: Sql) => sql`
  INSERT INTO characters (timer_id, create_request_id, nickname, sort_order)
  SELECT t.id, ${createRequestId}, ${nickname},
    (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM characters WHERE timer_id = t.id)
  FROM timers t
  WHERE t.edit_key = ${editKey}
    AND (
      (SELECT COUNT(*) FROM characters WHERE timer_id = t.id) < ${MAX_CHARACTERS}
      OR EXISTS (SELECT 1 FROM characters WHERE timer_id = t.id AND create_request_id = ${createRequestId})
    )
    AND ${condition}
  ON CONFLICT (create_request_id)`;

// ── 저장되지 않은 이유 ──

// 바뀐 행이 없을 때만 부른다. 타이머, 캐릭터, 보스가 없으면 여기서 거절한다.
async function findWhyNotSaved(env: Env, requester: SaveRequester, { characterId, bossId }: { characterId?: number; bossId?: string }) {
  type Row = { hasTimer: number; hasCharacter: number; cooldownMinutes: number | null; characterCount: number };
  const timerId = timerIdOf(requester.editKey);
  const [[row]] = await read<[Row]>(env, requester, [
    sql`
      SELECT
        ${timerId} IS NOT NULL AS hasTimer,
        EXISTS (SELECT 1 FROM characters WHERE id = ${characterId ?? null} AND timer_id = ${timerId}) AS hasCharacter,
        (SELECT cooldown_minutes FROM bosses WHERE id = ${bossId ?? null} AND is_active = 1) AS cooldownMinutes,
        (SELECT COUNT(*) FROM characters WHERE timer_id = ${timerId}) AS characterCount`,
  ]);
  if (!row?.hasTimer) throw new Rejection('no_permission');
  if (characterId !== undefined && !row.hasCharacter) throw new Rejection('character_gone');
  if (bossId !== undefined && row.cooldownMinutes === null) throw new Rejection('boss_gone');
  return { cooldownMinutes: row.cooldownMinutes ?? 0, characterCount: row.characterCount };
}

const isCooldownOver = (clearedAt: number, cooldownMinutes: number, now: number) => clearedAt + cooldownMinutes * 60_000 <= now;

// 저장을 시도한 뒤 이유를 찾는 사이에 내용이 바뀐 경우다. 사이트는 "확인 못 함"으로 보고 다시 보낸다.
const unknownReason = () => new Error('저장되지 않은 이유를 찾지 못했다');

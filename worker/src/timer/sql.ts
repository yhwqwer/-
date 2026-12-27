// 내 타이머를 불러오고 저장한다. 주인인지, 캐릭터가 내 것인지는 저장하는 SQL의 조건으로 함께 확인한다.

import { FIRST_NICKNAME, MAX_CHARACTERS } from '../../../js/timer-rules.js';
import { activeBosses, bossAccepts, type Boss } from '../boss/sql';
import { activeItemOptions, toItems, type ItemOptionRow } from '../item/sql';
import { read, sql, type Results, type Sql, type Statements } from '../common/database';
import { Rejection } from '../common/rejection';
import type { ReadRequester, SaveRequester } from '../common/requester';
import { changeTimer } from './change-timer';
import type { NewCharacter } from './input';
import { createAccountTimer, notOwner, ownerOf, type Owner } from './owner';
import { changeTodoRevision, readChangedTodos, revisionStatements, todoStatements, toTodoContent, type KnownRevisions, type RevisionRows, type TodoRows } from './todo-sql';

// ── 불러오기 ──

type AccountRow = { name: string; avatarUrl: string | null };
type CharacterRow = { id: number; createRequestId: string; nickname: string };
type RecordRow = { characterId: number; bossId: string; entryNo: number; clearedAt: number };
type HiddenRow = { characterId: number; bossId: string };
type ItemSlotRow = { characterId: number; itemId: string; slotNo: number; name: string | null; optionId: string | null; usedAt: number | null };
type HiddenItemRow = { characterId: number; itemId: string };
export type TimerRows = [Boss, AccountRow, { id: number }, CharacterRow, RecordRow, HiddenRow, ItemOptionRow, ItemSlotRow, HiddenItemRow];

// only를 주면 그 캐릭터 하나만 읽는다. 공유받은 사람에게 보여줄 때 쓴다 (S-1).
export const timerStatements = ({ account, timer }: Owner, only?: Sql): Statements<TimerRows> => {
  const isShown = only ? sql`c.timer_id = ${timer} AND c.id = ${only}` : sql`c.timer_id = ${timer}`;
  return [
    activeBosses,
    sql`SELECT discord_name AS name, avatar_url AS avatarUrl FROM accounts WHERE id = ${account}`,
    sql`SELECT id FROM timers WHERE id = ${timer}`,
    sql`
      SELECT c.id, c.create_request_id AS createRequestId, c.nickname
      FROM characters c
      WHERE ${isShown}
      ORDER BY c.sort_order, c.id`,
    sql`
      SELECT r.character_id AS characterId, r.boss_id AS bossId, r.entry_no AS entryNo, r.cleared_at AS clearedAt
      FROM characters c
      JOIN boss_records r ON r.character_id = c.id
      JOIN bosses b ON b.id = r.boss_id AND b.is_active = 1 AND r.entry_no <= b.entry_slots
      WHERE ${isShown}`,
    // 가린 보스는 사용 중인 보스로 거르지 않는다. 거르면 가린 보스마다 행을 한 번 더 읽는다. 사이트가 목록에 없는 보스를 무시한다 (H-14).
    sql`
      SELECT h.character_id AS characterId, h.boss_id AS bossId
      FROM characters c
      JOIN hidden_bosses h ON h.character_id = c.id
      WHERE ${isShown}`,
    activeItemOptions,
    // 사용하지 않는 칸과 선택지의 자리도 거르지 않는다. 거르면 자리마다 행을 한 번 더 읽는다. 사이트가 목록에 없는 것을 무시한다 (I-13).
    sql`
      SELECT s.character_id AS characterId, s.item_id AS itemId, s.slot_no AS slotNo, s.name, s.option_id AS optionId, s.used_at AS usedAt
      FROM characters c
      JOIN item_slots s ON s.character_id = c.id
      WHERE ${isShown}`,
    // 가린 아이템 칸도 사용 중인 칸으로 거르지 않는다 (I-13, H-14).
    sql`
      SELECT h.character_id AS characterId, h.item_id AS itemId
      FROM characters c
      JOIN hidden_items h ON h.character_id = c.id
      WHERE ${isShown}`,
  ];
};

// 로그인하지 않았으면 account가, 아직 타이머가 없으면 timer가 null이다.
export function toTimerContent([bosses, [account], timers, characters, records, hidden, itemOptions, itemSlots, hiddenItems]: Results<TimerRows>) {
  return {
    account: account ?? null,
    bosses,
    items: toItems(itemOptions),
    timer: timers.length === 0 ? null : {
      characters: characters.map((character) => ({
        ...character,
        ...recordsOf(records.filter((record) => record.characterId === character.id)),
        hiddenBosses: hidden.filter((row) => row.characterId === character.id).map((row) => row.bossId),
        itemSlots: itemSlotsOf(itemSlots.filter((slot) => slot.characterId === character.id)),
        hiddenItems: hiddenItems.filter((row) => row.characterId === character.id).map((row) => row.itemId),
      })),
    },
  };
}

// 주인에게 보내는 내용. 공유받은 사람에게는 보내지 않는 할 일을 더한다 (D-25).
export type OwnTimerRows = [...RevisionRows, ...TodoRows, ...TimerRows];
export const ownTimerStatements = (owner: Owner): Statements<OwnTimerRows> => [
  ...revisionStatements(owner.timer),
  ...todoStatements(owner.timer),
  ...timerStatements(owner),
];

export function toOwnTimerContent([todoRevision, eventRevision, hiddenEvents, events, ...rows]: Results<OwnTimerRows>) {
  return addTodos(toTimerContent(rows), toTodoContent([todoRevision, eventRevision], { hiddenEvents, events }));
}

const addTodos = ({ timer, ...content }: ReturnType<typeof toTimerContent>, { events, todos }: ReturnType<typeof toTodoContent>) =>
  ({ ...content, events, timer: timer && { ...timer, todos } });

// records: 보스마다 첫 번째 입장 기록. extraRecords: 두 번째부터. 예: { zakum: { 2: 시각 } }
// 첫 번째를 예전 모양 그대로 두어서, 예전에 열어 둔 탭도 읽을 수 있다 (docs/보스-기록-개선/api.md).
function recordsOf(rows: RecordRow[]) {
  const records: Record<string, number> = {};
  const extraRecords: Record<string, Record<number, number>> = {};
  for (const { bossId, entryNo, clearedAt } of rows) {
    if (entryNo === 1) records[bossId] = clearedAt;
    else (extraRecords[bossId] ??= {})[entryNo] = clearedAt;
  }
  return { records, extraRecords };
}

// 아이템 칸 id → 자리 번호 → 이름과 사용 기록. 예: { pet: { 1: { name: '흰둥이', optionId: 'water', usedAt: 시각 } } }
function itemSlotsOf(rows: ItemSlotRow[]) {
  const slots: Record<string, Record<number, { name: string | null; optionId: string | null; usedAt: number | null }>> = {};
  for (const { itemId, slotNo, name, optionId, usedAt } of rows) (slots[itemId] ??= {})[slotNo] = { name, optionId, usedAt };
  return slots;
}

// 로그인이 풀렸거나 수정 키에 맞는 타이머가 없으면 주인이 아니다. 타이머가 아직 없는 계정은 주인이다.
export const isOwner = (requester: ReadRequester | SaveRequester, { account, timer }: ReturnType<typeof toTimerContent>) =>
  (requester.kind === 'account' ? account : timer) !== null;

// known: 사이트가 이미 가진 할 일의 변경 번호. 번호가 같은 내용은 읽지도 보내지도 않는다 (docs/할-일/todo-design.md 3장).
export async function loadTimer(env: Env, requester: ReadRequester, known: KnownRevisions) {
  const owner = ownerOf(requester);
  const [todoRevision, eventRevision, ...rows] = await read<[...RevisionRows, ...TimerRows]>(env, requester, [
    ...revisionStatements(owner.timer),
    ...timerStatements(owner),
  ]);
  const content = toTimerContent(rows);
  const isNewcomer = requester.kind === 'guest' && requester.editKey === null;
  // 빈 타이머로 답하면 유저는 기록이 모두 사라진 줄 안다.
  if (!isNewcomer && !isOwner(requester, content)) throw notOwner(requester);

  const revisions: Results<RevisionRows> = [todoRevision, eventRevision];
  return addTodos(content, toTodoContent(revisions, await readChangedTodos(env, requester, owner.timer, revisions, known)));
}

// ── 보스 기록 ──

type SavedRecord = { characterId: number; entryNo: number; clearedAt: number };

// 같은 입장 기록은 덮어쓴다. 몇 번째 입장인지 정해서 저장하므로 같은 요청이 두 번 와도 입장이 늘지 않는다 (3.2).
export async function saveRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string, entryNo: number, clearedAt: number, now: number) {
  const [[saved]] = await changeTimer<[SavedRecord]>(env, requester, [
    sql`
      INSERT INTO boss_records (character_id, boss_id, entry_no, cleared_at)
      SELECT id, ${bossId}, ${entryNo}, ${clearedAt} FROM characters
      WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer} AND ${bossAccepts(bossId, entryNo, clearedAt, now)}
      ON CONFLICT (character_id, boss_id, entry_no) DO UPDATE SET cleared_at = excluded.cleared_at
      RETURNING character_id AS characterId, entry_no AS entryNo, cleared_at AS clearedAt`,
  ]);
  if (saved) return saved;

  const { cooldownMinutes } = await findWhyNotSaved(env, requester, { characterId, bossId, entryNo });
  throw isCooldownOver(clearedAt, cooldownMinutes, now) ? new Rejection('invalid_input', { field: 'clearedAt' }) : unknownReason();
}

// entryNo가 null이면 그 보스의 입장 기록을 모두 지운다 (B-4). 입장 기록 수를 넘어 숨긴 기록은 지우지 않는다 (B-10).
export async function resetRecord(env: Env, requester: SaveRequester, characterId: number, bossId: string, entryNo: number | null) {
  const [deleted] = await changeTimer<[object]>(env, requester, [
    sql`
      DELETE FROM boss_records
      WHERE boss_id = ${bossId}
        AND character_id = (SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${ownerOf(requester).timer})
        AND (${entryNo} IS NULL OR entry_no = ${entryNo})
        AND entry_no <= (SELECT entry_slots FROM bosses WHERE id = ${bossId} AND is_active = 1)
      RETURNING character_id`,
  ]);
  // 지울 기록이 이미 없으면 성공이다. 타이머, 캐릭터, 보스, 입장 기록 자리가 없을 때만 거절한다.
  if (deleted.length === 0) await findWhyNotSaved(env, requester, { characterId, bossId, entryNo: entryNo ?? 1 });
}

// ── 가린 보스 ──

type SavedHidden = { characterId: number; bossId: string; hidden: boolean };

// 가린 보스만 행으로 둔다 (H-13). 이미 그 상태면 바뀐 행이 없어도 성공이다 (H-9).
// 목록에 없거나 사용하지 않는 보스는 가릴 수 없다 (H-15). 다시 보이기는 그 보스가 빠졌어도 행을 지운다.
export async function saveHidden(env: Env, requester: SaveRequester, characterId: number, bossId: string, hidden: boolean): Promise<SavedHidden> {
  const timer = ownerOf(requester).timer;
  const [changed] = await changeTimer<[object]>(env, requester, [
    hidden
      ? sql`
        INSERT INTO hidden_bosses (character_id, boss_id)
        SELECT id, ${bossId} FROM characters
        WHERE id = ${characterId} AND timer_id = ${timer} AND EXISTS (SELECT 1 FROM bosses WHERE id = ${bossId} AND is_active = 1)
        ON CONFLICT (character_id, boss_id) DO NOTHING
        RETURNING character_id`
      : sql`
        DELETE FROM hidden_bosses
        WHERE boss_id = ${bossId} AND character_id = (SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${timer})
        RETURNING character_id`,
  ]);
  if (changed.length === 0) await findWhyNotSaved(env, requester, hidden ? { characterId, bossId } : { characterId });
  return { characterId, bossId, hidden };
}

// ── 가린 이벤트 (docs/할-일 D-8) ──

type SavedHiddenEvent = { characterId: number; eventId: string; hidden: boolean };

// 가린 보스와 같은 규칙이다. 할 일의 변경 번호도 함께 바꾼다.
export async function saveHiddenEvent(env: Env, requester: SaveRequester, characterId: number, eventId: string, hidden: boolean): Promise<SavedHiddenEvent> {
  const timer = ownerOf(requester).timer;
  const [changed] = await changeTimer<[object, object]>(env, requester, [
    hidden
      ? sql`
        INSERT INTO hidden_events (character_id, event_id)
        SELECT id, ${eventId} FROM characters
        WHERE id = ${characterId} AND timer_id = ${timer} AND EXISTS (SELECT 1 FROM events WHERE id = ${eventId} AND is_active = 1)
        ON CONFLICT (character_id, event_id) DO NOTHING
        RETURNING character_id`
      : sql`
        DELETE FROM hidden_events
        WHERE event_id = ${eventId} AND character_id = (SELECT id FROM characters WHERE id = ${characterId} AND timer_id = ${timer})
        RETURNING character_id`,
    changeTodoRevision(timer),
  ]);
  if (changed.length === 0) await findWhyNotSaved(env, requester, hidden ? { characterId, eventId } : { characterId });
  return { characterId, eventId, hidden };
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

// 바뀐 행이 없을 때만 부른다. 주인이 아니거나 캐릭터, 보스, 이벤트, 입장 기록 자리가 없으면 여기서 거절한다.
type Wanted = { characterId?: number; bossId?: string; eventId?: string; entryNo?: number };
export async function findWhyNotSaved(env: Env, requester: SaveRequester, { characterId, bossId, eventId, entryNo }: Wanted) {
  type Row = { isOwner: number; hasCharacter: number; cooldownMinutes: number | null; entrySlots: number | null; hasEvent: number; characterCount: number };
  const { account, timer } = ownerOf(requester);
  const [[row]] = await read<[Row]>(env, requester, [
    sql`
      SELECT
        ${requester.kind === 'account' ? account : timer} IS NOT NULL AS isOwner,
        EXISTS (SELECT 1 FROM characters WHERE id = ${characterId ?? null} AND timer_id = ${timer}) AS hasCharacter,
        (SELECT cooldown_minutes FROM bosses WHERE id = ${bossId ?? null} AND is_active = 1) AS cooldownMinutes,
        (SELECT entry_slots FROM bosses WHERE id = ${bossId ?? null} AND is_active = 1) AS entrySlots,
        EXISTS (SELECT 1 FROM events WHERE id = ${eventId ?? null} AND is_active = 1) AS hasEvent,
        (SELECT COUNT(*) FROM characters WHERE timer_id = ${timer}) AS characterCount`,
  ]);
  if (!row?.isOwner) throw notOwner(requester);
  if (characterId !== undefined && !row.hasCharacter) throw new Rejection('character_gone');
  if (bossId !== undefined && row.cooldownMinutes === null) throw new Rejection('boss_gone');
  if (eventId !== undefined && !row.hasEvent) throw new Rejection('event_gone');
  // 패치로 입장 기록 수가 줄어 숨긴 자리다 (B-10).
  if (entryNo !== undefined && entryNo > (row.entrySlots ?? 0)) throw new Rejection('invalid_input', { field: 'entryNo' });
  return { cooldownMinutes: row.cooldownMinutes ?? 0, characterCount: row.characterCount };
}

const isCooldownOver = (clearedAt: number, cooldownMinutes: number, now: number) => clearedAt + cooldownMinutes * 60_000 <= now;

// 저장을 시도한 뒤 이유를 찾는 사이에 내용이 바뀐 경우다. 사이트는 "확인 못 함"으로 보고 다시 보낸다.
export const unknownReason = () => new Error('저장되지 않은 이유를 찾지 못했다');

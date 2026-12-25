// 타이머 요청의 내용을 검사해서 꺼낸다. 잘못된 값이면 어느 값인지와 함께 거절한다.

import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH, countLetters, cutNickname } from '../../../js/timer-rules.js';
import { Rejection } from '../common/rejection';
import { isObject, isUuid, type Body } from '../common/request-body';
import { readRevision } from '../common/revision';
import type { KnownRevisions } from './todo-sql';

export type NewTimer = { createRequestId: string; indexedDbError: string | null };
export type NewCharacter = { createRequestId: string; nickname: string };
export type ImportedCharacter = NewCharacter & { records: Record<string, number> };

// 유저끼리 겹치지 않고 짐작할 수 없도록 UUID v4만 받는다 (3.2).
export function readCreateRequestId({ createRequestId }: Body) {
  if (!isUuid(createRequestId)) throw invalid('createRequestId');
  return createRequestId;
}

// 브라우저에서 IndexedDB를 쓰지 못한 오류 이름. 통계에만 쓰므로 모양이 틀려도 거절하지 않고 버린다.
export function readIndexedDbError({ indexedDbError }: Body) {
  return typeof indexedDbError === 'string' && /^[A-Za-z]{1,40}$/.test(indexedDbError) ? indexedDbError : null;
}

export function readCharacterId({ characterId }: Body) {
  if (!isPositiveInteger(characterId)) throw invalid('characterId');
  return characterId;
}

export function readBossId({ bossId }: Body) {
  if (typeof bossId !== 'string' || bossId === '') throw invalid('bossId');
  return bossId;
}

// 가릴 보스, 아이템 칸(I-15), 이벤트(D-8). 셋 중 정확히 하나를 보낸다.
export function readHiddenTarget(body: Body): { bossId: string } | { itemId: string } | { eventId: string } {
  if ([body.bossId, body.itemId, body.eventId].filter((id) => id !== undefined).length !== 1) throw invalid('bossId');
  if (body.itemId !== undefined) return { itemId: readItemId(body) };
  return body.eventId === undefined ? { bossId: readBossId(body) } : { eventId: readEventId(body) };
}

// true면 가리기, false면 다시 보이기 (H-1)
export function readHidden({ hidden }: Body) {
  if (typeof hidden !== 'boolean') throw invalid('hidden');
  return hidden;
}

// ── 할 일 (docs/할-일) ──

// 이벤트가 목록에 있는지는 저장하는 SQL이 확인한다.
function readEventId({ eventId }: Body) {
  if (typeof eventId !== 'string' || eventId === '') throw invalid('eventId');
  return eventId;
}

// 사이트가 사본에 가진 변경 번호. 모양이 틀려도 거절하지 않고, 없는 것으로 보고 모두 보낸다.
export const readKnownRevisions = (headers: Headers): KnownRevisions => ({
  events: readRevision(headers.get('X-Event-Revision')),
  todos: readRevision(headers.get('X-Todo-Revision')),
});

// ── 기간제 아이템 (docs/기간제-아이템) ──

// 칸과 선택지가 목록에 있는지는 저장하는 SQL이 확인한다.
export function readItemId({ itemId }: Body) {
  if (typeof itemId !== 'string' || itemId === '') throw invalid('itemId');
  return itemId;
}

export function readOptionId({ optionId }: Body) {
  if (typeof optionId !== 'string' || optionId === '') throw invalid('optionId');
  return optionId;
}

// 칸의 자리 수를 넘는지는 저장하는 SQL이 확인한다.
export function readSlotNo({ slotNo }: Body) {
  if (!isPositiveInteger(slotNo)) throw invalid('slotNo');
  return slotNo;
}

// 시각을 보내지 않으면 서버의 지금 시각을 쓴다. 미래 시각은 받지 않는다 (I-4, T-16). 이미 끝났는지는 저장하는 SQL이 확인한다.
export function readUsedAt({ usedAt }: Body, now: number) {
  if (usedAt === undefined) return now;
  if (!isPositiveInteger(usedAt) || usedAt > now) throw invalid('usedAt');
  return usedAt;
}

// 펫 이름 (I-9, I-10). 빈 글자면 이름을 지우므로 null을 준다. 길이는 닉네임과 같다.
export function readItemName({ name }: Body) {
  if (typeof name !== 'string') throw invalid('name');
  const trimmed = name.trim();
  if (countLetters(trimmed) > MAX_NICKNAME_LENGTH) throw invalid('name');
  return trimmed === '' ? null : trimmed;
}

// 몇 번째 입장 기록인지. 보내지 않으면 null이다. 예전에 열어 둔 탭은 보내지 않는다 (docs/보스-기록-개선/api.md).
// 입장 기록 수를 넘는지는 저장하는 SQL이 확인한다.
export function readEntryNo({ entryNo }: Body) {
  if (entryNo === undefined) return null;
  if (!isPositiveInteger(entryNo)) throw invalid('entryNo');
  return entryNo;
}

// 시각을 보내지 않으면 기록 버튼으로 보고 서버의 지금 시각을 쓴다 (T-7). 미래 시각은 받지 않는다 (T-16).
export function readClearedAt({ clearedAt }: Body, now: number) {
  if (clearedAt === undefined) return now;
  if (!isPositiveInteger(clearedAt) || clearedAt > now) throw invalid('clearedAt');
  return clearedAt;
}

export function readNickname({ nickname }: Body) {
  if (typeof nickname !== 'string') throw invalid('nickname');
  const trimmed = nickname.trim();
  if (trimmed === '' || countLetters(trimmed) > MAX_NICKNAME_LENGTH) throw invalid('nickname');
  return trimmed;
}

// 기존 기록 옮기기 (G-11). 긴 닉네임은 자르고, 미래 시각이나 깨진 기록은 건너뛰고 나머지를 옮긴다.
// 쿨타임이 지난 기록은 받는다. 목록에 없는 보스의 기록은 저장하는 SQL이 건너뛴다.
export function readImportedCharacters({ characters }: Body, now: number): ImportedCharacter[] {
  if (!Array.isArray(characters) || characters.length > MAX_CHARACTERS) throw invalid('characters');
  const imported = characters.map((character: unknown) => {
    if (!isObject(character) || !isObject(character.records) || typeof character.nickname !== 'string') throw invalid('characters');
    const nickname = cutNickname(character.nickname);
    if (nickname === '') throw invalid('nickname');
    const records = Object.entries(character.records).filter(
      (entry): entry is [string, number] => isPositiveInteger(entry[1]) && entry[1] <= now,
    );
    return { createRequestId: readCreateRequestId(character), nickname, records: Object.fromEntries(records) };
  });
  if (new Set(imported.map((character) => character.createRequestId)).size !== imported.length) throw invalid('createRequestId');
  return imported;
}

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

const invalid = (field: string) => new Rejection('invalid_input', { field });

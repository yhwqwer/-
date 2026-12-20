// 타이머 요청의 내용을 검사해서 꺼낸다. 잘못된 값이면 어느 값인지와 함께 거절한다.

import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH, countLetters, cutNickname } from '../../../js/timer-rules.js';
import { Rejection } from '../common/rejection';
import { isObject, isUuid, type Body } from '../common/request-body';

export type NewCharacter = { createRequestId: string; nickname: string };
export type ImportedCharacter = NewCharacter & { records: Record<string, number> };

// 유저끼리 겹치지 않고 짐작할 수 없도록 UUID v4만 받는다 (3.2).
export function readCreateRequestId({ createRequestId }: Body) {
  if (!isUuid(createRequestId)) throw invalid('createRequestId');
  return createRequestId;
}

export function readCharacterId({ characterId }: Body) {
  if (!isPositiveInteger(characterId)) throw invalid('characterId');
  return characterId;
}

export function readBossId({ bossId }: Body) {
  if (typeof bossId !== 'string' || bossId === '') throw invalid('bossId');
  return bossId;
}

// 격파 시각을 보내지 않으면 "격파 완료"로 보고 서버의 지금 시각을 쓴다 (T-7). 미래 시각은 받지 않는다 (T-16).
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

// 새 캐릭터가 아니면 null
export function readNewCharacter({ newCharacter, characterId }: Body): NewCharacter | null {
  if (newCharacter === undefined) return null;
  if (!isObject(newCharacter) || characterId !== undefined) throw invalid('newCharacter');
  return { createRequestId: readCreateRequestId(newCharacter), nickname: readNickname(newCharacter) };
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

const invalid = (field: string) => new Rejection('invalid_input', field);

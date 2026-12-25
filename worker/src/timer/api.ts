// /timer로 시작하는 요청. 순서는 언제나 "내용 검사 → 누구인지 확인 → 저장"이다.

import { Rejection } from '../common/rejection';
import { IMPORT_SIZE, readBody } from '../common/request-body';
import { checkNewRequester, checkReadRequester, checkSaveRequester } from '../common/requester';
import { createTimer } from './change-timer';
import { importCharacters } from './import';
import { readBossId, readCharacterId, readClearedAt, readCreateRequestId, readEntryNo, readHidden, readHiddenTarget, readImportedCharacters, readIndexedDbError, readItemId, readItemName, readKnownRevisions, readNickname, readOptionId, readSlotNo, readUsedAt } from './input';
import { nameItemSlot, resetItem, saveHiddenItem, useItem } from './item-sql';
import { createCharacter, deleteCharacter, loadTimer, renameCharacter, resetRecord, saveHidden, saveHiddenEvent, saveRecord } from './sql';

export async function getTimer(request: Request, env: Env) {
  const known = readKnownRevisions(request.headers);
  return loadTimer(env, await checkReadRequester(request, env), known);
}

export async function postNewTimer(request: Request, env: Env) {
  const body = await readBody(request);
  const timer = { createRequestId: readCreateRequestId(body), indexedDbError: readIndexedDbError(body) };
  const requester = await checkNewRequester(request, env);
  const editKey = await createTimer(env, requester, timer, Date.now());
  if (editKey === null) throw new Rejection('no_permission');
  return { editKey };
}

export async function postImport(request: Request, env: Env) {
  const characters = readImportedCharacters(await readBody(request, IMPORT_SIZE), Date.now());
  const requester = await checkSaveRequester(request, env);
  return importCharacters(env, requester, characters, Date.now());
}

export async function postRecord(request: Request, env: Env) {
  const body = await readBody(request);
  const now = Date.now();
  const characterId = readCharacterId(body);
  const bossId = readBossId(body);
  const entryNo = readEntryNo(body) ?? 1;
  const clearedAt = readClearedAt(body, now);
  const requester = await checkSaveRequester(request, env);
  return saveRecord(env, requester, characterId, bossId, entryNo, clearedAt, now);
}

export async function postResetRecord(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const bossId = readBossId(body);
  const entryNo = readEntryNo(body); // 없으면 모두 초기화 (B-4)
  const requester = await checkSaveRequester(request, env);
  await resetRecord(env, requester, characterId, bossId, entryNo);
}

export async function postHidden(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const target = readHiddenTarget(body);
  const hidden = readHidden(body);
  const requester = await checkSaveRequester(request, env);
  if ('itemId' in target) return saveHiddenItem(env, requester, characterId, target.itemId, hidden);
  if ('eventId' in target) return saveHiddenEvent(env, requester, characterId, target.eventId, hidden);
  return saveHidden(env, requester, characterId, target.bossId, hidden);
}

export async function postUseItem(request: Request, env: Env) {
  const body = await readBody(request);
  const now = Date.now();
  const characterId = readCharacterId(body);
  const slot = { itemId: readItemId(body), slotNo: readSlotNo(body) };
  const optionId = readOptionId(body);
  const usedAt = readUsedAt(body, now);
  const requester = await checkSaveRequester(request, env);
  return useItem(env, requester, characterId, slot, optionId, usedAt, now);
}

export async function postResetItem(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const slot = { itemId: readItemId(body), slotNo: readSlotNo(body) };
  const requester = await checkSaveRequester(request, env);
  await resetItem(env, requester, characterId, slot);
}

export async function postNameItem(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const slot = { itemId: readItemId(body), slotNo: readSlotNo(body) };
  const name = readItemName(body);
  const requester = await checkSaveRequester(request, env);
  return nameItemSlot(env, requester, characterId, slot, name);
}

export async function postNewCharacter(request: Request, env: Env) {
  const body = await readBody(request);
  const character = { createRequestId: readCreateRequestId(body), nickname: readNickname(body) };
  const requester = await checkSaveRequester(request, env);
  return createCharacter(env, requester, character, Date.now());
}

export async function postRenameCharacter(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const nickname = readNickname(body);
  const requester = await checkSaveRequester(request, env);
  return renameCharacter(env, requester, characterId, nickname);
}

export async function postDeleteCharacter(request: Request, env: Env) {
  const characterId = readCharacterId(await readBody(request));
  const requester = await checkSaveRequester(request, env);
  await deleteCharacter(env, requester, characterId);
}

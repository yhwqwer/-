// /timer로 시작하는 요청. 순서는 언제나 "내용 검사 → 누구인지 확인 → 저장"이다.

import { Rejection } from '../common/rejection';
import { IMPORT_SIZE, readBody } from '../common/request-body';
import { checkNewRequester, checkReadRequester, checkSaveRequester } from '../common/requester';
import { createTimer } from './change-timer';
import { importCharacters } from './import';
import { readBossId, readCharacterId, readClearedAt, readCreateRequestId, readImportedCharacters, readNewCharacter, readNickname } from './input';
import { deleteCharacter, loadTimer, renameCharacter, renameNewCharacter, resetRecord, saveRecord, saveRecordWithNewCharacter } from './sql';

export async function getTimer(request: Request, env: Env) {
  return loadTimer(env, checkReadRequester(request));
}

export async function postNewTimer(request: Request, env: Env) {
  const createRequestId = readCreateRequestId(await readBody(request));
  const requester = await checkNewRequester(request, env);
  const editKey = await createTimer(env, requester, createRequestId, Date.now());
  if (editKey === null) throw new Rejection('no_permission');
  return { editKey };
}

export async function postImport(request: Request, env: Env) {
  const characters = readImportedCharacters(await readBody(request, IMPORT_SIZE), Date.now());
  const requester = await checkSaveRequester(request, env);
  return importCharacters(env, requester, characters);
}

export async function postRecord(request: Request, env: Env) {
  const body = await readBody(request);
  const now = Date.now();
  const bossId = readBossId(body);
  const clearedAt = readClearedAt(body, now);
  const newCharacter = readNewCharacter(body);
  if (newCharacter) {
    const requester = await checkSaveRequester(request, env);
    return saveRecordWithNewCharacter(env, requester, newCharacter, bossId, clearedAt, now);
  }
  const characterId = readCharacterId(body);
  const requester = await checkSaveRequester(request, env);
  return saveRecord(env, requester, characterId, bossId, clearedAt, now);
}

export async function postResetRecord(request: Request, env: Env) {
  const body = await readBody(request);
  const characterId = readCharacterId(body);
  const bossId = readBossId(body);
  const requester = await checkSaveRequester(request, env);
  await resetRecord(env, requester, characterId, bossId);
}

export async function postRenameCharacter(request: Request, env: Env) {
  const body = await readBody(request);
  const newCharacter = readNewCharacter(body);
  if (newCharacter) {
    const requester = await checkSaveRequester(request, env);
    return renameNewCharacter(env, requester, newCharacter);
  }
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

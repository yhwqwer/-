// /share와 /shared로 시작하는 요청. 순서는 언제나 "내용 검사 → 누구인지 확인 → 저장"이다.

import { readBody } from '../common/request-body';
import { checkAccountRequester, checkViewer, checkViewerChange } from '../common/requester';
import { readAddress, readInviteCode, readTimerName } from './input';
import { joinTimer, leaveTimer, listSharedTimers, loadSharedTimer } from './shared-sql';
import { makeNewInvite, openShare, renameTimer, resetShare } from './sql';

// ── 공유하는 쪽 ──

export async function postShare(request: Request, env: Env) {
  return openShare(env, await checkAccountRequester(request, env), Date.now());
}

export async function postRenameTimer(request: Request, env: Env) {
  const name = readTimerName(await readBody(request));
  return renameTimer(env, await checkAccountRequester(request, env), name, Date.now());
}

export async function postNewInvite(request: Request, env: Env) {
  return makeNewInvite(env, await checkAccountRequester(request, env), Date.now());
}

export async function postResetShare(request: Request, env: Env) {
  return resetShare(env, await checkAccountRequester(request, env), Date.now());
}

// ── 공유받는 쪽 ──

export async function postJoin(request: Request, env: Env) {
  const inviteCode = readInviteCode(await readBody(request));
  return joinTimer(env, await checkViewerChange(request, env), inviteCode, Date.now());
}

export async function getSharedTimers(request: Request, env: Env) {
  return { timers: await listSharedTimers(env, await checkViewer(request, env)) };
}

export async function getSharedTimer(request: Request, env: Env) {
  const address = new URL(request.url).pathname.split('/').at(-1);
  return loadSharedTimer(env, await checkViewer(request, env), readAddress({ address }));
}

export async function postLeave(request: Request, env: Env) {
  const address = readAddress(await readBody(request));
  await leaveTimer(env, await checkViewerChange(request, env), address);
}

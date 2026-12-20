// /login과 /account로 시작하는 요청. 순서는 언제나 "내용 검사 → 누구인지 확인 → 저장"이다.

import { checkTokenKey, issueToken } from '../common/login-token';
import { readBody } from '../common/request-body';
import { checkAccountRequester, checkLoginRequester } from '../common/requester';
import { askDiscord } from './discord';
import { readCode, readMerge, readMergeEditKey, readOldEditKey, readOldGuestKey } from './input';
import { deleteAccount, dropGuestTimer, logIn, logOutEverywhere, mergeGuestTimer } from './sql';

export async function postLogin(request: Request, env: Env) {
  const body = await readBody(request);
  const code = readCode(body);
  const editKey = readOldEditKey(body);
  const guestKey = readOldGuestKey(body);
  const requester = await checkLoginRequester(request, env);
  await checkTokenKey(env);
  const user = await askDiscord(env, code);
  const now = Date.now();
  const { login, ...content } = await logIn(env, requester, user, { editKey, guestKey }, now);
  return { token: await issueToken(env, login, now), ...content };
}

export async function postMerge(request: Request, env: Env) {
  const body = await readBody(request);
  const merge = readMerge(body);
  const editKey = readMergeEditKey(body);
  const requester = await checkAccountRequester(request, env);
  return merge ? mergeGuestTimer(env, requester, editKey) : dropGuestTimer(env, requester, editKey);
}

export async function postLogoutAll(request: Request, env: Env) {
  await logOutEverywhere(env, await checkAccountRequester(request, env));
}

export async function postDeleteAccount(request: Request, env: Env) {
  await deleteAccount(env, await checkAccountRequester(request, env));
}

// 누가 요청했는지 확인한다. 여기서 얻은 값이 있어야 database.ts의 함수를 부를 수 있다.

import { readToken, type Login } from './login-token';
import { checkAccountLimit, checkGuestLimit, checkLoginLimit, checkNewTimerLimit } from './rate-limit';
import { Rejection } from './rejection';
import { isUuid } from './request-body';

type Account = { kind: 'account' } & Login;

// checkSaveRequester만이 만들 수 있다.
declare const fromCheckSaveRequester: unique symbol;

// 저장을 요청한 사람. 로그인 토큰의 서명과 유효 기간, 요청 수 제한을 확인했다.
// 토큰 버전이 맞는지와 타이머의 주인인지는 저장하는 SQL이 확인한다.
export type AccountRequester = Account & { [fromCheckSaveRequester]: true };
export type SaveRequester = AccountRequester | { kind: 'guest'; editKey: string; [fromCheckSaveRequester]: true };

export async function checkSaveRequester(request: Request, env: Env): Promise<SaveRequester> {
  const token = readLoginHeader(request);
  if (token !== null) {
    const login = await readToken(env, token, Date.now());
    // 위조하거나 만료된 토큰은 비로그인 기준으로 센다 (7장).
    if (!login) await checkLoginLimit(request, env);
    else await checkAccountLimit(request, env, login.accountId);
    return toAccount(login) as SaveRequester;
  }
  const editKey = readEditKey(request);
  if (editKey === null) throw new Rejection('no_permission');
  await checkGuestLimit(request, env, editKey);
  return { kind: 'guest', editKey } as SaveRequester;
}

// 로그인한 사람만 할 수 있는 요청
export async function checkAccountRequester(request: Request, env: Env): Promise<AccountRequester> {
  if (readLoginHeader(request) === null) throw new Rejection('login_expired');
  return await checkSaveRequester(request, env) as AccountRequester;
}

// checkReadRequester만이 만들 수 있다.
declare const fromCheckReadRequester: unique symbol;

// 불러오기를 요청한 사람. 처음 온 유저는 수정 키가 없다(null).
export type ReadRequester = (Account | { kind: 'guest'; editKey: string | null }) & { [fromCheckReadRequester]: true };

export async function checkReadRequester(request: Request, env: Env): Promise<ReadRequester> {
  const token = readLoginHeader(request);
  if (token === null) return { kind: 'guest', editKey: readEditKey(request) } as ReadRequester;
  return toAccount(await readToken(env, token, Date.now())) as ReadRequester;
}

// checkNewRequester와 checkLoginRequester만이 만들 수 있다.
declare const fromCheckNewRequester: unique symbol;

// 아직 타이머나 계정이 없을 수 있는 사람. 요청 수 제한을 확인했다.
export type NewRequester = { [fromCheckNewRequester]: true };

export async function checkNewRequester(request: Request, env: Env): Promise<NewRequester> {
  await checkNewTimerLimit(request, env);
  return {} as NewRequester;
}

// checkScheduledRun만이 만들 수 있다.
declare const fromCheckScheduledRun: unique symbol;

// Cloudflare가 정해진 시각에 부른 것(Cron Trigger). 유저의 요청이 아니다.
export type ScheduledRun = { [fromCheckScheduledRun]: true };

export function checkScheduledRun(_controller: ScheduledController): ScheduledRun {
  return {} as ScheduledRun;
}

// 누구인지는 디스코드에 물어서 확인한다 (account/discord.ts).
export async function checkLoginRequester(request: Request, env: Env): Promise<NewRequester> {
  await checkLoginLimit(request, env);
  return {} as NewRequester;
}

// checkViewer만이 만들 수 있다.
declare const fromCheckViewer: unique symbol;

// 공유받은 타이머를 보는 사람. 로그인하지 않았으면 브라우저가 만든 읽기 키로 구분한다.
// 볼 권한이 있는지는 불러오는 SQL이 확인한다.
export type Viewer = (Account | { kind: 'guest'; guestKey: string }) & { [fromCheckViewer]: true };

export async function checkViewer(request: Request, env: Env): Promise<Viewer> {
  const token = readLoginHeader(request);
  if (token === null) return { kind: 'guest', guestKey: readGuestKey(request) } as Viewer;
  return toAccount(await readToken(env, token, Date.now())) as Viewer;
}

// checkViewerChange만이 만들 수 있다.
declare const fromCheckViewerChange: unique symbol;

// 자기의 읽기 권한을 얻거나 지우려는 사람. 요청 수 제한도 확인했다.
export type ViewerChange = (Account | { kind: 'guest'; guestKey: string }) & { [fromCheckViewerChange]: true };

export async function checkViewerChange(request: Request, env: Env): Promise<ViewerChange> {
  if (readLoginHeader(request) !== null) {
    const { accountId, tokenVersion } = await checkAccountRequester(request, env);
    return { kind: 'account', accountId, tokenVersion } as ViewerChange;
  }
  const guestKey = readGuestKey(request);
  await checkGuestLimit(request, env, guestKey);
  return { kind: 'guest', guestKey } as ViewerChange;
}

function toAccount(login: Login | null): Account {
  if (!login) throw new Rejection('login_expired');
  return { kind: 'account', accountId: login.accountId, tokenVersion: login.tokenVersion };
}

// 로그인하지 않았으면 null이다. 토큰이 있으면 수정 키는 보지 않는다.
export function readLoginHeader(request: Request) {
  const header = request.headers.get('Authorization');
  return header === null ? null : header.replace(/^Bearer /, '');
}

function readGuestKey(request: Request) {
  const guestKey = request.headers.get('X-Guest-Key');
  if (!isUuid(guestKey)) throw new Rejection('no_permission');
  return guestKey;
}

function readEditKey(request: Request) {
  const editKey = request.headers.get('X-Edit-Key');
  if (editKey !== null && !isUuid(editKey)) throw new Rejection('no_permission');
  return editKey;
}

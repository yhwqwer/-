// 누가 요청했는지 확인한다. 여기서 얻은 값이 있어야 database.ts의 함수를 부를 수 있다.

import { checkNewTimerLimit, checkSaveLimit } from './rate-limit';
import { Rejection } from './rejection';
import { isUuid } from './request-body';

// checkSaveRequester만이 만들 수 있다.
declare const fromCheckSaveRequester: unique symbol;

// 저장을 요청한 사람. 요청 수 제한을 확인했다.
// 타이머의 주인인지는 저장하는 SQL이 확인한다.
export type SaveRequester = { editKey: string; [fromCheckSaveRequester]: true };

export async function checkSaveRequester(request: Request, env: Env): Promise<SaveRequester> {
  const editKey = readEditKey(request);
  if (editKey === null) throw new Rejection('no_permission');
  await checkSaveLimit(request, env, editKey);
  return { editKey } as SaveRequester;
}

// checkReadRequester만이 만들 수 있다.
declare const fromCheckReadRequester: unique symbol;

// 불러오기를 요청한 사람. 처음 온 유저는 수정 키가 없다(null).
export type ReadRequester = { editKey: string | null; [fromCheckReadRequester]: true };

export function checkReadRequester(request: Request): ReadRequester {
  return { editKey: readEditKey(request) } as ReadRequester;
}

// checkNewRequester만이 만들 수 있다.
declare const fromCheckNewRequester: unique symbol;

// 아직 타이머가 없는 사람. 요청 수 제한을 확인했다.
export type NewRequester = { [fromCheckNewRequester]: true };

export async function checkNewRequester(request: Request, env: Env): Promise<NewRequester> {
  rejectLogin(request);
  await checkNewTimerLimit(request, env);
  return {} as NewRequester;
}

function readEditKey(request: Request) {
  rejectLogin(request);
  const editKey = request.headers.get('X-Edit-Key');
  if (editKey !== null && !isUuid(editKey)) throw new Rejection('no_permission');
  return editKey;
}

// 로그인은 2단계에서 만든다. 그 전에는 맞는 로그인 토큰이 있을 수 없다.
function rejectLogin(request: Request) {
  if (request.headers.has('Authorization')) throw new Rejection('login_expired');
}

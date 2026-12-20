// API 주소마다 부를 함수. 테스트도 이 목록을 써서, 새 API의 권한 검사가 빠지지 않게 한다.

import { postDeleteAccount, postLogin, postLogoutAll, postMerge } from './account/api';
import { getTimer, postDeleteCharacter, postImport, postNewCharacter, postNewTimer, postRecord, postRenameCharacter, postResetRecord } from './timer/api';

// 돌려준 값이 응답의 내용이 된다. 돌려주는 것이 없으면 내용 없이 성공을 알린다.
type Handler = (request: Request, env: Env) => Promise<object | void>;

export const routes: Record<string, Handler> = {
  'GET /api/v1/timer': getTimer,
  'POST /api/v1/timer/new': postNewTimer,
  'POST /api/v1/timer/import': postImport,
  'POST /api/v1/timer/record': postRecord,
  'POST /api/v1/timer/record/reset': postResetRecord,
  'POST /api/v1/timer/character/new': postNewCharacter,
  'POST /api/v1/timer/character/rename': postRenameCharacter,
  'POST /api/v1/timer/character/delete': postDeleteCharacter,
  'POST /api/v1/login': postLogin,
  'POST /api/v1/account/merge': postMerge,
  'POST /api/v1/account/logout-all': postLogoutAll,
  'POST /api/v1/account/delete': postDeleteAccount,
};

// 로그인을 시작하거나 끝내는 API. 지금 쓰던 로그인 토큰을 새것으로 바꿔 주지 않는다.
export const LOGIN_CHANGES = ['POST /api/v1/login', 'POST /api/v1/account/logout-all', 'POST /api/v1/account/delete'];

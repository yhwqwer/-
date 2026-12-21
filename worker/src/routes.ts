// API 주소마다 부를 함수. 테스트도 이 목록을 써서, 새 API의 권한 검사가 빠지지 않게 한다.

import { postDeleteAccount, postLogin, postLogoutAll, postMerge } from './account/api';
import { postInquiry } from './inquiry/api';
import { getSharedTimer, getSharedTimers, postJoin, postLeave, postNewInvite, postRenameTimer, postResetShare, postShare } from './share/api';
import { getTimer, postDeleteCharacter, postHidden, postImport, postNameItem, postNewCharacter, postNewTimer, postRecord, postRenameCharacter, postResetItem, postResetRecord, postUseItem } from './timer/api';

// 돌려준 값이 응답의 내용이 된다. 돌려주는 것이 없으면 내용 없이 성공을 알린다.
type Handler = (request: Request, env: Env) => Promise<object | void>;

export const routes: Record<string, Handler> = {
  'GET /api/v1/timer': getTimer,
  'POST /api/v1/timer/new': postNewTimer,
  'POST /api/v1/timer/import': postImport,
  'POST /api/v1/timer/record': postRecord,
  'POST /api/v1/timer/record/reset': postResetRecord,
  'POST /api/v1/timer/hidden': postHidden,
  'POST /api/v1/timer/item/use': postUseItem,
  'POST /api/v1/timer/item/reset': postResetItem,
  'POST /api/v1/timer/item/name': postNameItem,
  'POST /api/v1/timer/character/new': postNewCharacter,
  'POST /api/v1/timer/character/rename': postRenameCharacter,
  'POST /api/v1/timer/character/delete': postDeleteCharacter,
  'POST /api/v1/login': postLogin,
  'POST /api/v1/account/merge': postMerge,
  'POST /api/v1/account/logout-all': postLogoutAll,
  'POST /api/v1/account/delete': postDeleteAccount,
  'POST /api/v1/share': postShare,
  'POST /api/v1/share/rename': postRenameTimer,
  'POST /api/v1/share/new-invite': postNewInvite,
  'POST /api/v1/share/reset': postResetShare,
  'POST /api/v1/shared/join': postJoin,
  'POST /api/v1/shared/remove': postLeave,
  'GET /api/v1/shared': getSharedTimers,
  'GET /api/v1/shared/{address}': getSharedTimer,
  'POST /api/v1/inquiry': postInquiry,
};

// {address} 자리에는 타이머 주소가 온다.
export const findHandler = (route: string) => routes[route] ?? routes[route.replace(/^(GET .*\/shared\/)[^/]+$/, '$1{address}')];

// 로그인을 시작하거나 끝내는 API. 지금 쓰던 로그인 토큰을 새것으로 바꿔 주지 않는다.
export const LOGIN_CHANGES = ['POST /api/v1/login', 'POST /api/v1/account/logout-all', 'POST /api/v1/account/delete'];

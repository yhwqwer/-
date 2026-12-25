// 서버의 시작점. 주소를 보고 알맞은 함수를 부르고, 거절과 오류를 응답으로 바꾼다.

import { renewToken } from './common/login-token';
import { Rejection } from './common/rejection';
import { readLoginHeader } from './common/requester';
import { cleanUpInquiries } from './inquiry/api';
import { findHandler, LOGIN_CHANGES } from './routes';

export default {
  async fetch(request, env): Promise<Response> {
    // 다른 사이트가 유저의 브라우저로 보낸 요청은 처리하지 않는다.
    const siteOrigin = new URL(env.SITE_URL).origin;
    const origin = request.headers.get('Origin');
    if (origin !== null && origin !== siteOrigin) return new Response(null, { status: 403 });

    const response = request.method === 'OPTIONS' ? allowRequest() : await answer(request, env);
    response.headers.set('Access-Control-Allow-Origin', siteOrigin);
    response.headers.set('Access-Control-Expose-Headers', NEW_TOKEN); // 이 이름의 헤더를 사이트가 읽게 허락한다
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },

  // 하루 한 번 (wrangler.jsonc의 triggers)
  async scheduled(controller, env) {
    await cleanUpInquiries(controller, env);
  },
} satisfies ExportedHandler<Env>;

// 새로 발급한 로그인 토큰을 담는 응답 헤더 (L-2)
const NEW_TOKEN = 'X-New-Token';

async function answer(request: Request, env: Env) {
  const route = `${request.method} ${new URL(request.url).pathname}`;
  const handler = findHandler(route);
  if (!handler) return Response.json({ error: {} }, { status: 404 });

  try {
    const content = await handler(request, env);
    const response = content ? Response.json(content) : new Response(null, { status: 204 });
    const token = LOGIN_CHANGES.includes(route) ? null : readLoginHeader(request);
    const newToken = token === null ? null : await renewToken(env, token, Date.now());
    if (newToken !== null) response.headers.set(NEW_TOKEN, newToken);
    return response;
  } catch (error) {
    if (error instanceof Rejection) {
      return Response.json({ error: { code: error.code, ...error.details } }, { status: error.status });
    }
    // 예상하지 못한 오류. code가 없으면 사이트는 "확인 못 함"으로 본다. 요청 내용과 키는 로그에 남기지 않는다.
    console.error(error);
    return Response.json({ error: {} }, { status: 500 });
  }
}

// 브라우저가 다른 도메인에 요청하기 전에 보내는 허락 요청(preflight)에 답한다.
function allowRequest() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Key, X-Guest-Key, X-Event-Revision, X-Todo-Revision, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
}

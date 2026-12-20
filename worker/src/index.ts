// 서버의 시작점. 주소를 보고 알맞은 함수를 부르고, 거절과 오류를 응답으로 바꾼다.

import { Rejection } from './common/rejection';
import { routes } from './routes';

export default {
  async fetch(request, env): Promise<Response> {
    // 다른 사이트가 유저의 브라우저로 보낸 요청은 처리하지 않는다.
    const origin = request.headers.get('Origin');
    if (origin !== null && origin !== env.SITE_ORIGIN) return new Response(null, { status: 403 });

    const response = request.method === 'OPTIONS' ? allowRequest() : await answer(request, env);
    response.headers.set('Access-Control-Allow-Origin', env.SITE_ORIGIN);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },
} satisfies ExportedHandler<Env>;

async function answer(request: Request, env: Env) {
  const handler = routes[`${request.method} ${new URL(request.url).pathname}`];
  if (!handler) return Response.json({ error: {} }, { status: 404 });

  try {
    const content = await handler(request, env);
    return content ? Response.json(content) : new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof Rejection) {
      return Response.json({ error: { code: error.code, field: error.field } }, { status: error.status });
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
      'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Key',
      'Access-Control-Max-Age': '86400',
    },
  });
}

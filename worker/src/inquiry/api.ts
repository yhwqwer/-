// /inquiry 요청. 순서는 "내용 검사 → 누구인지 확인 → 문의 기록 → GitHub에 이슈 만들기 → 이슈 주소 적기"다.

import { readBody } from '../common/request-body';
import { Rejection } from '../common/rejection';
import { checkAccountRequester, checkScheduledRun } from '../common/requester';
import { createIssue } from './github';
import { readInquiry } from './input';
import { cancelInquiry, deleteOldInquiries, finishInquiry, startInquiry } from './sql';

export async function postInquiry(request: Request, env: Env) {
  const { requestId, text } = readInquiry(await readBody(request));
  const requester = await checkAccountRequester(request, env);
  const madeBefore = await startInquiry(env, requester, requestId, Date.now());
  if (madeBefore !== null) return { issueUrl: madeBefore };

  // GitHub의 답을 받지 못하면 던진다. 기록은 남겨 두어 같은 요청 ID로 이슈가 또 생기지 않게 한다.
  const issueUrl = await createIssue(env, text);
  if (issueUrl === null) {
    await cancelInquiry(env, requester, requestId);
    throw new Rejection('inquiry_unavailable');
  }
  await finishInquiry(env, requester, requestId, issueUrl);
  return { issueUrl };
}

// 하루 한 번 (wrangler.jsonc의 triggers)
export async function cleanUpInquiries(controller: ScheduledController, env: Env) {
  await deleteOldInquiries(env, checkScheduledRun(controller), controller.scheduledTime);
}

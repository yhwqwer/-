// 로그인과 계정 요청의 내용을 검사해서 꺼낸다.

import { Rejection } from '../common/rejection';
import { isUuid, type Body } from '../common/request-body';

export function readCode({ code }: Body) {
  if (typeof code !== 'string' || code === '') throw new Rejection('invalid_input', { field: 'code' });
  return code;
}

// 로그인하는 브라우저가 기억하던 수정 키. 쓸 수 없는 값이어도 로그인은 되어야 하므로, 거절하지 않고 없는 것으로 본다.
export function readOldEditKey({ editKey }: Body) {
  return isUuid(editKey) ? editKey : null;
}

// 로그인하는 브라우저가 공유받을 때 쓰던 읽기 키
export function readOldGuestKey({ guestKey }: Body) {
  return isUuid(guestKey) ? guestKey : null;
}

// 합치거나 지울 타이머의 수정 키. 없는데 성공으로 답하면, 사이트가 합친 줄 알고 수정 키를 지워 기록을 잃는다.
export function readMergeEditKey({ editKey }: Body) {
  if (!isUuid(editKey)) throw new Rejection('invalid_input', { field: 'editKey' });
  return editKey;
}

// true면 합치기, false면 지우기. 되돌릴 수 없으므로 짐작하지 않는다.
export function readMerge({ merge }: Body) {
  if (typeof merge !== 'boolean') throw new Rejection('invalid_input', { field: 'merge' });
  return merge;
}

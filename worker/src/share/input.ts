// 공유 요청의 내용을 검사해서 꺼낸다.

import { MAX_TIMER_NAME_LENGTH, countLetters } from '../../../js/timer-rules.js';
import { Rejection } from '../common/rejection';
import type { Body } from '../common/request-body';
import { isShareCode } from './share-code';

export function readTimerName({ name }: Body) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '' || countLetters(trimmed) > MAX_TIMER_NAME_LENGTH) throw new Rejection('invalid_input', { field: 'name' });
  return trimmed;
}

// 잘린 링크도 쓸 수 없는 초대 링크다.
export function readInviteCode({ inviteCode }: Body) {
  if (!isShareCode(inviteCode)) throw new Rejection('invite_invalid');
  return inviteCode;
}

// 모양이 틀린 주소도 없는 타이머와 똑같이 답한다.
export function readAddress({ address }: Body) {
  if (!isShareCode(address)) throw new Rejection('no_permission');
  return address;
}

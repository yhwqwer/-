// 문의 요청의 내용을 검사해서 꺼낸다.

import { MAX_INQUIRY_LENGTH, countLetters } from '../../../js/timer-rules.js';
import { Rejection } from '../common/rejection';
import { isUuid, type Body } from '../common/request-body';

export function readInquiry({ requestId, text }: Body) {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (trimmed === '' || countLetters(trimmed) > MAX_INQUIRY_LENGTH) throw new Rejection('invalid_input', { field: 'text' });
  if (!isUuid(requestId)) throw new Rejection('invalid_input', { field: 'requestId' });
  return { requestId, text: trimmed };
}

// 공유 요청의 내용을 검사해서 꺼낸다.

import { Rejection } from '../common/rejection';
import type { Body } from '../common/request-body';
import { readCharacterId } from '../timer/input';
import { isShareCode } from './share-code';

// 보내지 않으면 첫 캐릭터를 공유한다 (S-1). 예전에 열어 둔 탭은 보내지 않는다.
export function readSharedCharacterId(body: Body) {
  return body.characterId === undefined || body.characterId === null ? null : readCharacterId(body);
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

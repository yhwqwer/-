// 요청을 거절할 때 던진다(throw). index.ts 한 곳에서 받아 응답으로 바꾼다.

const STATUS = {
  invalid_input: 400,
  login_expired: 401,
  no_permission: 403,
  character_gone: 409,
  boss_gone: 409,
  too_many_requests: 429,
} as const;

export class Rejection extends Error {
  readonly status: number;

  // field: 입력값이 잘못됐을 때 어느 값인지
  constructor(readonly code: keyof typeof STATUS, readonly field?: string) {
    super(code);
    this.status = STATUS[code];
  }
}

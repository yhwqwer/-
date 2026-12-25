// 요청을 거절할 때 던진다(throw). index.ts 한 곳에서 받아 응답으로 바꾼다.

const STATUS = {
  invalid_input: 400,
  login_expired: 401,
  no_permission: 403,
  invite_invalid: 403,
  character_gone: 409,
  boss_gone: 409,
  item_gone: 409, // 아이템 칸이나 기간 선택지가 목록에서 빠졌다 (docs/기간제-아이템)
  event_gone: 409, // 이벤트가 목록에서 빠졌다 (docs/할-일)
  too_many_characters: 409,
  too_many_requests: 429,
  too_many_inquiries: 429,
  inquiry_pending: 409,
  inquiry_unavailable: 503,
  discord_unavailable: 503,
} as const;

// field: 입력값이 잘못됐을 때 어느 값인지. deleteCount: 합치려면 캐릭터를 몇 개 지워야 하는지 (5.3)
type Details = { field?: string; deleteCount?: number };

export class Rejection extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof STATUS, readonly details: Details = {}) {
    super(code);
    this.status = STATUS[code];
  }
}

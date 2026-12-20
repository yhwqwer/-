// wrangler.jsonc에서 서버에 넣어 주는 것들
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SITE_ORIGIN: string;
    TIMER_LIMIT: RateLimit;
    NEW_TIMER_LIMIT: RateLimit;
    GUEST_IP_LIMIT: RateLimit;
  }
}

interface Env extends Cloudflare.Env {}

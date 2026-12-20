// wrangler.jsonc에서 서버에 넣어 주는 것들
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SITE_URL: string;
    DISCORD_CLIENT_ID: string;
    DISCORD_CLIENT_SECRET: string; // 시크릿
    JWT_KEY: string; // 시크릿. 로그인 토큰의 서명 키
    TIMER_LIMIT: RateLimit;
    NEW_TIMER_LIMIT: RateLimit;
    GUEST_IP_LIMIT: RateLimit;
    ACCOUNT_IP_LIMIT: RateLimit;
  }
}

interface Env extends Cloudflare.Env {}

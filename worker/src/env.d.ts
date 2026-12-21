// wrangler.jsonc에서 서버에 넣어 주는 것들
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SITE_URL: string;
    DISCORD_CLIENT_ID: string;
    DISCORD_CLIENT_SECRET: string; // 시크릿
    JWT_KEY: string; // 시크릿. 로그인 토큰의 서명 키
    INQUIRY_REPO: string; // 문의를 이슈로 올릴 저장소. 예: yhwqwer/-
    INQUIRY_BOT_TOKEN: string; // 시크릿. 문의 봇 계정의 GitHub 토큰
    TIMER_LIMIT: RateLimit;
    NEW_TIMER_LIMIT: RateLimit;
    GUEST_IP_LIMIT: RateLimit;
    ACCOUNT_IP_LIMIT: RateLimit;
  }
}

interface Env extends Cloudflare.Env {}

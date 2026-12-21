import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// 시크릿은 저장소에 두지 않으므로 실행할 때마다 새로 만든다. 내 컴퓨터의 .dev.vars에 적힌 값은 쓰지 않는다.
const secrets = { JWT_KEY: randomBytes(32).toString('base64'), DISCORD_CLIENT_SECRET: randomBytes(8).toString('hex'), INQUIRY_BOT_TOKEN: `ghp_${randomBytes(18).toString('hex')}` };
Object.assign(process.env, secrets); // .dev.vars가 없을 때 시크릿이 없다는 경고가 나오지 않게 한다

// 테스트는 내 컴퓨터 안에서 Workers와 D1을 흉내 내어 실행한다. 실제 Cloudflare에는 요청하지 않는다.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc', environment: 'dev' },
      // SITE_BOSS_IMAGES, SITE_ITEM_IMAGES: 사이트에 있는 보스와 아이템 그림 파일의 이름. 목록의 그림이 모두 있는지 확인한다.
      miniflare: { bindings: { ...secrets, TEST_MIGRATIONS: await readD1Migrations('migrations'), SITE_BOSS_IMAGES: readdirSync(new URL('../public/img/bosses', import.meta.url)), SITE_ITEM_IMAGES: readdirSync(new URL('../public/img/items', import.meta.url)) } },
      remoteBindings: false,
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
}));

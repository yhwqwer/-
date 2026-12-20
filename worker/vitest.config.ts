import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// 테스트는 내 컴퓨터 안에서 Workers와 D1을 흉내 내어 실행한다. 실제 Cloudflare에는 요청하지 않는다.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc', environment: 'dev' },
      miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations('migrations') } },
      remoteBindings: false,
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
}));

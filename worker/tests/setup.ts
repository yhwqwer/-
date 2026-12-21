// 테스트마다 새 DB와 멈춘 시계로 시작한다.

import { applyD1Migrations, reset, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeDiscord, NOW } from './server';

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[]; // vitest.config.ts에서 넣는다
      SITE_BOSS_IMAGES: string[]; // vitest.config.ts에서 넣는다
      SITE_ITEM_IMAGES: string[]; // vitest.config.ts에서 넣는다
    }
  }
}

beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  fakeDiscord({}); // 실제 디스코드에 요청하지 않는다
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

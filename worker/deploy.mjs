// 서버를 배포한다. .github/workflows/deploy.yml이 실행한다.
// 사용법: node deploy.mjs dev 또는 node deploy.mjs prod
//
// 순서: 값 확인 → DB를 되돌릴 시점 기록 → DB 변경 → 서버 배포 → 서버가 답하는지 확인. 하나라도 실패하면 멈춘다.

import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIN_KEY_BYTES = 32; // src/common/login-token.ts와 같다
const CHECK_COUNT = 12; // 처음 만든 주소는 열리기까지 시간이 걸린다
const CHECK_INTERVAL = 10_000;

const stage = process.argv[2];
if (!['dev', 'prod'].includes(stage)) stop('dev와 prod 중 어디에 배포할지 정해 주세요.');

const { DISCORD_CLIENT_SECRET, JWT_KEY, ...others } = process.env; // 시크릿은 wrangler의 환경 변수로 넘기지 않는다
const { API_URL, SITE_URL, DISCORD_CLIENT_ID } = others;
const suffix = stage.toUpperCase();

// 시크릿의 값은 오류에도 적지 않는다.
if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(API_URL ?? '')) stop('저장소 변수 WORKERS_SUBDOMAIN에 Cloudflare 계정의 workers.dev 이름을 넣어 주세요. 예: 주소가 my-name.workers.dev면 my-name');
if (!others.CLOUDFLARE_API_TOKEN) stop('저장소 시크릿 CLOUDFLARE_API_TOKEN을 넣어 주세요.');
if (!others.CLOUDFLARE_ACCOUNT_ID) stop('저장소 시크릿 CLOUDFLARE_ACCOUNT_ID를 넣어 주세요.');
if (!DISCORD_CLIENT_SECRET) stop(`저장소 시크릿 DISCORD_CLIENT_SECRET_${suffix}를 넣어 주세요.`);
if (Buffer.from(JWT_KEY ?? '', 'base64').length < MIN_KEY_BYTES) stop(`저장소 시크릿 JWT_KEY_${suffix}가 없거나 짧아요. openssl rand -base64 32로 만든 값을 넣어 주세요.`);
if (!/^\d+$/.test(DISCORD_CLIENT_ID ?? '')) stop(`저장소 변수 DISCORD_CLIENT_ID_${suffix}에 디스코드 앱의 번호를 넣어 주세요.`);

const info = wrangler(['d1', 'time-travel', 'info', 'DB', '--env', stage, '--json'], { read: true });
const bookmark = info.match(/"bookmark":\s*"([^"]+)"/)?.[1];
if (!bookmark) stop(`DB를 되돌릴 시점을 찾지 못했어요.\n${info}`);
report(`DB를 되돌릴 시점 (${stage}): \`${bookmark}\``);

wrangler(['d1', 'migrations', 'apply', 'DB', '--env', stage, '--remote']);

const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true })); // 실패해도 시크릿 파일을 남기지 않는다
const secrets = join(folder, 'secrets.json');
writeFileSync(secrets, JSON.stringify({ DISCORD_CLIENT_SECRET, JWT_KEY }), { mode: 0o600 });
wrangler(['deploy', '--env', stage, '--secrets-file', secrets, '--var', `SITE_URL:${SITE_URL}`, '--var', `DISCORD_CLIENT_ID:${DISCORD_CLIENT_ID}`]);

await checkServer();
report(`서버 (${stage}): ${API_URL}`);

// 사이트에서 보낸 것처럼 요청해, 서버가 DB를 읽고 이 사이트의 요청을 받는지 확인한다.
async function checkServer() {
  let problem;
  for (let i = 0; i < CHECK_COUNT; i += 1) {
    if (i > 0) await new Promise((resolve) => { setTimeout(resolve, CHECK_INTERVAL); });
    try {
      const origin = new URL(SITE_URL).origin;
      const response = await fetch(`${API_URL}/api/v1/timer`, { headers: { Origin: origin, 'User-Agent': 'maple-boss-timer-deploy' }, signal: AbortSignal.timeout(5000) });
      if (response.ok && response.headers.get('Access-Control-Allow-Origin') === origin) return;
      problem = `HTTP ${response.status}`;
    } catch (error) {
      problem = error.cause?.code ?? error.name;
    }
  }
  stop(`서버를 배포했지만 ${API_URL}이 제대로 답하지 않아요 (${problem}). 저장소 변수 WORKERS_SUBDOMAIN이 맞는지 확인해 주세요.`);
}

// read: 결과를 화면에 보여주지 않고 받는다.
function wrangler(args, { read = false } = {}) {
  const { status, stdout } = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    env: others, stdio: ['ignore', read ? 'pipe' : 'inherit', 'inherit'], encoding: 'utf8',
  });
  if (status !== 0) stop(`wrangler ${args.slice(0, 3).join(' ')} 실행에 실패했어요.${read ? `\n${stdout}` : ''}`);
  return stdout;
}

// Actions의 실행 결과 화면에 남긴다.
function report(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}

function stop(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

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

const { DISCORD_CLIENT_SECRET, JWT_KEY, INQUIRY_BOT_TOKEN, ...others } = process.env; // 시크릿은 wrangler의 환경 변수로 넘기지 않는다
const { API_URL, SITE_URL, DISCORD_CLIENT_ID, INQUIRY_REPO } = others;
const PROD_INQUIRY_REPO = 'yhwqwer/-'; // 운영 사이트의 문의를 올리는 저장소
const suffix = stage.toUpperCase();

// 시크릿의 값은 오류에도 적지 않는다.
if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(API_URL ?? '')) stop('저장소 변수 WORKERS_SUBDOMAIN에 Cloudflare 계정의 workers.dev 이름을 넣어 주세요. 예: 주소가 my-name.workers.dev면 my-name');
if (!others.CLOUDFLARE_API_TOKEN) stop('저장소 시크릿 CLOUDFLARE_API_TOKEN을 넣어 주세요.');
if (!others.CLOUDFLARE_ACCOUNT_ID) stop('저장소 시크릿 CLOUDFLARE_ACCOUNT_ID를 넣어 주세요.');
if (!DISCORD_CLIENT_SECRET) stop(`저장소 시크릿 DISCORD_CLIENT_SECRET_${suffix}를 넣어 주세요.`);
if (!isRightKey(JWT_KEY ?? '')) stop(`저장소 시크릿 JWT_KEY_${suffix}가 없거나, 짧거나, 서버가 읽을 수 없는 형식이에요. openssl rand -base64 32로 만든 값을 넣어 주세요.`);
if (!/^\d+$/.test(DISCORD_CLIENT_ID ?? '')) stop(`저장소 변수 DISCORD_CLIENT_ID_${suffix}에 디스코드 앱의 번호를 넣어 주세요.`);
await checkDiscord();
if (!/^[\w.-]+\/[\w.-]+$/.test(INQUIRY_REPO ?? '')) stop('저장소 변수 INQUIRY_REPO_DEV에 개발 사이트의 문의를 올릴 저장소를 넣어 주세요. 예: 봇아이디/시험용저장소');
if (stage === 'dev' && INQUIRY_REPO.toLowerCase() === PROD_INQUIRY_REPO) stop('개발 사이트의 문의가 운영 저장소에 올라가요. 저장소 변수 INQUIRY_REPO_DEV에 봇 계정의 시험용 저장소를 넣어 주세요.');
if (!INQUIRY_BOT_TOKEN) stop('저장소 시크릿 INQUIRY_BOT_TOKEN에 문의 봇 계정의 토큰을 넣어 주세요.');
await checkGitHub();

const info = wrangler(['d1', 'time-travel', 'info', 'DB', '--env', stage, '--json'], { read: true });
const bookmark = info.match(/"bookmark":\s*"([^"]+)"/)?.[1];
if (!bookmark) stop(`DB를 되돌릴 시점을 찾지 못했어요.\n${info}`);
report(`DB를 되돌릴 시점 (${stage}): \`${bookmark}\``);

wrangler(['d1', 'migrations', 'apply', 'DB', '--env', stage, '--remote']);

const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true })); // 실패해도 시크릿 파일을 남기지 않는다
const secrets = join(folder, 'secrets.json');
writeFileSync(secrets, JSON.stringify({ DISCORD_CLIENT_SECRET, JWT_KEY, INQUIRY_BOT_TOKEN }), { mode: 0o600 });
wrangler(['deploy', '--env', stage, '--secrets-file', secrets, '--var', `SITE_URL:${SITE_URL}`, '--var', `DISCORD_CLIENT_ID:${DISCORD_CLIENT_ID}`, '--var', `INQUIRY_REPO:${INQUIRY_REPO}`]);

await checkServer();
report(`서버 (${stage}): ${API_URL}`);

// Buffer는 base64가 아닌 글자를 건너뛰지만 서버는 거절한다. 읽은 값을 다시 적어 보고 같은지 확인한다.
function isRightKey(text) {
  const withoutPadding = (base64) => base64.replace(/=+$/, '');
  const key = text.replace(/\s/g, '');
  const bytes = Buffer.from(key, 'base64');
  return bytes.length >= MIN_KEY_BYTES && withoutPadding(bytes.toString('base64')) === withoutPadding(key);
}

// 지어낸 로그인 코드를 보내 본다. 앱의 번호와 시크릿이 맞으면 코드가 틀렸다(invalid_grant)고, 맞지 않으면 앱이 틀렸다(invalid_client)고 답한다.
async function checkDiscord() {
  let problem;
  try {
    const response = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${DISCORD_CLIENT_ID}:${DISCORD_CLIENT_SECRET}`)}`,
        'User-Agent': `DiscordBot (${SITE_URL}, 1)`,
      },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: 'deploy-check', redirect_uri: SITE_URL }),
      signal: AbortSignal.timeout(10_000),
    });
    const { error } = await response.json().catch(() => ({}));
    if (error === 'invalid_grant') return;
    if (error === 'invalid_client') stop(`디스코드 앱의 번호와 시크릿이 맞지 않아요. 저장소 변수 DISCORD_CLIENT_ID_${suffix}와 시크릿 DISCORD_CLIENT_SECRET_${suffix}를 확인해 주세요.`);
    problem = `HTTP ${response.status} ${error ?? ''}`.trim();
  } catch (error) {
    problem = error.cause?.code ?? error.name;
  }
  // 디스코드에 장애가 있을 때도 배포할 수 있게 멈추지 않는다.
  console.log(`::warning::디스코드 앱의 번호와 시크릿이 맞는지 확인하지 못했어요 (${problem}). 배포한 뒤 로그인해 보세요.`);
}

// 문의 봇의 토큰으로 문의를 올릴 저장소를 읽어 본다. classic 토큰이면 GitHub가 토큰의 권한(X-OAuth-Scopes)을 함께 알려 준다.
async function checkGitHub() {
  let problem;
  try {
    const response = await fetch(`https://api.github.com/repos/${INQUIRY_REPO}`, {
      headers: { Authorization: `Bearer ${INQUIRY_BOT_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'maple-boss-timer-deploy' },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) stop('문의 봇의 토큰이 틀렸거나 만료됐어요. 저장소 시크릿 INQUIRY_BOT_TOKEN을 확인해 주세요.');
    if (response.status === 404) stop(`문의를 올릴 저장소 ${INQUIRY_REPO}를 찾지 못했어요. 이름이 맞는지, 공개 저장소인지 확인해 주세요.`);
    if (response.ok) {
      const scopes = (response.headers.get('X-OAuth-Scopes') ?? '').split(',').map((scope) => scope.trim());
      // fine-grained 토큰은 권한 목록이 없고, 다른 사람의 저장소에 이슈를 만들 수 없다.
      if (!scopes.includes('public_repo') && !scopes.includes('repo')) stop('문의 봇의 토큰으로 이슈를 만들 수 없어요. 봇 계정에서 public_repo 권한의 classic 토큰을 만들어 주세요.');
      const { has_issues: hasIssues } = await response.json();
      if (!hasIssues) stop(`저장소 ${INQUIRY_REPO}의 이슈 기능이 꺼져 있어요.`);
      return;
    }
    problem = `HTTP ${response.status}`;
  } catch (error) {
    problem = error.cause?.code ?? error.name;
  }
  // GitHub에 장애가 있을 때도 배포할 수 있게 멈추지 않는다.
  console.log(`::warning::문의 봇의 토큰과 저장소를 확인하지 못했어요 (${problem}). 배포한 뒤 문의를 보내 보세요.`);
}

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

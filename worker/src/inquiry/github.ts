// 봇 계정으로 GitHub에 이슈를 만든다 (Q-3, Q-4). 토큰과 문의 내용은 로그에 남기지 않는다 (Q-10).
// 공식 문서: https://docs.github.com/rest/issues/issues#create-an-issue

const API = 'https://api.github.com';
const TIMEOUT = 4000; // 사이트는 5초까지 기다린다 (js/server-api.js)
const TITLE_LENGTH = 40;
const DAY = 24 * 60 * 60 * 1000;
export const TOKEN_WARNING_TIME = 14 * DAY; // 봇 토큰의 만료가 이만큼 남으면 경고 로그를 남긴다

// 만든 이슈의 주소를 준다. GitHub가 만들지 않겠다고 답하면 null이다. 답을 받지 못하면 던진다(만들었는지 알 수 없다).
export async function createIssue(env: Env, text: string): Promise<string | null> {
  if (!env.INQUIRY_BOT_TOKEN || !env.INQUIRY_REPO) return null; // 내 컴퓨터에서 토큰 없이 열었을 때
  const response = await fetch(`${API}/repos/${env.INQUIRY_REPO}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.INQUIRY_BOT_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'maple-boss-timer', // GitHub는 User-Agent가 없는 요청을 막는다
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: makeTitle(text), body: makeBody(text) }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) {
    // 토큰이 만료됐거나 봇 계정이 막혔을 수 있다. GitHub의 답 내용은 남기지 않는다.
    console.error(`GitHub가 이슈를 만들지 않았다: HTTP ${response.status}`);
    return null;
  }
  warnIfTokenExpiring(response.headers.get('GitHub-Authentication-Token-Expiration'));
  const { html_url: url } = await response.json<{ html_url?: unknown }>();
  if (typeof url !== 'string' || !url.toLowerCase().startsWith(`https://github.com/${env.INQUIRY_REPO.toLowerCase()}/issues/`)) {
    throw new Error('GitHub가 알 수 없는 답을 보냈다');
  }
  return url;
}

// 만료일이 있는 토큰이면 GitHub가 답에 만료 시각을 붙여 준다 (https://github.blog/changelog/2021-07-26-expiration-options-for-personal-access-tokens/).
// 값의 모양은 공식 문서에 없어 두 모양을 모두 읽는다. 예: 2027-01-05 09:00:00 +0900, 2027-01-05 00:00:00 UTC
// 토큰이 만료되면 문의를 받지 못하므로, 그 전에 Workers 로그에서 알아챌 수 있게 한다. 만료 시각은 비밀이 아니다.
function warnIfTokenExpiring(expiration: string | null) {
  if (expiration === null) return; // 만료일이 없는 토큰
  const parts = expiration.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (UTC|[+-]\d{2}):?(\d{2})?$/);
  const expiresAt = parts ? Date.parse(`${parts[1]}T${parts[2]}${parts[3] === 'UTC' ? 'Z' : `${parts[3]}:${parts[4]}`}`) : NaN;
  if (Number.isNaN(expiresAt)) {
    console.warn(`문의 봇 토큰의 만료 시각을 읽지 못했다: ${expiration.slice(0, 40)}`);
    return;
  }
  if (expiresAt - Date.now() > TOKEN_WARNING_TIME) return;
  console.warn(`문의 봇 토큰이 ${new Date(expiresAt).toISOString()}에 만료된다. 봇 계정에서 새 토큰을 만들어 저장소 시크릿 INQUIRY_BOT_TOKEN을 바꾸고 다시 배포해야 한다.`);
}

// 제목은 [문의]와 첫 줄의 앞부분이다. 제목은 마크다운이 아니므로 멘션과 참조만 막는다.
function makeTitle(text: string) {
  const firstLine = [...text.split('\n')[0]!.trim()];
  const cut = firstLine.slice(0, TITLE_LENGTH).join('') + (firstLine.length > TITLE_LENGTH ? '…' : '');
  return `[문의] ${breakLinks(cut)}`;
}

function makeBody(text: string) {
  return `${breakLinks(escapeMarkdown(text))}\n\n---\n사이트의 문의 창에서 받은 글이에요.`;
}

// 마크다운 기호 앞에 \를 붙여, 보낸 글자가 서식으로 바뀌지 않고 그대로 보이게 한다.
const escapeMarkdown = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, '\\$&');

// 사람을 부르거나(@아이디) 다른 이슈에 흔적을 남기는(#1, 다른저장소#1, GH-1, 이슈 주소) 모양을 끊는다 (Q-4).
// 사이에 보이지 않는 글자(U+200B)를 넣으므로 사람이 읽는 내용은 그대로다.
const INVISIBLE = '\u200b';
function breakLinks(text: string) {
  return text
    .replace(/[@#:]/g, `$&${INVISIBLE}`) // @아이디, #1, https://
    .replace(/(?<=\bwww)\\?\./gi, `${INVISIBLE}$&`) // www.주소. 마크다운 기호를 막은 \가 앞에 있을 수 있다
    .replace(/(?<=\bgh)\\?-/gi, `${INVISIBLE}$&`); // GH-1
}

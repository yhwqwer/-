// 나눠 둔 파일을 index.html 하나로 합친다. 결과는 dist/index.html에 생긴다.
// 초대 링크(invite/)와 공유받은 타이머(timer/)의 주소에도 같은 페이지를 둔다. 어느 화면을 열지는 js/page-address.js가 정한다.
// 하나로 합치는 이유: GitHub Pages가 파일을 10분 동안 캐시하게 해서, 나눠서 올리면 옛 파일과 새 파일이 섞일 수 있다.

import { defineConfig } from 'vite';

// 배포할 때 바꾸는 값. 환경 변수로 정하지 않으면 index.html에 적힌 내 컴퓨터용 값을 쓴다.
//   API_URL            사이트가 요청을 보낼 서버의 주소
//   DISCORD_CLIENT_ID  디스코드 앱의 번호
//   DEV_SITE           1이면 개발 사이트. 개발용이라고 적고, 검색에 나오지 않게 한다.
//   CLOUDFLARE_ANALYTICS_TOKEN Cloudflare Web Analytics의 사이트 토큰. 있으면 방문자 수를 센다. 공개되어도 되는 값이다.
const { API_URL, DISCORD_CLIENT_ID, DEV_SITE, CLOUDFLARE_ANALYTICS_TOKEN } = process.env;

const settings = {
  name: 'settings',
  transformIndexHtml(html) {
    if (API_URL && (!API_URL.startsWith('https://') || new URL(API_URL).origin !== API_URL)) throw new Error(`API_URL은 "https://주소" 형식이어야 합니다: ${API_URL}`);
    if (DISCORD_CLIENT_ID && !/^\d+$/.test(DISCORD_CLIENT_ID)) throw new Error(`DISCORD_CLIENT_ID는 숫자여야 합니다: ${DISCORD_CLIENT_ID}`);
    if (CLOUDFLARE_ANALYTICS_TOKEN && !/^[A-Za-z0-9]{16,64}$/.test(CLOUDFLARE_ANALYTICS_TOKEN)) throw new Error(`CLOUDFLARE_ANALYTICS_TOKEN은 Web Analytics에서 받은 토큰이어야 합니다: ${CLOUDFLARE_ANALYTICS_TOKEN}`);
    const page = addAnalytics(setMeta(setMeta(html, 'api-url', API_URL), 'discord-client-id', DISCORD_CLIENT_ID));
    if (!DEV_SITE) return page;
    return page
      .replace('<title>', '<meta name="robots" content="noindex">\n    <title>[개발용] ')
      .replace('<body>', '<body>\n\n    <div class="dev-site">개발용 사이트예요. 기록이 예고 없이 지워질 수 있어요.</div>');
  },
};

// 쿠키를 쓰지 않고, 주소의 ? 뒤(초대 값, 타이머 주소)는 기록하지 않는다: https://developers.cloudflare.com/web-analytics/faq/
function addAnalytics(html) {
  if (!CLOUDFLARE_ANALYTICS_TOKEN) return html;
  const beacon = `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${CLOUDFLARE_ANALYTICS_TOKEN}"}'></script>`;
  return html.replace('</body>', () => `    ${beacon}\n</body>`);
}

function setMeta(html, name, value) {
  if (!value) return html;
  const tag = new RegExp(`(<meta name="${name}" content=")[^"]*(">)(?:<!--.*?-->)?`);
  if (!tag.test(html)) throw new Error(`index.html에서 ${name}를 넣을 곳을 찾을 수 없습니다.`);
  return html.replace(tag, (_, before, after) => before + value + after);
}

const SCRIPT_TAG = /[ \t]*<script type="module"[^>]*><\/script>\n?/;
const STYLE_TAG = /<link rel="stylesheet"[^>]*>/;

const oneFile = {
  name: 'one-file',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const page = bundle['index.html'];
    const files = Object.values(bundle).filter((file) => file !== page);
    const script = files.find((file) => file.type === 'chunk');
    const style = files.find((file) => file.fileName.endsWith('.css'));
    if (files.length !== 2 || !script || !style || !SCRIPT_TAG.test(page.source) || !STYLE_TAG.test(page.source)) {
      this.error(`index.html 하나로 합칠 수 없습니다. 만들어진 파일: ${files.map((file) => file.fileName).join(', ')}`);
    }

    // 코드 안의 글자 "</script"가 태그로 읽히지 않게 한다.
    const code = script.code.replaceAll('</script', '<\\/script');
    page.source = page.source
      .replace(SCRIPT_TAG, '')
      .replace(STYLE_TAG, () => `<style>\n${style.source}</style>`)
      .replace('</body>', () => `<script>\n${code}</script>\n</body>`);

    for (const file of files) delete bundle[file.fileName];

    // 초대받은 사람만 보는 주소라 검색에 나오지 않게 한다.
    const sharedPage = DEV_SITE ? page.source : page.source.replace('<title>', '<meta name="robots" content="noindex">\n    <title>');
    for (const folder of ['invite', 'timer']) this.emitFile({ type: 'asset', fileName: `${folder}/index.html`, source: sharedPage });
  },
};

export default defineConfig({
  base: './',
  build: {
    minify: false, // 배포된 코드를 그대로 읽을 수 있게 한다. 크기가 작아 줄일 이유가 적다.
    modulePreload: false,
    cssCodeSplit: false, // CSS를 JavaScript에 넣지 않고 따로 받아서 <style>로 넣는다.
    rollupOptions: { output: { format: 'iife' } },
  },
  plugins: [settings, oneFile],
});

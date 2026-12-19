// 나눠 둔 파일을 index.html 하나로 합친다. 결과는 dist/index.html에 생긴다.
// 하나로 합치는 이유: GitHub Pages가 파일을 10분 동안 캐시하게 해서, 나눠서 올리면 옛 파일과 새 파일이 섞일 수 있다.

import { defineConfig } from 'vite';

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
  plugins: [oneFile],
});

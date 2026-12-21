// 공통 규칙 C-1: 유저가 입력했거나 서버에서 받은 값을 HTML로 해석되게 넣지 않는다.
// 실행: npm ci && npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { BOSSES } from './fake-server.js';
import { NOW, createClock, loggedInAs, openSite, startServer, usingTimer } from './open-site.js';

const root = new URL('../', import.meta.url);
const sourceFiles = [
  'index.html',
  ...fs.readdirSync(new URL('js/', root), { recursive: true })
    .filter((name) => name.endsWith('.js'))
    .map((name) => `js/${name.replaceAll('\\', '/')}`),
];

// 실패했을 때 보여주는 문구. "문제: 이 규칙이 막는 것" 형식으로, 개발자가 아니어도 이유를 알 수 있게 쓰되, 무엇을 지키는지는 정확한 용어로 적는다.
const WHY = '닉네임 등에 숨긴 스크립트가 다른 유저의 브라우저에서 실행되어 로그인 키(토큰)를 훔치는 공격(XSS)을 막기 위한 규칙';
const problem = (title) => `${title}: ${WHY}`;

// ── 1. 코드 검사 ────────────────────────────────────────────────

const FORBIDDEN = /\b(?:insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|parseFromString|srcdoc)\b|\bdocument\.write(?:ln)?\b|\beval\s*\(|\bnew\s+Function\b/g;
const ASSIGN = /\.(?:innerHTML|outerHTML)\s*(?:\+|\?\?|\|\||&&)?=(?!=)\s*/g;
// 세미콜론(;)까지 확인한다. 줄이 바뀌어도 다음 줄에서 "+ name"처럼 값을 이어 붙일 수 있다.
const FIXED = /^(?:'[^'\\\n]*'|"[^"\\\n]*"|`(?:(?!\$\{)[^`\\])*`)\s*;/;

function findUnsafe(source, fileName = '') {
  const found = [];
  const report = (index, why) => found.push(`${problem(why)} (${fileName} ${source.slice(0, index).split('\n').length}번째 줄)`);

  for (const m of source.matchAll(FORBIDDEN)) report(m.index, `글자를 코드로 실행할 수 있는 기능(${m[0]}) 사용`);
  for (const m of source.matchAll(ASSIGN)) {
    if (!FIXED.test(source.slice(m.index + m[0].length))) report(m.index, '바뀔 수 있는 값의 HTML 삽입');
  }
  return found;
}

test('코드: 고정 문구가 아닌 값을 HTML로 넣지 않는다', () => {
  assert.ok(sourceFiles.includes('js/main.js'), '검사할 파일을 찾지 못함');
  for (const name of sourceFiles) {
    assert.deepEqual(findUnsafe(fs.readFileSync(new URL(name, root), 'utf8'), name), []);
  }
});

test('코드: 검사기가 위험한 코드를 찾아낸다', () => {
  const unsafe = [
    'el.innerHTML = name;',
    'el.innerHTML += name;',
    "el.innerHTML = '<b>' + name + '</b>';",
    "el.innerHTML = '<b>'\n  + name;",
    'el.innerHTML = `<b>`\n  .concat(name);',
    'el.innerHTML = `<b>${name}</b>`;',
    'el.innerHTML = `<b>${boss.name}</b>`;',
    'el.outerHTML = name;',
    "el.insertAdjacentHTML('beforeend', name);",
    'document.write(name);',
  ];
  for (const code of unsafe) assert.notDeepEqual(findUnsafe(code), [], code);

  const safe = ["el.innerHTML = '';", 'el.innerHTML = `<b>고정 문구</b>`;', 'el.textContent = name;', "if (el.innerHTML === '') go();"];
  for (const code of safe) assert.deepEqual(findUnsafe(code), [], code);
});

// ── 2. 실행 검사 ────────────────────────────────────────────────

const MARK = 'XSS_MARK';
const ATTACKS = [
  `<img data-xss src=x onerror="window.hacked=1">${MARK}`,
  `<svg data-xss onload="window.hacked=1">${MARK}</svg>`,
  `</span><script data-xss>window.hacked=1</script>${MARK}`,
  `"><b data-xss>${MARK}</b>`,
  `" onmouseover="window.hacked=1" x="${MARK}`,
  `');window.hacked=1;//${MARK}`,
];

// 페이지를 실제로 실행하면서, HTML로 해석되는 모든 통로에 들어온 문자열을 기록한다.
async function openAndWatch(t, options) {
  const written = [];
  const site = await openSite(t, {
    ...options,
    beforeRun(window) {
      for (const name of ['innerHTML', 'outerHTML']) {
        const proto = window.Element.prototype;
        const original = Object.getOwnPropertyDescriptor(proto, name);
        Object.defineProperty(proto, name, { ...original, set(v) { written.push(String(v)); original.set.call(this, v); } });
      }
      for (const [proto, name] of [[window.Element.prototype, 'insertAdjacentHTML'], [window.Range.prototype, 'createContextualFragment'], [window.DOMParser.prototype, 'parseFromString'], [window.Document.prototype, 'write'], [window.Document.prototype, 'writeln']]) {
        const original = proto[name];
        proto[name] = function (...args) { written.push(args.join(' ')); return original.apply(this, args); };
      }
    },
  });
  return { ...site, written };
}

function assertSafe({ window, document, written }) {
  assert.equal(window.hacked, undefined, problem('입력값에 숨긴 스크립트의 실행'));
  assert.equal(document.querySelectorAll('[data-xss]').length, 0, problem('입력값의 태그 변환'));
  assert.deepEqual(written.filter((s) => s.includes(MARK)), [], problem('입력값의 HTML 삽입'));
  for (const el of document.querySelectorAll('*')) {
    for (const { name, value } of el.attributes) {
      assert.ok(!(name.startsWith('on') && value.includes(MARK)), problem(`이벤트 속성(${name})의 입력값 삽입`));
    }
  }
}

const assertShown = (site, text) => assert.ok(site.document.body.textContent.includes(text), `화면에 글자로 보이지 않음: ${text}`);

test('001: 서버에서 불러온 닉네임이 글자로만 보인다', async (t) => {
  const server = startServer(createClock());
  const characters = ATTACKS.map((nickname, i) => ({ id: i + 1, createRequestId: crypto.randomUUID(), nickname, records: { zakum: NOW } }));
  server.timers.set('수정 키', { characters });
  const site = await openAndWatch(t, { server, storage: usingTimer('수정 키') });

  for (const [i, attack] of ATTACKS.entries()) {
    await site.select(i);
    assertShown(site, attack);
    await site.askDelete(); // 지울지 묻는 창에도 닉네임이 나온다
    assertSafe(site);
    await site.cancel();
  }
  assertSafe(site);
});

test('001: 새로 입력한 닉네임이 글자로만 보인다', async (t) => {
  let nickname;
  const site = await openAndWatch(t, { ask: () => nickname });
  for (const attack of ['<img data-xss src=x>', '<b data-xss>XSS_MARK', '"><b data-xss>x']) {
    await site.addCharacter(attack);
    assertShown(site, attack);
    assertSafe(site);
    nickname = `<i data-xss>${attack.length}`;
    await site.rename();
    assertShown(site, nickname);
    assertSafe(site);
  }
});

test('001: 디스코드 이름과 프로필 사진 주소가 글자로만 들어간다', async (t) => {
  for (const attack of ATTACKS) {
    const server = startServer(createClock());
    server.accounts.set('me', { name: attack, avatarUrl: attack, version: 1, characters: [] });
    const site = await openAndWatch(t, { server, storage: loggedInAs('me') });
    await site.openProfile();
    assertShown(site, attack);
    assertSafe(site);
  }
});

test('001: 공유받은 타이머의 이름과 닉네임이 글자로만 보인다', async (t) => {
  for (const attack of ATTACKS) {
    const server = startServer(createClock());
    const { inviteCode } = server.addShare('owner', { name: attack, nicknames: [attack] });
    const site = await openAndWatch(t, { server, address: `invite/?code=${inviteCode}` });
    assert.equal(site.sharedName(), attack);
    await site.askList();
    assert.deepEqual(site.listed(), [attack]);
    assertSafe(site);
    await site.leaveListed(0); // 지울지 묻는 창에도 이름이 나온다
    assertShown(site, attack);
    assertSafe(site);
  }
});

test('618: 서버가 준 기록 버튼 문구와 시각 이름이 글자로만 보인다', async (t) => {
  for (const entrySlots of [1, 2]) {
    const bosses = ATTACKS.map((attack, i) => ({ ...BOSSES[0], id: `boss${i}`, entrySlots, buttonText: attack, timeLabel: attack }));
    const site = await openAndWatch(t, { server: startServer(createClock(), { bosses }) });
    await site.addCharacter();
    for (const attack of ATTACKS) assertShown(site, attack);
    await site.askRecordAt('boss0'); // 시각을 묻는 창에도 시각 이름이 나온다
    assertSafe(site);
  }
});

test('002: 서버가 준 보스 이름과 ID가 글자로만 보인다', async (t) => {
  const bosses = ATTACKS.map((attack) => ({ ...BOSSES[0], id: attack, name: attack }));
  const site = await openAndWatch(t, { server: startServer(createClock(), { bosses }) });
  await site.addCharacter();
  for (const attack of ATTACKS) {
    assertShown(site, attack);
    await site.recordNow(attack);
    assert.ok(site.recordOf(attack));
  }
  assertSafe(site);
});

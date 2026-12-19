// 공통 규칙 C-1: 유저가 입력했거나 서버에서 받은 값을 HTML로 해석되게 넣지 않는다.
// 실행: cd tests && npm ci && npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// 실패했을 때 보여주는 문구. "문제: 이 규칙이 막는 것" 형식으로, 개발자가 아니어도 이유를 알 수 있게 쓰되, 무엇을 지키는지는 정확한 용어로 적는다.
const WHY = '닉네임 등에 숨긴 스크립트가 다른 유저의 브라우저에서 실행되어 로그인 키(토큰)를 훔치는 공격(XSS)을 막기 위한 규칙';
const problem = (title) => `${title}: ${WHY}`;

// ── 1. 코드 검사 ────────────────────────────────────────────────

// innerHTML 템플릿에 넣어도 되는 값. 코드에 직접 적힌 보스 목록뿐이다.
// 보스 목록을 서버에서 받게 되면 이 목록을 비우고 보스 카드도 textContent로 채운다.
const ALLOWED = new Set(['boss.id', 'boss.name', 'boss.label', 'boss.hours']);

const FORBIDDEN = /\b(?:insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|parseFromString|srcdoc)\b|\bdocument\.write(?:ln)?\b|\beval\s*\(|\bnew\s+Function\b/g;
const ASSIGN = /\.(?:innerHTML|outerHTML)\s*(?:\+|\?\?|\|\||&&)?=(?!=)\s*/g;
const FIXED = /^(?:'[^'\\\n]*'|"[^"\\\n]*"|`([^`\\]*)`)\s*(?:;|\r?\n)/;

function findUnsafe(source) {
  const found = [];
  const report = (index, why) => found.push(`${problem(why)} (index.html ${source.slice(0, index).split('\n').length}번째 줄)`);

  for (const m of source.matchAll(FORBIDDEN)) report(m.index, `글자를 코드로 실행할 수 있는 기능(${m[0]}) 사용`);
  for (const m of source.matchAll(ASSIGN)) {
    const value = source.slice(m.index + m[0].length).match(FIXED);
    if (!value) {
      report(m.index, '바뀔 수 있는 값의 HTML 삽입');
      continue;
    }
    for (const [, expr] of (value[1] ?? '').matchAll(/\$\{([^}]*)\}/g)) {
      if (!ALLOWED.has(expr.trim())) report(m.index, `안전하다고 확인되지 않은 값(${expr})의 HTML 삽입`);
    }
  }
  return found;
}

test('코드: 고정 문구가 아닌 값을 HTML로 넣지 않는다', () => {
  assert.deepEqual(findUnsafe(html), []);
});

test('코드: 검사기가 위험한 코드를 찾아낸다', () => {
  const unsafe = [
    'el.innerHTML = name;',
    'el.innerHTML += name;',
    "el.innerHTML = '<b>' + name + '</b>';",
    'el.innerHTML = `<b>${name}</b>`;',
    'el.outerHTML = name;',
    "el.insertAdjacentHTML('beforeend', name);",
    'document.write(name);',
  ];
  for (const code of unsafe) assert.notDeepEqual(findUnsafe(code), [], code);

  const safe = ["el.innerHTML = '';", 'el.innerHTML = `<b>${boss.name}</b>`;', 'el.textContent = name;', "if (el.innerHTML === '') go();"];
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

// 화면 구조에 기대는 부분은 여기에만 둔다. 구조가 바뀌면 이 객체만 고친다.
const ui = {
  savedNicknames: (names) => Object.fromEntries(names.map((name, i) => [`nick_char${i + 1}`, name])),
  characters: (document) => [...document.querySelectorAll('.char-tab')],
  rename: (document) => document.querySelector('.btn-nick').click(),
};

// 페이지를 실제로 실행하면서, HTML로 해석되는 모든 통로에 들어온 문자열을 기록한다.
async function openSite({ storage = {}, ask = () => null } = {}) {
  const written = [];
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.detail?.stack ?? e.message));

  const dom = new JSDOM(html, {
    url: 'https://example.test/',
    runScripts: 'dangerously',
    virtualConsole,
    beforeParse(window) {
      for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
      window.prompt = ask;

      // jsdom에는 innerText가 없다. 글자로만 다루는 점이 같은 textContent로 대신한다.
      Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
        configurable: true,
        get() { return this.textContent; },
        set(v) { this.textContent = v; },
      });

      for (const [proto, name] of [[window.Element.prototype, 'innerHTML'], [window.Element.prototype, 'outerHTML']]) {
        const original = Object.getOwnPropertyDescriptor(proto, name);
        Object.defineProperty(proto, name, { ...original, set(v) { written.push(String(v)); original.set.call(this, v); } });
      }
      for (const [proto, name] of [[window.Element.prototype, 'insertAdjacentHTML'], [window.Range.prototype, 'createContextualFragment'], [window.DOMParser.prototype, 'parseFromString'], [window.Document.prototype, 'write'], [window.Document.prototype, 'writeln']]) {
        const original = proto[name];
        proto[name] = function (...args) { written.push(args.join(' ')); return original.apply(this, args); };
      }
    },
  });
  await new Promise((resolve) => dom.window.addEventListener('load', resolve));
  return { window: dom.window, document: dom.window.document, written, errors };
}

function assertSafe({ window, document, written, errors }) {
  assert.deepEqual(errors, [], '페이지 실행 중 오류 발생');
  assert.equal(window.hacked, undefined, problem('입력값에 숨긴 스크립트의 실행'));
  assert.equal(document.querySelectorAll('[data-xss]').length, 0, problem('입력값의 태그 변환'));
  assert.deepEqual(written.filter((s) => s.includes(MARK)), [], problem('입력값의 HTML 삽입'));
  for (const el of document.querySelectorAll('*')) {
    for (const { name, value } of el.attributes) {
      assert.ok(!(name.startsWith('on') && value.includes(MARK)), problem(`이벤트 속성(${name})의 입력값 삽입`));
    }
  }
}

// 페이지를 여는 것이 가장 오래 걸리므로, 한 번 열어서 모든 입력값을 확인한다.
test('실행: 저장된 닉네임이 글자로만 보인다', async (t) => {
  const site = await openSite({ storage: ui.savedNicknames(ATTACKS) });
  t.after(() => site.window.close());

  for (const i of ATTACKS.keys()) {
    ui.characters(site.document)[i].click();
    assert.ok(site.document.body.textContent.includes(ATTACKS[i]), `화면에 글자로 보이지 않는 닉네임: ${ATTACKS[i]}`);
  }
  assertSafe(site);
});

test('실행: 새로 입력한 닉네임이 글자로만 보인다', async (t) => {
  let answer;
  const site = await openSite({ ask: () => answer });
  t.after(() => site.window.close());

  for (answer of ATTACKS) {
    ui.rename(site.document);
    assert.ok(site.document.body.textContent.includes(answer), `화면에 글자로 보이지 않는 닉네임: ${answer}`);
    assertSafe(site);
  }
});

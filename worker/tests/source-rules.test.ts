// 타입만으로 막을 수 없는 실수를 서버 코드의 글자에서 찾는다. 통과시키려고 규칙을 느슨하게 만들지 않는다.

import { describe, expect, test } from 'vitest';

const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });

const RULES: { pattern: RegExp; allowedIn: string[]; inComments?: boolean; message: string }[] = [
  {
    pattern: /\bas\s+(\w+\s+as\s+)?((Account|Save|Read|New)Requester|Viewer|ViewerChange|ScheduledRun)\b|(?<!\w)<((Account|Save|Read|New)Requester|Viewer|ViewerChange|ScheduledRun)>/,
    allowedIn: ['common/requester.ts'],
    message: '확인 함수를 거치지 않고 "확인된 사람"을 만들었다: 권한이 없는 사람이 타이머를 바꿀 수 있다',
  },
  {
    pattern: /\bDB\b/,
    allowedIn: ['common/database.ts', 'env.d.ts'],
    message: 'DB를 직접 썼다: 누가 보냈는지 확인하지 않고 DB를 읽거나 바꿀 수 있다. database.ts의 함수를 쓴다',
  },
  {
    pattern: /\bsave(New|Viewer)?\b/,
    allowedIn: ['common/database.ts', 'timer/change-timer.ts'],
    message: '타이머를 직접 바꿨다: 타이머를 바꾸는 SQL은 모두 change-timer.ts를 거쳐야 한다',
  },
  {
    pattern: /\bsave(Inquiry|Scheduled)\b/,
    allowedIn: ['common/database.ts', 'inquiry/sql.ts'],
    message: '문의 기록을 다른 곳에서 바꿨다: 개수 제한과 로그인 확인을 거치지 않고 문의 기록을 바꿀 수 있다',
  },
  {
    pattern: /\bany\b/,
    allowedIn: [],
    message: 'any를 썼다: 타입 검사가 꺼져 권한 확인을 빠뜨려도 알 수 없다',
  },
  {
    pattern: /@ts-(ignore|nocheck|expect-error)/,
    allowedIn: [],
    inComments: true,
    message: '타입 오류를 숨겼다: 권한 확인을 빠뜨려도 알 수 없다',
  },
];

// https://의 //는 주석이 아니다.
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*/g, '');

const findProblems = (sources: Record<string, string>) =>
  Object.entries(sources).flatMap(([path, code]) =>
    RULES.filter(({ allowedIn }) => !allowedIn.includes(path))
      .filter(({ pattern, inComments }) => pattern.test(inComments ? code : withoutComments(code)))
      .map(({ message }) => `${path}: ${message}`),
  );

describe('서버 코드 검사', () => {
  test('규칙을 어긴 코드가 없다', () => {
    const sources = Object.fromEntries(Object.entries(files).map(([path, code]) => [path.replace('../src/', ''), code]));
    expect(Object.keys(sources)).toContain('timer/sql.ts');
    expect(findProblems(sources)).toEqual([]);
  });

  test('검사기가 어긴 코드를 찾아낸다', () => {
    const wrong = [
      'save(env, { editKey } as SaveRequester, [])',
      'const me = {} as unknown as ReadRequester',
      'const me = <NewRequester>{}',
      'const me = {} as Viewer',
      'const me = {} as ViewerChange',
      'const run = {} as ScheduledRun',
      "import { saveInquiry } from '../common/database'",
      'saveViewer(env, me, [])',
      'env.DB.prepare("")',
      "env['DB']",
      'const { DB } = env',
      "import { save } from '../common/database'",
      'const x: any = 1',
      "fetch('https://discord.example', env.DB)",
      '// @ts-ignore',
      '/* @ts-nocheck */',
    ];
    for (const code of wrong) expect(findProblems({ 'timer/new-file.ts': code }), code).not.toEqual([]);
    expect(findProblems({ 'timer/new-file.ts': '// DB에 any를 저장한다' })).toEqual([]);
  });
});

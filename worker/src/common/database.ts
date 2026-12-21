// DB에 요청을 보내는 유일한 곳. SQL은 sql`…`로만 만든다.

import type { AccountRequester, NewRequester, ReadRequester, SaveRequester, ScheduledRun, Viewer, ViewerChange } from './requester';

type Value = string | number | null;

class SqlText {
  // 모양만 같은 값을 만들어 넘기지 못하게 한다.
  protected readonly madeWithSqlTag = true;

  private constructor(readonly text: string, readonly values: Value[]) {}

  static from(parts: TemplateStringsArray, inputs: (Value | SqlText)[]) {
    let text = parts[0] ?? '';
    const values: Value[] = [];
    inputs.forEach((input, i) => {
      if (input instanceof SqlText) {
        text += input.text;
        values.push(...input.values);
      } else {
        text += '?';
        values.push(input);
      }
      text += parts[i + 1];
    });
    return new SqlText(text, values);
  }
}

export type Sql = SqlText;

// ${}에 넣은 값은 SQL 글자가 되지 않고 따로 전달된다(SQL 인젝션 방지). sql`…`로 만든 조각은 그대로 이어진다.
export function sql(parts: TemplateStringsArray, ...inputs: (Value | Sql)[]): Sql {
  return SqlText.from(parts, inputs);
}

// 문장마다 결과 한 행의 모양을 적으면, 결과도 같은 순서로 나온다.
export type Statements<Rows extends object[]> = { [K in keyof Rows]: Sql };
export type Results<Rows extends object[]> = { [K in keyof Rows]: Rows[K][] };

export function read<Rows extends object[]>(env: Env, _requester: ReadRequester | SaveRequester | Viewer, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

export function save<Rows extends object[]>(env: Env, _requester: SaveRequester, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

export function saveNew<Rows extends object[]>(env: Env, _requester: NewRequester, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

// 공유받은 사람은 자기의 읽기 권한만 바꾼다.
export function saveViewer<Rows extends object[]>(env: Env, _requester: ViewerChange, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

// 요청한 사람의 문의 기록을 바꾼다. 타이머는 바꾸지 않는다.
export function saveInquiry<Rows extends object[]>(env: Env, _requester: AccountRequester, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

// 정해진 시각에 오래된 기록을 지운다.
export function saveScheduled<Rows extends object[]>(env: Env, _run: ScheduledRun, statements: Statements<Rows>) {
  return run<Rows>(env, statements);
}

// 전부 되거나 전부 안 된다.
async function run<Rows extends object[]>(env: Env, statements: Statements<Rows>) {
  const prepared = (statements as Sql[]).map((statement) => {
    // 타입은 as로 속일 수 있으므로 실행할 때도 확인한다.
    if (!(statement instanceof SqlText)) throw new Error('sql`…`로 만들지 않은 SQL은 실행하지 않는다');
    return env.DB.prepare(statement.text).bind(...statement.values);
  });
  const results = await env.DB.batch(prepared);
  return results.map((result) => result.results) as Results<Rows>;
}

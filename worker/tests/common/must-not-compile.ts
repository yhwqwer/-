// 타입 오류가 나야 하는 코드. 실행하지 않고 타입 검사(npm run check)에서만 본다.
// 보호 장치가 사라져 오류가 나지 않으면, @ts-expect-error가 쓸모없다는 타입 오류가 대신 난다.

import { read, save, saveInquiry, saveNew, saveScheduled, saveViewer, sql } from '../../src/common/database';
import type { NewRequester, ReadRequester, SaveRequester, Viewer, ViewerChange } from '../../src/common/requester';

export function mustNotCompile(
  env: Env, saver: SaveRequester, reader: ReadRequester, newcomer: NewRequester, viewer: Viewer, viewerChange: ViewerChange, nickname: string,
) {
  const ok = sql`SELECT ${nickname}`;

  // 누가 보냈는지 확인하지 않았다.
  // @ts-expect-error
  save(env, { kind: 'guest', editKey: 'x' }, [ok]);
  // @ts-expect-error
  save(env, { kind: 'account', accountId: 'x', tokenVersion: 1 }, [ok]);
  // @ts-expect-error
  read(env, { kind: 'guest', editKey: null }, [ok]);
  // @ts-expect-error
  saveNew(env, {}, [ok]);
  // @ts-expect-error
  saveViewer(env, { kind: 'guest', guestKey: 'x' }, [ok]);
  // @ts-expect-error
  saveInquiry(env, { kind: 'account', accountId: 'x', tokenVersion: 1 }, [ok]);
  // @ts-expect-error
  saveScheduled(env, {}, [ok]);
  // 비로그인일 수 있는 사람이다.
  // @ts-expect-error
  saveInquiry(env, saver, [ok]);

  // 다른 확인을 통과한 값이다. 예: 불러오기만 확인하고 저장한다.
  // @ts-expect-error
  save(env, reader, [ok]);
  // @ts-expect-error
  save(env, newcomer, [ok]);
  // @ts-expect-error
  saveNew(env, saver, [ok]);
  // @ts-expect-error
  saveNew(env, reader, [ok]);
  // @ts-expect-error
  read(env, newcomer, [ok]);
  // @ts-expect-error
  save(env, viewer, [ok]);
  // @ts-expect-error
  save(env, viewerChange, [ok]);
  // @ts-expect-error
  saveViewer(env, viewer, [ok]);

  // SQL을 글자로 이어 붙였다.
  // @ts-expect-error
  save(env, saver, [`SELECT '${nickname}'`]);
  // @ts-expect-error
  save(env, saver, [{ text: `SELECT '${nickname}'`, values: [] }]);
  // @ts-expect-error
  sql(`SELECT '${nickname}'`);
}

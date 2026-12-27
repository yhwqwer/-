# 할 일 DB 스키마

> 상태: 초안 v4 (2026-12-27). 1차 배포 범위만 만들었고, 2차는 아직 만들지 않았다.
> 기준: [할 일 요구사항 초안 v13](todo-requirements.md)
> 지금 DB 전체는 [전체 DB 스키마](../db-schema.md)에 있다. 저장 방식을 고른 이유와 캐싱은 [할 일 설계](todo-design.md)에 있다.
> D-1 같은 표시는 요구사항의 항목이다.

## 1. 테이블

| 테이블 | 한 행의 뜻 |
|---|---|
| `events` | 운영자가 넣은 이벤트 하나(D-6) |
| `event_list` | 이벤트 목록의 변경 번호. 언제나 한 행이다. |
| `hidden_events` | 캐릭터 하나가 가린 이벤트 하나(D-8) |
| `todos` | 캐릭터 하나의 내 할 일 하나(D-9) |

```sql
-- 이벤트 목록 (D-6). 끝난 이벤트는 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE events (
  id         TEXT    PRIMARY KEY,            -- 'christmas-2026'
  name       TEXT    NOT NULL,
  icon       TEXT    NOT NULL,               -- 그림 이름. 사이트의 img/todos/{icon}.png
  due_at     INTEGER NOT NULL,               -- 기한. 모든 유저가 같다
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notice_url TEXT    CHECK (notice_url GLOB 'https://*')  -- 공지의 주소. 없으면 NULL
);

-- 이벤트 목록의 변경 번호. 언제나 한 행이다. events가 바뀌면 아래 트리거가 새 값으로 바꾼다.
CREATE TABLE event_list (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  revision TEXT    NOT NULL
);
INSERT INTO event_list (id, revision) VALUES (1, lower(hex(randomblob(16))));
CREATE TRIGGER events_added AFTER INSERT ON events BEGIN
  UPDATE event_list SET revision = lower(hex(randomblob(16)));
END;
CREATE TRIGGER events_changed AFTER UPDATE ON events BEGIN
  UPDATE event_list SET revision = lower(hex(randomblob(16)));
END;
CREATE TRIGGER events_deleted AFTER DELETE ON events BEGIN
  UPDATE event_list SET revision = lower(hex(randomblob(16)));
END;

-- 가린 이벤트만 적는다 (D-8). 가린 보스(hidden_bosses)와 같다.
CREATE TABLE hidden_events (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  event_id     TEXT    NOT NULL REFERENCES events(id) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (character_id, event_id)
) WITHOUT ROWID;

-- 유저가 넣은 할 일. 완료하면 done_at을 채우고, 하루가 지나면 지운다 (D-19).
CREATE TABLE todos (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  id           TEXT    NOT NULL UNIQUE,      -- 브라우저가 만든 UUID v4. 같은 할 일이 두 개 생기는 것을 막는다 (D-23)
  name         TEXT    NOT NULL,
  icon         TEXT    NOT NULL,             -- 그림 이름. 쓸 수 있는 값은 js/timer-rules.js에 있다
  due_at       INTEGER NOT NULL,             -- 기한
  created_at   INTEGER NOT NULL,             -- 만든 시각. 기한이 같을 때의 순서 (D-2)
  done_at      INTEGER,                      -- 완료한 시각. 완료하지 않았으면 NULL
  PRIMARY KEY (character_id, id)
) WITHOUT ROWID;

-- 할 일의 변경 번호 (설계 3장). 할 일을 저장한 적이 없으면 NULL
ALTER TABLE timers ADD COLUMN todo_revision TEXT;
```

## 2. 이렇게 정한 이유

- **이벤트와 내 할 일을 다른 테이블에 둔다:** 이벤트는 모든 유저가 한 벌을 함께 쓴다. 캐릭터마다 복사하면 운영자가 기한을 고칠 때 모든 캐릭터의 행을 바꿔야 한다.
- **이벤트의 순서는 저장하지 않는다:** 기한과 이름으로 정해지므로 사이트가 정렬한다(D-2). 운영자가 이벤트를 넣을 때 순서를 정하지 않아도 된다.
- **내 할 일의 기한은 시각으로 저장한다:** 보스와 아이템은 기간을 바꾸면 끝나는 시각도 바뀌어야 하지만, 할 일은 유저가 기한을 직접 정한다. "30일" 같은 기간은 저장하지 않는다.
- **`todos`의 기본 키와 `UNIQUE`:** 기본 키가 캐릭터로 시작해 한 캐릭터의 할 일이 모여 있고, 불러올 때 다른 유저의 행을 읽지 않는다. `id`는 브라우저가 만든 UUID v4이므로 테이블 전체에서 `UNIQUE`로 한다([코드 작성 규칙](../코드-작성-규칙.md) 2장). 추가하고 지울 때 쓰는 행이 하나 늘지만, 수정하고 완료할 때는 늘지 않는다.
- **완료한 할 일은 하루 동안 남긴다:** 바로 지우면 되돌릴 수 없다(D-19). 추가 요청이 늦게 다시 와도 같은 `id`의 행이 있어 할 일이 되살아나지 않는다.
- **변경 번호를 `timers`에 둔다:** 불러올 때 `timers`의 그 행은 이미 읽으므로 더 읽는 행이 없다. 대신 할 일을 저장할 때마다 `timers`에 쓰는 행이 하나 늘어난다. 보스와 아이템 기록을 저장할 때는 바꾸지 않는다.
- **이벤트 목록의 번호는 트리거가 바꾼다:** 운영자가 이벤트만 고치고 번호를 잊으면 유저에게 예전 목록이 계속 보인다.
- **공지 주소는 `CHECK`로 막는다:** `https://`를 빠뜨린 주소를 넣으면 화면에 링크가 나오지 않는다. 운영자가 넣을 때 바로 알게 한다. 어느 사이트의 글인지는 DB가 아니라 사이트가 검사한다(D-28). SQLite는 `CHECK`만 따로 바꿀 수 없어, 공식 사이트의 주소가 바뀌면 테이블을 새로 만들어야 하기 때문이다.
- **아이콘은 `CHECK`로 막지 않는다:** 아이콘을 더할 때 테이블을 고치지 않게 하려는 것이다. 서버가 `js/timer-rules.js`의 목록으로 검사한다.

## 3. 동작별로 바뀌는 것

| 동작 | DB에서 하는 일 |
|---|---|
| 불러오기 | 이벤트 목록, 내 할 일과 가린 이벤트는 받은 변경 번호가 지금과 다를 때만 읽는다. 완료한 할 일은 보내지 않는다. |
| 할 일 추가 | 완료하지 않은 할 일이 100개보다 적으면 `todos`에 넣는다(D-9). 같은 `id`가 이미 있으면 그대로 둔다(D-23). |
| 할 일 수정 | 그 행의 `name`, `icon`, `due_at`을 바꾼다. 완료한 할 일은 바꾸지 않는다. 지난 기한은 지금 저장된 기한과 같을 때만 받는다(D-16). |
| 할 일 완료, 되돌리기 | `done_at`을 채우거나 비운다. 이미 완료했으면 처음 완료한 시각을 그대로 둔다. 되돌리기는 완료하지 않은 할 일이 100개보다 적을 때만 한다(D-9). |
| 할 일 삭제 | `todos`에서 그 행을 지운다. 이미 없으면 그대로 둔다. |
| 이벤트 가리기, 다시 보이기 | `hidden_events`에 넣거나 지운다. 사용 중인 이벤트만 가릴 수 있다. |
| 할 일과 이벤트의 모든 저장 | 바뀐 행이 있으면 같은 트랜잭션에서 `timers.todo_revision`을 새 무작위 값으로 바꾼다. 2차부터는 그 캐릭터의 완료한 지 하루가 지난 할 일을 지운다. |
| 캐릭터 삭제 | 내 할 일과 가린 이벤트가 함께 지워진다(D-26). `todo_revision`은 바꾸지 않는다. |
| 기록 합치기 | 내 할 일과 가린 이벤트는 캐릭터를 따라온다(D-26). 계정 타이머의 `todo_revision`을 새 값으로 바꾼다. |

## 4. 마이그레이션

새 테이블과 열만 더하므로 예전 서버도 그대로 동작한다.

배포 순서는 요구사항 4장을 따른다.

- **1차, `0011_events.sql`:** `events`, `event_list`와 트리거 세 개, `hidden_events`를 만들고, `event_list`에 한 행을 넣는다. `timers`에 `todo_revision` 열을 더한다.
- **1차, `0012_event_notice.sql`:** `events`에 `notice_url` 열을 더한다(D-28).
- **2차:** `todos`를 만든다.

## 5. 이벤트 넣고 고치기

`worker/`에서 `npx wrangler d1 execute <DB 이름> --remote --command "..."`로 실행하거나 Cloudflare 화면의 D1 콘솔에 붙여 넣는다. 기한은 한국 시각(`+09:00`)으로 적는다. 다음에 불러올 때부터 모든 유저에게 보인다. 공지 주소가 D-28에 맞지 않으면 화살표가 나오지 않으므로, 넣은 뒤 사이트에서 확인한다. 이벤트의 `id`는 바꾸거나 다시 쓰지 않는다. 가린 이벤트가 어떤 기기에서만 다시 보일 수 있다.

```sql
-- 넣기
INSERT INTO events (id, name, icon, due_at, notice_url)
VALUES ('newyear-2027', '새해 출석 이벤트', 'bulb', unixepoch('2027-01-06 00:00:00+09:00') * 1000, 'https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn');
-- 공지 주소 바꾸기. 공지가 없으면 NULL
UPDATE events SET notice_url = NULL WHERE id = 'newyear-2027';
-- 기한 바꾸기
UPDATE events SET due_at = unixepoch('2027-01-13 00:00:00+09:00') * 1000 WHERE id = 'newyear-2027';
-- 기한 전에 내리기
UPDATE events SET is_active = 0 WHERE id = 'newyear-2027';
```

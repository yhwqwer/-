-- 할 일 탭의 이벤트. 규칙은 docs/할-일/todo-requirements.md에 있다.

-- 이벤트 목록 (D-6). 끝난 이벤트는 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE events (
  id         TEXT    PRIMARY KEY,            -- 'christmas-2026'
  name       TEXT    NOT NULL,
  icon       TEXT    NOT NULL,               -- 그림 이름. 사이트의 img/todos/{icon}.png
  due_at     INTEGER NOT NULL,               -- 기한. 모든 유저가 같다
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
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

-- 할 일의 변경 번호 (docs/할-일/todo-design.md 3장). 할 일을 저장한 적이 없으면 NULL
ALTER TABLE timers ADD COLUMN todo_revision TEXT;

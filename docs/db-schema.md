# DB 스키마

> 상태: 지금 코드 기준 (2026-12-27). `worker/migrations/`를 `0012_event_notice.sql`까지 모두 실행한 결과다.
> DB는 Cloudflare D1(SQLite)이다.
> 지금 있는 것만 짧게 적는다. 그렇게 정한 이유와 동작마다 바뀌는 데이터는 기능별 DB 스키마 문서에 있다. 아직 만들지 않은 기능은 여기에 없고, 그 기능의 폴더에만 있다.

## 1. 한눈에 보기

```mermaid
erDiagram
  accounts ||--o| timers : "타이머를 하나 가진다"
  accounts ||--o{ inquiries : "보낸 문의"
  timers ||--o{ characters : "캐릭터 최대 24개"
  characters ||--o{ boss_records : "입장마다 기록 하나"
  bosses ||--o{ boss_records : ""
  characters ||--o{ hidden_bosses : "가린 보스"
  bosses ||--o{ hidden_bosses : ""
  items ||--|{ item_options : "기간 선택지"
  characters ||--o{ item_slots : "아이템 칸의 자리마다"
  items ||--o{ item_slots : ""
  item_options ||--o{ item_slots : "쓴 것"
  characters ||--o{ hidden_items : "가린 아이템 칸"
  items ||--o{ hidden_items : ""
  characters ||--o{ hidden_events : "가린 이벤트"
  events ||--o{ hidden_events : ""
  characters ||--o{ read_permissions : "볼 수 있는 사람"
  accounts ||--o{ read_permissions : "공유받은 캐릭터"
```

| 테이블 | 한 행의 뜻 | 자세한 문서 |
|---|---|---|
| `accounts` | 디스코드로 로그인한 계정 하나 | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md) |
| `timers` | 한 유저의 내 타이머 | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md) |
| `characters` | 캐릭터 하나. 공유하면 그 주소와 초대 링크도 둔다. | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md) |
| `read_permissions` | 공유한 캐릭터 하나를 볼 수 있는 사람 하나 | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md) |
| `bosses` | 보스 하나 | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md), [보스 기록 개선](보스-기록-개선/db-schema.md) |
| `boss_records` | 캐릭터 하나의 보스 입장 기록 하나 | [타이머 공유 및 저장](타이머-공유-및-저장/db-schema.md), [보스 기록 개선](보스-기록-개선/db-schema.md) |
| `hidden_bosses` | 캐릭터 하나가 가린 보스 하나 | [보스 카드 가리기](보스-카드-가리기/db-schema.md) |
| `items` | 아이템 칸 하나 | [기간제 아이템](기간제-아이템/db-schema.md) |
| `item_options` | 아이템 칸 하나의 기간 선택지 하나 | [기간제 아이템](기간제-아이템/db-schema.md) |
| `item_slots` | 캐릭터 하나의 아이템 칸 자리 하나 | [기간제 아이템](기간제-아이템/db-schema.md) |
| `hidden_items` | 캐릭터 하나가 가린 아이템 칸 하나 | [기간제 아이템](기간제-아이템/db-schema.md) |
| `events` | 운영자가 넣은 이벤트 하나 | [할 일](할-일/db-schema.md) |
| `event_list` | 이벤트 목록의 변경 번호. 언제나 한 행이다. | [할 일](할-일/db-schema.md) |
| `hidden_events` | 캐릭터 하나가 가린 이벤트 하나 | [할 일](할-일/db-schema.md) |
| `inquiries` | 보낸 문의 하나 | [문의](문의/db-schema.md) |

## 2. 공통 약속

- 시각은 모두 유닉스 밀리초(UTC)로 저장한다.
- 개수와 길이 제한은 DB에 적지 않는다. `js/timer-rules.js`에 두고 서버가 검사한다.
- 목록에서 뺀 보스, 아이템 칸, 선택지, 이벤트는 지우지 않고 `is_active`를 0으로 바꾼다.
- 캐릭터를 지우면 그 캐릭터의 기록, 가린 것, 읽기 권한이 함께 지워진다. 계정을 지우면 타이머와 문의 기록까지 함께 지워진다.
- **저장하는 방법:** 저장 하나는 D1의 `batch()` 하나로 보내 전부 되거나 전부 안 되게 한다. 권한(수정 키, 또는 계정과 토큰 버전)과 값을 확인하는 조건을 저장 문장에 함께 붙인다. 바뀐 행이 없을 때만 이유를 다시 조회한다.
- 테이블을 바꿀 때는 `worker/migrations/`에 파일을 더한다. 순서는 [개발 구조와 배포](개발-구조와-배포.md)에 있다.

## 3. 테이블

```sql
CREATE TABLE accounts (
  id            TEXT    PRIMARY KEY,         -- 서버가 만든 무작위 값
  discord_id    TEXT    NOT NULL UNIQUE,
  discord_name  TEXT    NOT NULL,
  avatar_url    TEXT,                        -- 사진이 없으면 NULL
  token_version INTEGER NOT NULL DEFAULT 1,  -- 모든 기기에서 로그아웃하면 1 올린다
  created_at    INTEGER NOT NULL
);

-- 주인은 계정 또는 수정 키 중 정확히 하나다.
CREATE TABLE timers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id        TEXT    UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  edit_key          TEXT    UNIQUE,          -- 비로그인 유저의 수정 키
  create_request_id TEXT    UNIQUE,
  share_address     TEXT    UNIQUE,          -- 쓰지 않는다. 늘 NULL
  invite_code       TEXT    UNIQUE,          -- 쓰지 않는다. 늘 NULL
  share_name        TEXT,                    -- 쓰지 않는다. 늘 NULL
  created_at        INTEGER NOT NULL,
  indexed_db_error  TEXT,                    -- 브라우저에서 IndexedDB를 쓰지 못한 오류 이름
  todo_revision     TEXT,                    -- 할 일의 변경 번호. 저장한 적이 없으면 NULL
  CHECK ((account_id IS NULL) <> (edit_key IS NULL)),
  CHECK ((share_address IS NULL) = (invite_code IS NULL)),
  CHECK ((share_address IS NULL) = (share_name IS NULL)),
  CHECK (invite_code IS NULL OR account_id IS NOT NULL)
);

CREATE TABLE characters (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  timer_id          INTEGER NOT NULL REFERENCES timers(id) ON DELETE CASCADE,
  create_request_id TEXT    NOT NULL UNIQUE,
  nickname          TEXT    NOT NULL,
  sort_order        INTEGER NOT NULL,
  share_address     TEXT,                    -- 타이머 주소. 공유하지 않았으면 NULL
  invite_code       TEXT                     -- 초대 링크의 비밀 값. 공유하지 않았으면 NULL
);
CREATE INDEX characters_by_timer ON characters(timer_id);
CREATE UNIQUE INDEX characters_by_share_address ON characters(share_address);
CREATE UNIQUE INDEX characters_by_invite_code ON characters(invite_code);

-- 보는 사람은 계정 또는 비로그인 브라우저 중 정확히 하나다.
CREATE TABLE read_permissions (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  account_id   TEXT    REFERENCES accounts(id) ON DELETE CASCADE,
  guest_key    TEXT,                         -- 비로그인 브라우저의 읽기 키
  created_at   INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (guest_key IS NULL)),
  UNIQUE (account_id, character_id),
  UNIQUE (guest_key, character_id)
);
CREATE INDEX read_permissions_by_character ON read_permissions(character_id);

CREATE TABLE bosses (
  id               TEXT    PRIMARY KEY,      -- 'zakum'
  name             TEXT    NOT NULL,
  cooldown_minutes INTEGER NOT NULL CHECK (cooldown_minutes > 0),
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  entry_slots      INTEGER NOT NULL DEFAULT 1 CHECK (entry_slots > 0),  -- 입장 기록을 몇 개까지 두는지
  button_text      TEXT,                     -- 기록 버튼 문구. NULL이면 사이트의 기본 문구
  time_label       TEXT,                     -- 시각 이름. NULL이면 사이트의 기본 이름
  image            TEXT                      -- img/bosses/{image}.png. NULL이면 이모지를 보여준다
);

CREATE TABLE boss_records (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id),
  entry_no     INTEGER NOT NULL DEFAULT 1 CHECK (entry_no > 0),  -- 몇 번째 입장인지
  cleared_at   INTEGER NOT NULL,
  PRIMARY KEY (character_id, boss_id, entry_no)
) WITHOUT ROWID;

CREATE TABLE hidden_bosses (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, boss_id)
) WITHOUT ROWID;

CREATE TABLE items (
  id          TEXT    PRIMARY KEY,           -- 'pet'
  name        TEXT    NOT NULL,
  slots       INTEGER NOT NULL CHECK (slots > 0),  -- 자리 수
  named_slots INTEGER NOT NULL DEFAULT 0 CHECK (named_slots IN (0, 1)),  -- 자리마다 이름을 붙일 수 있는지
  sort_order  INTEGER NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image       TEXT                           -- img/items/{image}.png
);

CREATE TABLE item_options (
  item_id          TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  id               TEXT    NOT NULL,         -- 'water'. 아이템 칸 안에서만 겹치지 않는다
  name             TEXT    NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image            TEXT,                     -- NULL이면 아이템 칸의 그림
  PRIMARY KEY (item_id, id)
) WITHOUT ROWID;

CREATE TABLE item_slots (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  slot_no      INTEGER NOT NULL CHECK (slot_no > 0),
  name         TEXT,                         -- 펫 이름
  option_id    TEXT,                         -- 쓴 기간 선택지. 기록이 없으면 NULL
  used_at      INTEGER,                      -- 사용 시각. 기록이 없으면 NULL
  PRIMARY KEY (character_id, item_id, slot_no),
  FOREIGN KEY (item_id, option_id) REFERENCES item_options(item_id, id) ON UPDATE CASCADE,
  CHECK ((option_id IS NULL) = (used_at IS NULL)),
  CHECK (name IS NOT NULL OR used_at IS NOT NULL)
) WITHOUT ROWID;

CREATE TABLE hidden_items (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, item_id)
) WITHOUT ROWID;

-- 이벤트 목록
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

CREATE TABLE hidden_events (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  event_id     TEXT    NOT NULL REFERENCES events(id) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (character_id, event_id)
) WITHOUT ROWID;

CREATE TABLE inquiries (
  request_id TEXT    PRIMARY KEY,            -- 사이트가 만든 UUID v4
  account_id TEXT    NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  issue_url  TEXT,                           -- 만드는 중이거나 확인하지 못했으면 NULL
  created_at INTEGER NOT NULL
);
CREATE INDEX inquiries_by_account ON inquiries (account_id, created_at);
CREATE INDEX inquiries_by_time ON inquiries (created_at);
```

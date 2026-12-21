-- 테이블을 왜 이렇게 정했는지는 docs/타이머-공유-및-저장/db-schema.md에 있다.
-- 시각은 모두 유닉스 밀리초(UTC)다.

-- 보스 목록. 사라진 보스는 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE bosses (
  id               TEXT    PRIMARY KEY,      -- 'zakum'. 지금 사이트의 id를 그대로 쓴다
  name             TEXT    NOT NULL,
  cooldown_minutes INTEGER NOT NULL CHECK (cooldown_minutes > 0),  -- 분 단위. 1일은 1440, 7일은 10080
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE accounts (
  id            TEXT    PRIMARY KEY,         -- 서버가 만든 무작위 값 (L-5)
  discord_id    TEXT    NOT NULL UNIQUE,
  discord_name  TEXT    NOT NULL,
  avatar_url    TEXT,                        -- 사진이 없으면 NULL
  token_version INTEGER NOT NULL DEFAULT 1,  -- 모든 기기에서 로그아웃하면 1 올린다 (L-7)
  created_at    INTEGER NOT NULL
);

-- 주인은 계정 또는 수정 키 중 정확히 하나다.
CREATE TABLE timers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,  -- 서버 안에서만 쓰고 밖에 보내지 않는다
  account_id        TEXT    UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  edit_key          TEXT    UNIQUE,                     -- 비로그인 유저의 수정 키 (G-2)
  create_request_id TEXT    UNIQUE,                     -- 비로그인 타이머가 두 개 생기는 것을 막는다 (3.2)
  share_address     TEXT    UNIQUE,                     -- 타이머 주소. 처음 공유할 때 만든다
  invite_code       TEXT    UNIQUE,                     -- 초대 링크의 비밀 값
  share_name        TEXT,                               -- 공유받은 사람에게 보이는 이름 (S-15)
  created_at        INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (edit_key IS NULL)),
  CHECK ((share_address IS NULL) = (invite_code IS NULL)),
  CHECK ((share_address IS NULL) = (share_name IS NULL)),
  CHECK (invite_code IS NULL OR account_id IS NOT NULL) -- 비로그인 타이머는 공유할 수 없다 (G-14)
);

CREATE TABLE characters (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,  -- DB가 발급한다. 지운 번호는 다시 쓰지 않는다
  timer_id          INTEGER NOT NULL REFERENCES timers(id) ON DELETE CASCADE,
  create_request_id TEXT    NOT NULL UNIQUE,            -- 같은 캐릭터가 두 개 생기는 것을 막는다 (3.2)
  nickname          TEXT    NOT NULL,
  sort_order        INTEGER NOT NULL
);
CREATE INDEX characters_by_timer ON characters(timer_id);

-- 초기화하면 행을 지운다. 입장 가능 시각은 저장하지 않고 계산한다.
CREATE TABLE boss_records (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id),
  cleared_at   INTEGER NOT NULL,
  PRIMARY KEY (character_id, boss_id)
) WITHOUT ROWID;

-- 보는 사람은 계정 또는 비로그인 브라우저 중 정확히 하나다.
CREATE TABLE read_permissions (
  timer_id   INTEGER NOT NULL REFERENCES timers(id) ON DELETE CASCADE,
  account_id TEXT    REFERENCES accounts(id) ON DELETE CASCADE,
  guest_key  TEXT,                           -- 비로그인 브라우저가 하나씩 만드는 무작위 값
  created_at INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (guest_key IS NULL)),
  UNIQUE (account_id, timer_id),
  UNIQUE (guest_key, timer_id)
);
CREATE INDEX read_permissions_by_timer ON read_permissions(timer_id);

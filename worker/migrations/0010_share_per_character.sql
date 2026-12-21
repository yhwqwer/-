-- 공유를 캐릭터마다 한다. 규칙은 docs/타이머-공유-및-저장/multi-device-requirements.md의 6장에 있다.
-- 공유한 사람이 없을 때 바꾼다. 그전의 공유와 읽기 권한은 옮기지 않는다.

DROP TABLE read_permissions;

-- 보는 사람은 계정 또는 비로그인 브라우저 중 정확히 하나다. 캐릭터를 지우면 함께 지워진다 (S-16).
CREATE TABLE read_permissions (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  account_id   TEXT    REFERENCES accounts(id) ON DELETE CASCADE,
  guest_key    TEXT,
  created_at   INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (guest_key IS NULL)),
  UNIQUE (account_id, character_id),
  UNIQUE (guest_key, character_id)
);
CREATE INDEX read_permissions_by_character ON read_permissions(character_id);

-- 이미 있는 테이블에 UNIQUE 열을 더할 수 없어 인덱스로 막는다. 공유하지 않은 캐릭터는 둘 다 NULL이다.
ALTER TABLE characters ADD COLUMN share_address TEXT;
ALTER TABLE characters ADD COLUMN invite_code TEXT;
CREATE UNIQUE INDEX characters_by_share_address ON characters(share_address);
CREATE UNIQUE INDEX characters_by_invite_code ON characters(invite_code);

-- 예전 공유 열은 UNIQUE와 CHECK에 걸려 지울 수 없다. 비워 두고 쓰지 않는다.
UPDATE timers SET share_address = NULL, invite_code = NULL, share_name = NULL;

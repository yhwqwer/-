-- 기간제 아이템. 규칙은 docs/기간제-아이템/expiring-items-requirements.md에 있다.
-- 0007은 보스 카드 가리기의 자리다. 두 기능은 함께 배포한다.

-- 아이템 칸 목록 (I-11). 사라진 칸은 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE items (
  id          TEXT    PRIMARY KEY,
  name        TEXT    NOT NULL,
  slots       INTEGER NOT NULL CHECK (slots > 0),
  named_slots INTEGER NOT NULL DEFAULT 0 CHECK (named_slots IN (0, 1)),  -- 자리마다 이름을 붙일 수 있는지 (I-9)
  sort_order  INTEGER NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image       TEXT
);

-- 아이템 칸의 기간 선택지 (I-2). 기간을 바꾸면 이미 쓴 기록의 끝나는 시각도 바뀐다 (I-12).
CREATE TABLE item_options (
  item_id          TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  id               TEXT    NOT NULL,
  name             TEXT    NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image            TEXT,
  PRIMARY KEY (item_id, id)
) WITHOUT ROWID;

-- 자리 하나에 사용 기록과 이름을 함께 둔다. 기록을 지워도 이름은 남고 (I-10), 둘 다 없으면 행을 지운다.
CREATE TABLE item_slots (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  slot_no      INTEGER NOT NULL CHECK (slot_no > 0),
  name         TEXT,
  option_id    TEXT,
  used_at      INTEGER,
  PRIMARY KEY (character_id, item_id, slot_no),
  FOREIGN KEY (item_id, option_id) REFERENCES item_options(item_id, id) ON UPDATE CASCADE,
  CHECK ((option_id IS NULL) = (used_at IS NULL)),
  CHECK (name IS NOT NULL OR used_at IS NOT NULL)
) WITHOUT ROWID;

-- 가린 아이템 칸만 적는다 (I-15). 가리기는 보스 카드 가리기와 함께 구현한다.
CREATE TABLE hidden_items (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, item_id)
) WITHOUT ROWID;

-- 처음 넣는 아이템 (요구사항 3장)
INSERT INTO items (id, name, slots, named_slots, sort_order, image) VALUES
  ('pet', '펫', 3, 1, 10, 'water'),
  ('msw-ring', 'MSW 아바타 코디 반지', 1, 0, 20, 'msw-ring-30'),
  ('pendant-slot', '펜던트 슬롯 늘리기', 1, 0, 30, 'pendant-slot');
INSERT INTO item_options (item_id, id, name, duration_minutes, sort_order, image) VALUES
  ('pet', 'water', '생명의 물', 43200, 1, 'water'),
  ('pet', 'premium-water', '프리미엄 생명의 물', 129600, 2, 'premium-water'),
  ('msw-ring', '30d', '30일권', 43200, 1, 'msw-ring-30'),
  ('msw-ring', '90d', '90일권', 129600, 2, 'msw-ring-90'),
  ('pendant-slot', '30d', '30일권', 43200, 1, 'pendant-slot');

-- 예전 펫 카드의 기록을 펫 칸으로 옮긴다 (I-20). pet1은 1번 자리의 생명의 물, premiumpet1은 1번 자리의 프리미엄이다.
-- 같은 번호에 둘 다 있으면 나중에 쓴 쪽을 남긴다 (I-21). 시각까지 같으면 프리미엄을 남긴다.
-- 이 규칙은 기존 기록 옮기기(worker/src/item/sql.ts의 legacyPetSlots)와 같다.
INSERT INTO item_slots (character_id, item_id, slot_no, option_id, used_at)
SELECT character_id, 'pet', slot_no, option_id, cleared_at FROM (
  SELECT character_id, cleared_at,
    CAST(substr(boss_id, -1) AS INTEGER) AS slot_no,
    CASE WHEN boss_id LIKE 'premium%' THEN 'premium-water' ELSE 'water' END AS option_id,
    ROW_NUMBER() OVER (PARTITION BY character_id, substr(boss_id, -1) ORDER BY cleared_at DESC, boss_id DESC) AS latest
  FROM boss_records
  WHERE boss_id IN ('pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3') AND entry_no = 1
)
WHERE latest = 1;

-- 예전 펫 카드는 보스 목록에서 뺀다 (I-23). 기록은 지우지 않는다.
UPDATE bosses SET is_active = 0 WHERE id IN ('pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3');

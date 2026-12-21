# DB 스키마

> 상태: 초안 v25 (2026-12-22)
> 기준: [요구사항 초안 v52](multi-device-requirements.md), [보스 기록 개선](../보스-기록-개선/boss-record-requirements.md) 초안 v11, [보스 카드 가리기](../보스-카드-가리기/hide-cards-requirements.md) 초안 v3, [기간제 아이템](../기간제-아이템/expiring-items-requirements.md) 초안 v5
> DB는 Cloudflare D1(SQLite)이다. T-1, U-2, "3.2" 같은 표시는 요구사항 문서의 항목과 절 번호다. B-2 같은 표시는 보스 기록 개선, H-1은 보스 카드 가리기, I-1은 기간제 아이템 요구사항의 항목이다.

## 1. 한눈에 보기

```mermaid
erDiagram
  accounts ||--o| timers : "타이머를 하나 가진다"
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
  characters ||--o{ read_permissions : "볼 수 있는 사람"
  accounts ||--o{ read_permissions : "공유받은 캐릭터"
```

| 테이블 | 한 행의 뜻 | 쓰는 단계 |
|---|---|---|
| `bosses` | 보스 하나. 예전의 펫 카드 6개는 사용하지 않는 보스로 남는다(I-23). | 1단계 |
| `timers` | 한 유저의 내 타이머 | 1단계 |
| `characters` | 캐릭터 하나 | 1단계 |
| `boss_records` | 캐릭터 하나가 보스 하나에 마지막으로 들어간 시각. 입장마다 따로 도는 보스는 입장마다 한 행이다(B-2). | 1단계 |
| `hidden_bosses` | 캐릭터 하나가 가린 보스 하나(H-1) | 보스 카드 가리기 |
| `items` | 아이템 칸 하나. 펫, 코디 반지, 펜던트 슬롯 늘리기 | 기간제 아이템 |
| `item_options` | 아이템 칸 하나의 기간 선택지 하나. 생명의 물(30일) 같은 것 | 기간제 아이템 |
| `item_slots` | 캐릭터 하나의 아이템 칸 자리 하나. 사용 기록과 펫 이름을 함께 둔다. | 기간제 아이템 |
| `hidden_items` | 캐릭터 하나가 가린 아이템 칸 하나(I-15) | 기간제 아이템 |
| `accounts` | 디스코드로 로그인한 계정 하나 | 2단계 |
| `read_permissions` | 공유한 캐릭터 하나를 볼 수 있는 사람 하나 | 3단계 |

## 2. 테이블

```sql
-- 보스 목록. 사라진 보스는 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE bosses (
  id               TEXT    PRIMARY KEY,      -- 'zakum'. 지금 사이트의 id를 그대로 쓴다
  name             TEXT    NOT NULL,
  cooldown_minutes INTEGER NOT NULL CHECK (cooldown_minutes > 0),  -- 분 단위. 1일은 1440, 7일은 10080
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  entry_slots      INTEGER NOT NULL DEFAULT 1 CHECK (entry_slots > 0),  -- 입장 기록을 몇 개까지 두는지 (B-9). 입장마다 따로 도는 보스만 2 이상
  button_text      TEXT,                     -- 기록 버튼 문구 (B-11). NULL이면 사이트의 기본 문구
  time_label       TEXT,                     -- 시각 이름 (B-12). NULL이면 사이트의 기본 이름
  image            TEXT                      -- 그림 이름 (B-14). 사이트의 img/bosses/{image}.png. NULL이면 이름 끝의 이모지를 보여준다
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
  share_address     TEXT    UNIQUE,                     -- 쓰지 않는다. 공유 값은 characters에 있다 (0010부터 늘 NULL)
  invite_code       TEXT    UNIQUE,                     -- 쓰지 않는다 (0010부터 늘 NULL)
  share_name        TEXT,                               -- 쓰지 않는다 (0010부터 늘 NULL)
  indexed_db_error  TEXT,                               -- 브라우저에서 IndexedDB를 쓰지 못한 오류 이름. 쓸 수 있으면 NULL
  created_at        INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (edit_key IS NULL)),
  CHECK ((share_address IS NULL) = (invite_code IS NULL)),
  CHECK ((share_address IS NULL) = (share_name IS NULL)),
  CHECK (invite_code IS NULL OR account_id IS NOT NULL)
);

CREATE TABLE characters (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,  -- DB가 발급한다. 지운 번호는 다시 쓰지 않는다
  timer_id          INTEGER NOT NULL REFERENCES timers(id) ON DELETE CASCADE,
  create_request_id TEXT    NOT NULL UNIQUE,            -- 같은 캐릭터가 두 개 생기는 것을 막는다 (3.2)
  nickname          TEXT    NOT NULL,
  sort_order        INTEGER NOT NULL,
  share_address     TEXT,                               -- 타이머 주소. 처음 공유할 때 만든다
  invite_code       TEXT                                -- 초대 링크의 비밀 값. share_address와 함께 채운다
);
CREATE INDEX characters_by_timer ON characters(timer_id);
CREATE UNIQUE INDEX characters_by_share_address ON characters(share_address);
CREATE UNIQUE INDEX characters_by_invite_code ON characters(invite_code);

-- 초기화하면 행을 지운다. 입장 가능 시각은 저장하지 않고 계산한다.
CREATE TABLE boss_records (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id),
  entry_no     INTEGER NOT NULL DEFAULT 1 CHECK (entry_no > 0),  -- 몇 번째 입장인지. 1부터
  cleared_at   INTEGER NOT NULL,
  PRIMARY KEY (character_id, boss_id, entry_no)
) WITHOUT ROWID;

-- 가린 보스만 적는다. 다시 보이면 행을 지운다 (H-13).
CREATE TABLE hidden_bosses (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, boss_id)
) WITHOUT ROWID;

-- 아이템 칸 목록 (I-11). 보스처럼 사라진 칸은 지우지 않고 is_active를 0으로 바꾼다.
CREATE TABLE items (
  id          TEXT    PRIMARY KEY,           -- 'pet', 'msw-ring', 'pendant-slot'
  name        TEXT    NOT NULL,
  slots       INTEGER NOT NULL CHECK (slots > 0),  -- 자리 수. 펫은 3
  named_slots INTEGER NOT NULL DEFAULT 0 CHECK (named_slots IN (0, 1)),  -- 자리마다 이름을 붙일 수 있는지 (I-9). 펫만 1
  sort_order  INTEGER NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image       TEXT                           -- 그림 이름. 사이트의 img/items/{image}.png
);

-- 아이템 칸의 기간 선택지 (I-2). 기간을 바꾸면 이미 쓴 기록의 끝나는 시각도 바뀐다 (I-12).
CREATE TABLE item_options (
  item_id          TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  id               TEXT    NOT NULL,         -- 'water', 'premium-water', '30d'. 아이템 칸 안에서만 겹치지 않는다
  name             TEXT    NOT NULL,         -- '생명의 물', '90일권'
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),  -- 30일은 43200, 90일은 129600
  sort_order       INTEGER NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  image            TEXT,                     -- 버튼과 사용 기록에 보이는 그림. NULL이면 아이템 칸의 그림
  PRIMARY KEY (item_id, id)
) WITHOUT ROWID;

-- 자리 하나에 사용 기록과 이름을 함께 둔다. 기록을 지워도 이름은 남는다 (I-10).
-- 기록도 이름도 없는 자리는 행을 지운다.
CREATE TABLE item_slots (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  slot_no      INTEGER NOT NULL CHECK (slot_no > 0),  -- 몇 번째 자리인지. 1부터
  name         TEXT,                         -- 펫 이름 (I-9). 없으면 NULL
  option_id    TEXT,                         -- 쓴 기간 선택지. 기록이 없으면 NULL
  used_at      INTEGER,                      -- 사용 시각. 기록이 없으면 NULL
  PRIMARY KEY (character_id, item_id, slot_no),
  FOREIGN KEY (item_id, option_id) REFERENCES item_options(item_id, id) ON UPDATE CASCADE,
  CHECK ((option_id IS NULL) = (used_at IS NULL)),
  CHECK (name IS NOT NULL OR used_at IS NOT NULL)
) WITHOUT ROWID;

-- 가린 아이템 칸만 적는다. 가린 보스(hidden_bosses)와 같다.
CREATE TABLE hidden_items (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id      TEXT    NOT NULL REFERENCES items(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, item_id)
) WITHOUT ROWID;

-- 보는 사람은 계정 또는 비로그인 브라우저 중 정확히 하나다.
CREATE TABLE read_permissions (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  account_id TEXT    REFERENCES accounts(id) ON DELETE CASCADE,
  guest_key  TEXT,                           -- 비로그인 브라우저가 하나씩 만드는 무작위 값
  created_at INTEGER NOT NULL,
  CHECK ((account_id IS NULL) <> (guest_key IS NULL)),
  UNIQUE (account_id, character_id),
  UNIQUE (guest_key, character_id)
);
CREATE INDEX read_permissions_by_character ON read_permissions(character_id);
```

시각은 모두 유닉스 밀리초(UTC)로 저장한다. 지금 `localStorage`에 있는 형식과 같다.

## 3. 이렇게 정한 이유

- **입장 기록마다 한 행:** 서로 다른 보스나 입장을 동시에 저장해도 둘 다 남는다(T-6). 같은 입장은 나중에 저장한 값이 남는다. 몇 번째 입장인지를 기본 키에 넣었으므로, 같은 저장이 두 번 와도 덮어쓸 뿐 입장이 두 번으로 세어지지 않는다(3.2).
- **입장 기록 수, 기록 버튼 문구, 시각 이름을 `bosses`에 둔다:** 패치에 데이터만 바꿔 대응한다(7장, B-9). 문구와 시각 이름은 대부분의 보스가 기본값을 쓰므로 NULL로 두고, 기본값은 사이트에 한 번만 적는다.
- **입장 기록 수를 넘는 기록은 지우지 않는다:** 입장 기록 수를 줄여도 행은 그대로 두고, 불러올 때와 저장할 때 뺀다(B-10). 다시 늘리면 그대로 보인다.
- **이미 있는 `boss_records`는 새로 만들어 옮긴다:** SQLite는 기본 키를 바꿀 수 없다. 옮길 때 지금 있는 기록은 모두 첫 번째 입장 기록이 된다(B-7).
- **가린 보스마다 한 행:** 캐릭터 행에 가린 보스 목록을 JSON으로 두면 불러올 때 더 읽는 행이 없다. 하지만 보스를 나누거나 합치는 마이그레이션에서 모든 캐릭터의 JSON을 직접 고쳐야 하고, 빠뜨려도 DB가 알려주지 않는다. 행으로 두면 외래 키가 없는 보스를 막고, 캐릭터를 지우면 함께 지운다(H-16). 대신 불러올 때 캐릭터 수와 가린 보스 수만큼 행을 더 읽는다. 캐릭터 6개가 5개씩 가리면 36행이다(요구사항 4장).
- **가린 보스는 불러올 때 사용 중인 보스로 거르지 않는다:** 거르려면 가린 보스마다 `bosses`의 행을 한 번 더 읽는다. 사이트는 보스 목록에 없는 id를 무시하므로 그대로 보낸다. 빠진 보스의 행도 지우지 않으므로, 다시 들어오면 가린 그대로다(H-14).
- **아이템 칸을 보스와 다른 테이블에 둔다:** 보스는 주기가 하나지만, 아이템 칸은 자리마다 기간 선택지 중 하나를 골라 쓴다. `bosses`에 넣으면 보스에는 없는 선택지 열이 생기고, 예전에 열어 둔 탭이 아이템 칸을 보스 카드로 그린다. 따로 두면 예전 탭에는 아이템 칸이 보이지 않을 뿐이다.
- **기간 선택지를 행으로 둔다:** 펫은 두 개, 펜던트는 하나처럼 칸마다 개수가 다르다. 선택지를 더하거나 기간을 바꾸는 것도 데이터만 바꾼다(I-11, I-12). 선택지 id는 칸 안에서만 겹치지 않으면 되므로 `(item_id, id)`를 기본 키로 한다. 사용 기록은 이 둘을 함께 외래 키로 걸어, 다른 칸의 선택지를 쓴 기록을 DB가 막는다.
- **끝나는 시각은 저장하지 않는다:** 사용 시각과 선택지만 두고, 끝나는 시각은 사이트가 그 선택지의 기간으로 계산한다. 기간을 바꾸면 끝나는 시각도 바뀐다(I-12). 보스의 입장 가능 시각과 같다.
- **사용 기록과 펫 이름을 한 행에 둔다:** 따로 두면 불러올 때 캐릭터 수만큼 행을 한 번 더 읽는다. 기록을 지우면 `option_id`와 `used_at`만 비우고, 이름도 없으면 행을 지운다. 기록과 이름은 서로 다른 열이라, 한 기기에서 기록하고 다른 기기에서 이름을 바꿔도 둘 다 남는다(T-6).
- **이름을 붙일 수 있는지를 `items`에 둔다:** 지금은 펫만 붙인다(I-9). 사이트가 'pet'이라는 id를 알 필요가 없다.
- **사용하지 않는 아이템 칸과 선택지의 기록도 지우지 않는다:** 다시 쓰면 그대로 보인다(I-13). 불러올 때 거르지 않고 모두 보낸다. 거르려면 기록마다 `item_options` 행을 한 번 더 읽는다. 사이트는 목록에 없는 칸과 선택지의 기록을 무시한다.
- **가린 아이템 칸은 `hidden_items`에 따로 둔다:** `hidden_bosses`의 외래 키는 `bosses`를 가리킨다. 한 테이블에 두면 외래 키를 걸 수 없다.
- **예전 펫 카드의 기록은 옮긴 뒤에도 지우지 않는다:** `boss_records`의 펫 기록은 사용하지 않는 보스의 기록으로 남는다. 불러올 때 빠지므로 보이지 않는다. 옮기는 데 문제가 있으면 다시 옮길 수 있다.
- **캐릭터 ID는 DB가 발급한다:** ID 하나로 캐릭터를 찾는다. `boss_records`에는 `timer_id`를 두지 않는다. 캐릭터를 알면 타이머도 알 수 있기 때문이다.
- **캐릭터 ID만 믿지 않는다:** 1씩 늘어나는 번호라 남의 ID를 쉽게 짐작할 수 있다. 저장하고 지울 때마다 **그 캐릭터가 요청한 사람의 타이머에 속하는지** 같은 문장에서 확인한다.
- **`characters.create_request_id`:** 캐릭터를 추가하는 요청이 두 번 와도 캐릭터가 하나만 생긴다. 브라우저가 만들고, 다시 보낼 때 같은 값을 쓴다. 모두 UUID v4라서 유저끼리 겹치지 않으므로 테이블 전체에서 `UNIQUE`로 한다. 타이머 안에서만 `UNIQUE`로 하면 여러 유저가 같은 값을 가질 수 있어, SQL에서 조건 하나를 빠뜨렸을 때 남의 기록이 바뀐다.
- **`characters`의 `timer_id` 인덱스:** 타이머를 불러오거나 저장할 때마다 그 타이머의 캐릭터를 찾는 데 쓴다. 캐릭터를 만들 때 쓰는 행이 하나 늘지만, 기록을 저장할 때는 늘지 않는다.
- **`AUTOINCREMENT`:** 지운 캐릭터의 번호를 새 캐릭터에 다시 쓰지 않는다. 다시 쓰면 다른 기기가 지워진 캐릭터에 보낸 기록이 새 캐릭터에 저장될 수 있다(T-12).
- **`boss_records`의 기본 키와 `WITHOUT ROWID`:** 한 캐릭터의 기록이 모여 있다. 별도 인덱스가 없어 저장할 때 쓰는 행도 줄어든다.
- **캐릭터 번호와 타이머 주소를 나눈다:** 공유 초기화(S-4)는 주소를 바꿔야 한다. 캐릭터 번호를 주소로 쓰면 그 캐릭터의 모든 기록의 번호까지 바꿔야 한다.
- **공유 값을 `characters`에 둔다:** 캐릭터마다 공유한다(S-1). 캐릭터 하나에 주소와 초대 링크가 하나씩이라 테이블을 따로 두지 않는다. 캐릭터를 지우면 공유 값과 읽기 권한이 함께 지워진다(S-16). 공유하지 않은 캐릭터는 두 열이 NULL이다. 이미 있는 테이블에 `UNIQUE` 열을 더할 수 없어 `UNIQUE` 인덱스로 겹치지 않게 한다.
- **비로그인 타이머의 캐릭터는 공유하지 않는다(G-14):** 테이블을 건너는 조건은 `CHECK`로 적을 수 없다. 공유 값을 채우는 SQL이 로그인한 계정의 타이머에 속한 캐릭터만 고친다.
- **`timers`의 예전 공유 열은 남긴다:** SQLite는 `UNIQUE`나 `CHECK`에 걸린 열을 지울 수 없다. `timers`를 새로 만들어 옮기려면 이 테이블을 가리키는 테이블도 함께 손대야 해서, 비워 두고 쓰지 않는다.
- **수정 키와 초대 값은 그대로 저장한다:** 같은 요청이 다시 오면 수정 키를 다시 돌려줘야 하고(3.2), 공유 화면을 열 때마다 초대 링크를 보여줘야 한다(S-8). DB가 유출되면 이 값들도 드러난다는 점은 받아들인다.
- **`timers`의 `UNIQUE`:** 중복을 막는 동시에 그 값으로 타이머를 찾는 데 쓴다. 인덱스는 타이머 하나에 약 150바이트로, 1,000개에 약 0.15MB다(무료 DB 하나는 500MB). 기록을 저장할 때는 `timers`를 고치지 않으므로 쓰기도 늘지 않는다.
- **닉네임은 항상 저장한다:** 유저가 바꾸지 않고 추가한 "닉네임3"도 그대로 저장한다. 앞의 캐릭터를 지워도 이름이 바뀌지 않는다.
- **처리한 요청을 저장하는 테이블은 두지 않는다:** 막을 수 있는 것은 자동으로 다시 보내는 약 10초 사이에 다른 기기가 같은 기록을 바꾼 경우뿐인데, 저장할 때마다 쓰는 행이 두 배가 된다.
- **개수와 길이 제한은 DB에 적지 않는다:** 24개, 20자는 `js/timer-rules.js`에만 두고 서버가 검사한다. 값을 바꿀 때 테이블을 고치지 않아도 된다.
- **`timers.indexed_db_error`:** 통계에만 쓴다. `IndexedDB`를 쓰지 못하는 유저가 얼마나 있는지 보고, 지금처럼 `localStorage`로 대신해도 되는지 정하려는 것이다.
- **처음부터 테이블을 모두 만든다:** SQLite는 이미 있는 테이블에 `UNIQUE` 열을 추가할 수 없어, 나중에 바꾸려면 테이블을 새로 만들어 옮겨야 한다.

## 4. 동작별로 바뀌는 것

| 동작 | DB에서 하는 일 |
|---|---|
| 불러오기 | 사용 중인 보스의 기록 중 입장 번호가 그 보스의 `entry_slots` 이하인 것만 보낸다(B-10). 가린 보스는 거르지 않고 모두 보낸다(H-14). 사용 중인 아이템 칸과 선택지를 보내고, `item_slots`와 `hidden_items`는 거르지 않고 모두 보낸다(I-13). |
| 기록 버튼, 과거 시간 입력 | `boss_records`의 그 입장 행에 넣거나 덮어쓴다. 입장 번호가 그 보스의 `entry_slots`보다 크면 넣지 않는다. |
| 가리기 | `hidden_bosses`에 그 캐릭터와 보스의 행을 넣는다. 이미 있으면 그대로 둔다(H-9). 사용 중인 보스가 아니면 넣지 않는다(H-15). |
| 다시 보이기 | `hidden_bosses`에서 그 행을 지운다. 이미 없으면 그대로 둔다(H-9). |
| 아이템 칸 가리기, 다시 보이기 | `hidden_items`에 넣거나 지운다. 가리기와 다시 보이기와 같다. |
| 아이템 사용 기록 | `item_slots`의 그 자리 행에 `option_id`와 `used_at`을 넣거나 덮어쓴다. 이름은 건드리지 않는다. 사용 중인 칸과 선택지가 아니거나 자리 번호가 `slots`보다 크면 넣지 않는다. |
| 아이템 기록 지우기 | 그 자리의 `option_id`와 `used_at`을 비우고, 이름도 없으면 행을 지운다(I-10). 행이 없으면 그대로 둔다. |
| 펫 이름 바꾸기 | 그 자리 행의 `name`만 넣거나 덮어쓴다. 이름을 지우면 `name`을 비우고, 기록도 없으면 행을 지운다. `named_slots`가 1인 칸만 바꾼다. |
| 초기화 | `boss_records`에서 그 입장의 행을 지운다. 모두 초기화는 그 보스의 행 중 입장 번호가 `entry_slots` 이하인 것을 모두 지운다(B-4, B-10). |
| 캐릭터 추가 | `characters`에 맨 뒤 순서로 넣고, 발급된 캐릭터 ID를 돌려준다. 같은 `create_request_id`가 이미 있으면 새로 넣지 않고 닉네임만 바꾼다. 이미 24개면 넣지 않는다. |
| 캐릭터 삭제 | `characters`의 행을 지운다. 기록, 가린 보스, 아이템 칸의 자리와 가린 아이템 칸, 읽기 권한이 함께 지워진다(H-16, S-16). |
| 기존 기록 옮기기 (브라우저 → 서버, 처음 한 번) | 전체를 JSON 하나로 받아 `json_each`로 캐릭터와 기록을 두 문장으로 넣는다. D1은 문장 하나에 값을 100개까지만 받기 때문이다. 브라우저가 만든 `create_request_id`로 기록과 캐릭터를 짝짓는다. 보낸 캐릭터가 하나라도 이미 있거나 넣은 뒤 24개를 넘으면 캐릭터와 기록을 하나도 넣지 않는다. 내 타이머에 있는 것이면 이미 옮긴 것이므로 성공으로 답하고, 나머지는 거절한다. 기록은 바로 앞 문장이 캐릭터를 넣었을 때만(`changes()`) 넣는다. 예전 사이트의 기록은 보스마다 하나이므로 첫 번째 입장으로 넣는다(B-7). 예전 펫 카드의 기록은 `item_slots`의 펫 자리로 넣는다. 같은 번호에 둘 다 있으면 사용 시각이 늦은 쪽을 넣는다(I-21, I-22). |
| 로그인 | 계정을 만들거나 이름과 사진을 갱신하고, 같은 트랜잭션에서 타이머와 읽기 권한을 옮긴다. |
| 로그인 중 타이머 옮기기 | 계정에 타이머가 없으면 `account_id`를 채우고 `edit_key`를 비운다. 캐릭터와 기록은 건드리지 않는다. 계정에 타이머는 있지만 캐릭터가 없으면 아래의 합치기처럼 옮긴다. 양쪽에 모두 캐릭터가 있으면 바꾸지 않는다(U-2). |
| 기록 합치기 | 양쪽을 더해 24개를 넘으면 아무것도 바꾸지 않고, 지워야 하는 개수를 돌려준다(5.3). 넘지 않으면 비로그인 타이머의 `characters`를 모두 계정의 타이머로 옮기고(`timer_id`를 바꾼다), 비로그인 타이머를 지운다. 기록, 가린 보스, 아이템 칸의 자리와 가린 아이템 칸은 캐릭터를 따라온다(H-17). `create_request_id`는 그대로 두고, `sort_order`는 계정의 캐릭터 뒤로 민다. |
| 기록을 합치지 않기 | 비로그인 타이머를 지운다. 캐릭터와 기록이 함께 지워진다. |
| 처음 공유하기 | 그 캐릭터의 `share_address`, `invite_code`를 채운다. 캐릭터를 고르지 않았으면 첫 캐릭터이고, 캐릭터가 없으면 첫 캐릭터를 만든다(S-1). |
| 초대 링크 새로 만들기 | 그 캐릭터의 `invite_code`만 바꾼다. |
| 공유 초기화 | 그 캐릭터의 `share_address`와 `invite_code`를 바꾸고 그 캐릭터의 `read_permissions`를 지운다. |
| 공유받은 목록에서 지우기 | 내 `read_permissions` 행을 지운다. 다시 보려면 초대 링크가 필요하다. |
| 로그인 중 읽기 권한 옮기기 | `guest_key`를 `account_id`로 바꾼다. 계정에 이미 있는 것과 내 캐릭터에 대한 것은 지운다. |
| 탈퇴 | `accounts`의 행을 지운다. 타이머, 기록, 권한이 함께 지워진다. |

### 기간제 아이템을 넣는 마이그레이션

보스 카드 가리기와 함께 배포한다. 한 마이그레이션 파일에서 다음을 순서대로 한다.

1. 네 테이블을 만들고, 처음 넣는 아이템 칸 세 개와 선택지 다섯 개를 넣는다(요구사항 3장 "처음 넣는 아이템").
2. `boss_records`의 펫 기록을 `item_slots`로 옮긴다. `pet1`~`pet3`은 n번째 자리의 `water`, `premiumpet1`~`premiumpet3`은 `premium-water`다. 같은 캐릭터의 같은 번호에 둘 다 있으면 `cleared_at`이 늦은 쪽을 넣는다(I-20, I-21).
3. 펫 보스 여섯 개의 `is_active`를 0으로 바꾼다(I-23). 기록은 지우지 않는다.

**저장하는 방법:** 저장 하나는 D1의 `batch()` 하나로 보내 전부 되거나 전부 안 되게 한다. 권한(수정 키, 또는 계정과 토큰 버전), 보스, 시각을 확인하는 조건을 저장 문장에 함께 붙인다. 바뀐 행이 없으면 거절한 것이고, 이때만 이유를 다시 조회한다. 이미 지운 것을 다시 지우는 요청은 바뀐 행이 없어도 성공이다(3.3).

### 공유를 캐릭터 단위로 바꾸는 마이그레이션

공유한 사람이 없을 때 바꾼다. 그전의 공유는 옮기지 않는다.

1. `read_permissions`를 지우고 `character_id`로 다시 만든다.
2. `characters`에 `share_address`, `invite_code` 열과 `UNIQUE` 인덱스를 더한다.
3. `timers`의 `share_address`, `invite_code`, `share_name`을 모두 비운다.

배포할 때 마이그레이션을 먼저 적용한다. 새 서버가 올라가기 전까지는 예전 서버의 로그인과 공유받은 타이머 열기가 실패한다. 서버 배포가 실패하면 다시 배포할 때까지 계속 실패하므로, 개발 환경에서 먼저 확인한다.

### IndexedDB를 쓰지 못하는 유저 세기

```sql
SELECT indexed_db_error, COUNT(*) AS timers,
  ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2) AS percent
FROM timers
WHERE create_request_id IS NOT NULL
GROUP BY indexed_db_error;
```

`worker/`에서 `npx wrangler d1 execute <DB 이름> --remote --command "..."`로 실행하거나 Cloudflare 화면의 D1 콘솔에 붙여 넣는다. `indexed_db_error`가 `NULL`인 줄이 정상인 브라우저다. 로그인하지 않고 만든 타이머만 세므로 대략의 값이다. 아래는 빠진다.

- 계정에 이미 타이머가 있어서 합치거나 지운 비로그인 타이머
- 초대 링크로 보기만 하는 유저, 처음부터 로그인해서 쓴 유저

## 5. 확인한 것

- SQLite에서 위 테이블을 만들고 테스트 시나리오 중 DB에 걸린 것(106, 112, 116, 121, 126, 135, 141, 142, 143, 153, 155, 201, 202, 203, 204, 205, 206, 210, 223, 241, 243, 244, 246, 248, 303, 307, 309)을 SQL로 실행해 확인했다. 다른 유저의 캐릭터 ID로 요청하는 경우(134)도 확인했다. 로그인은 중간에 멈추면 전부 취소되는 것까지 확인했다. 모든 단계의 동작은 내 컴퓨터에서 실행하는 D1으로도 확인했다(`worker/tests/`). Cloudflare에 만든 D1에서는 아직 확인하지 않았다.
- 기간제 아이템을 더하면 불러올 때 더 읽는 행은 아이템 칸 수와 선택지 수(지금 8행), 캐릭터 수의 두 배, 기록이나 이름이 있는 자리 수, 가린 아이템 칸 수다. 캐릭터 6개가 펫 3마리를 모두 쓰면 8 + 12 + 18 = 38행쯤이다. 예전 펫 보스 여섯 개의 기록이 빠지므로 그만큼은 줄어든다.
- 저장 하나에 쓰는 행은 **1행**이 될 것으로 본다. 그러면 무료 한도(하루 10만 행)로 하루 약 10만 번 저장할 수 있다. 개발용 D1을 만든 뒤 실제 값을 확인한다.

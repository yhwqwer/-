# 기간제 아이템 DB 스키마

> 상태: 초안 v1 (2026-12-25)
> 기준: [기간제 아이템 요구사항 초안 v7](expiring-items-requirements.md)
> 지금 DB 전체는 [전체 DB 스키마](../db-schema.md)에 있다.
> I-1 같은 표시는 요구사항의 항목이다. T-6은 타이머 공유 및 저장 요구사항, H-9는 보스 카드 가리기 요구사항의 항목이다.

## 1. 테이블

| 테이블 | 한 행의 뜻 |
|---|---|
| `items` | 아이템 칸 하나. 펫, 코디 반지, 펜던트 슬롯 늘리기 |
| `item_options` | 아이템 칸 하나의 기간 선택지 하나. 생명의 물(30일) 같은 것 |
| `item_slots` | 캐릭터 하나의 아이템 칸 자리 하나. 사용 기록과 펫 이름을 함께 둔다. |
| `hidden_items` | 캐릭터 하나가 가린 아이템 칸 하나(I-15) |

예전의 펫 카드 6개는 `bosses`에 사용하지 않는 보스로 남는다(I-23).

```sql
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
```

## 2. 이렇게 정한 이유

- **아이템 칸을 보스와 다른 테이블에 둔다:** 보스는 주기가 하나지만, 아이템 칸은 자리마다 기간 선택지 중 하나를 골라 쓴다. `bosses`에 넣으면 보스에는 없는 선택지 열이 생기고, 예전에 열어 둔 탭이 아이템 칸을 보스 카드로 그린다. 따로 두면 예전 탭에는 아이템 칸이 보이지 않을 뿐이다.
- **기간 선택지를 행으로 둔다:** 펫은 두 개, 펜던트는 하나처럼 칸마다 개수가 다르다. 선택지를 더하거나 기간을 바꾸는 것도 데이터만 바꾼다(I-11, I-12). 선택지 id는 칸 안에서만 겹치지 않으면 되므로 `(item_id, id)`를 기본 키로 한다. 사용 기록은 이 둘을 함께 외래 키로 걸어, 다른 칸의 선택지를 쓴 기록을 DB가 막는다.
- **끝나는 시각은 저장하지 않는다:** 사용 시각과 선택지만 두고, 끝나는 시각은 사이트가 그 선택지의 기간으로 계산한다. 기간을 바꾸면 끝나는 시각도 바뀐다(I-12). 보스의 입장 가능 시각과 같다.
- **사용 기록과 펫 이름을 한 행에 둔다:** 따로 두면 불러올 때 캐릭터 수만큼 행을 한 번 더 읽는다. 기록을 지우면 `option_id`와 `used_at`만 비우고, 이름도 없으면 행을 지운다. 기록과 이름은 서로 다른 열이라, 한 기기에서 기록하고 다른 기기에서 이름을 바꿔도 둘 다 남는다(T-6).
- **이름을 붙일 수 있는지를 `items`에 둔다:** 지금은 펫만 붙인다(I-9). 사이트가 'pet'이라는 id를 알 필요가 없다.
- **사용하지 않는 아이템 칸과 선택지의 기록도 지우지 않는다:** 다시 쓰면 그대로 보인다(I-13). 불러올 때 거르지 않고 모두 보낸다. 거르려면 기록마다 `item_options` 행을 한 번 더 읽는다. 사이트는 목록에 없는 칸과 선택지의 기록을 무시한다.
- **가린 아이템 칸은 `hidden_items`에 따로 둔다:** `hidden_bosses`의 외래 키는 `bosses`를 가리킨다. 한 테이블에 두면 외래 키를 걸 수 없다.
- **예전 펫 카드의 기록은 옮긴 뒤에도 지우지 않는다:** `boss_records`의 펫 기록은 사용하지 않는 보스의 기록으로 남는다. 불러올 때 빠지므로 보이지 않는다. 옮기는 데 문제가 있으면 다시 옮길 수 있다.

## 3. 동작별로 바뀌는 것

| 동작 | DB에서 하는 일 |
|---|---|
| 불러오기 | 사용 중인 아이템 칸과 선택지를 보내고, `item_slots`와 `hidden_items`는 거르지 않고 모두 보낸다(I-13). |
| 아이템 칸 가리기, 다시 보이기 | `hidden_items`에 넣거나 지운다. [가린 보스](../보스-카드-가리기/db-schema.md)와 같다. 사용 중인 칸만 가릴 수 있다. |
| 아이템 사용 기록 | `item_slots`의 그 자리 행에 `option_id`와 `used_at`을 넣거나 덮어쓴다. 이름은 건드리지 않는다. 사용 중인 칸과 선택지가 아니거나 자리 번호가 `slots`보다 크면 넣지 않는다. |
| 아이템 기록 지우기 | 그 자리의 `option_id`와 `used_at`을 비우고, 이름도 없으면 행을 지운다(I-10). 행이 없으면 그대로 둔다. |
| 펫 이름 바꾸기 | 그 자리 행의 `name`만 넣거나 덮어쓴다. 이름을 지우면 `name`을 비우고, 기록도 없으면 행을 지운다. `named_slots`가 1인 칸만 바꾼다. |
| 캐릭터 삭제 | 아이템 칸의 자리와 가린 아이템 칸이 함께 지워진다. |
| 기록 합치기 | 아이템 칸의 자리와 가린 아이템 칸은 캐릭터를 따라온다. |
| 기존 기록 옮기기 (브라우저 → 서버, 처음 한 번) | 예전 펫 카드의 기록은 `item_slots`의 펫 자리로 넣는다. 같은 번호에 둘 다 있으면 사용 시각이 늦은 쪽을 넣는다(I-21, I-22). |

## 4. 마이그레이션

보스 카드 가리기와 함께 배포한다. 한 마이그레이션 파일에서 다음을 순서대로 한다.

1. 네 테이블을 만들고, 처음 넣는 아이템 칸 세 개와 선택지 다섯 개를 넣는다(요구사항 3장 "처음 넣는 아이템").
2. `boss_records`의 펫 기록을 `item_slots`로 옮긴다. `pet1`~`pet3`은 n번째 자리의 `water`, `premiumpet1`~`premiumpet3`은 `premium-water`다. 같은 캐릭터의 같은 번호에 둘 다 있으면 `cleared_at`이 늦은 쪽을 넣는다(I-20, I-21).
3. 펫 보스 여섯 개의 `is_active`를 0으로 바꾼다(I-23). 기록은 지우지 않는다.

## 5. 읽는 행

- 기간제 아이템을 더하면 불러올 때 더 읽는 행은 아이템 칸 수와 선택지 수(지금 8행), 캐릭터 수의 두 배, 기록이나 이름이 있는 자리 수, 가린 아이템 칸 수다. 캐릭터 6개가 펫 3마리를 모두 쓰면 8 + 12 + 18 = 38행쯤이다. 예전 펫 보스 여섯 개의 기록이 빠지므로 그만큼은 줄어든다.

# 보스 기록 개선 DB 스키마

> 상태: 초안 v1 (2026-12-25)
> 기준: [보스 기록 개선 요구사항 초안 v12](boss-record-requirements.md)
> 지금 DB 전체는 [전체 DB 스키마](../db-schema.md)에 있다. `bosses`와 `boss_records`의 나머지 열은 [타이머 공유 및 저장 DB 스키마](../타이머-공유-및-저장/db-schema.md)에 있다.
> B-2 같은 표시는 요구사항의 항목이다.

## 1. 바꾼 것

`bosses`에 열 네 개를 더했다(`0005_boss_entries.sql`, `0006_boss_images.sql`).

```sql
-- 입장 기록을 몇 개까지 두는지 (B-9). 입장마다 따로 도는 보스만 2 이상
ALTER TABLE bosses ADD COLUMN entry_slots INTEGER NOT NULL DEFAULT 1 CHECK (entry_slots > 0);
-- 기록 버튼 문구 (B-11). NULL이면 사이트의 기본 문구
ALTER TABLE bosses ADD COLUMN button_text TEXT;
-- 시각 이름 (B-12). NULL이면 사이트의 기본 이름
ALTER TABLE bosses ADD COLUMN time_label TEXT;
-- 그림 이름 (B-14). 사이트의 img/bosses/{image}.png. NULL이면 이름 끝의 이모지를 보여준다
ALTER TABLE bosses ADD COLUMN image TEXT;
```

`boss_records`에는 몇 번째 입장인지(`entry_no`)를 더하고, 기본 키를 `(character_id, boss_id, entry_no)`로 바꿨다. 보스마다 한 행이던 것이 입장마다 한 행이 됐다(B-2).

## 2. 이렇게 정한 이유

- **입장 기록 수, 기록 버튼 문구, 시각 이름을 `bosses`에 둔다:** 패치에 데이터만 바꿔 대응한다(7장, B-9). 문구와 시각 이름은 대부분의 보스가 기본값을 쓰므로 NULL로 두고, 기본값은 사이트에 한 번만 적는다.
- **입장 기록 수를 넘는 기록은 지우지 않는다:** 입장 기록 수를 줄여도 행은 그대로 두고, 불러올 때와 저장할 때 뺀다(B-10). 다시 늘리면 그대로 보인다.
- **이미 있는 `boss_records`는 새로 만들어 옮긴다:** SQLite는 기본 키를 바꿀 수 없다. 옮길 때 지금 있는 기록은 모두 첫 번째 입장 기록이 된다(B-7).

## 3. 동작별로 바뀌는 것

| 동작 | DB에서 하는 일 |
|---|---|
| 불러오기 | 사용 중인 보스의 기록 중 입장 번호가 그 보스의 `entry_slots` 이하인 것만 보낸다(B-10). |
| 기록 버튼, 과거 시간 입력 | 입장 번호가 그 보스의 `entry_slots`보다 크면 넣지 않는다. |
| 초기화 | 그 입장의 행만 지운다. 모두 초기화는 입장 번호가 `entry_slots` 이하인 것을 모두 지운다(B-4, B-10). |
| 기존 기록 옮기기 | 예전 사이트의 기록은 보스마다 하나이므로 첫 번째 입장으로 넣는다(B-7). |

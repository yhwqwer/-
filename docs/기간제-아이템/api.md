# 기간제 아이템 API

> 상태: 초안 v1 (2026-12-25)
> 기준: [기간제 아이템 요구사항 초안 v6](expiring-items-requirements.md), [DB 스키마 초안 v1](db-schema.md)
> 요청과 응답, 거절의 공통 약속은 [전체 API](../api.md) 1장에 있다. `GET /timer`의 전체 모양은 3장에 있다.
> I-1 같은 표시는 요구사항의 항목이다. "3.3", T-16, G-11은 타이머 공유 및 저장 요구사항, H-9는 보스 카드 가리기 요구사항의 절과 항목이다.

## 1. API 목록

| API | 누가 | 하는 일 | 근거 |
|---|---|---|---|
| `POST /timer/item/use` | 주인 | 아이템 칸의 자리에 쓴 것과 사용 시각을 저장한다. | I-2, I-3, I-4 |
| `POST /timer/item/reset` | 주인 | 아이템 칸 자리의 사용 기록을 지운다. | I-4, I-10 |
| `POST /timer/item/name` | 주인 | 펫 이름을 바꾸거나 지운다. | I-9, I-10 |
| `POST /timer/hidden` | 주인 | 아이템 칸을 가리거나 다시 보이게 한다. | I-15 |

## 2. 불러오기

`GET /timer`와 `GET /shared/{타이머 주소}`에 다음 값을 더한다(I-19).

```json
{
  "items": [
    {
      "id": "pet", "name": "펫", "slots": 3, "namedSlots": true, "image": "water",
      "options": [
        { "id": "water", "name": "생명의 물", "durationMinutes": 43200, "image": "water" },
        { "id": "premium-water", "name": "프리미엄 생명의 물", "durationMinutes": 129600, "image": "premium-water" }
      ]
    },
    {
      "id": "pendant-slot", "name": "펜던트 슬롯 늘리기", "slots": 1, "namedSlots": false, "image": "pendant-slot",
      "options": [{ "id": "30d", "name": "30일권", "durationMinutes": 43200, "image": "pendant-slot" }]
    }
  ],
  "timer": {
    "characters": [
      {
        "itemSlots": {
          "pet": {
            "1": { "name": "흰둥이", "optionId": "premium-water", "usedAt": 1797600000000 },
            "3": { "name": "까망이", "optionId": null, "usedAt": null }
          }
        },
        "hiddenItems": ["pendant-slot"]
      }
    ]
  }
}
```

- `items`는 사용 중인 아이템 칸의 목록이고, 순서대로 보여준다(I-11). `slots`는 자리 수, `namedSlots`는 자리마다 이름을 붙일 수 있는지다(I-9). `options`는 사용 중인 기간 선택지이고, `durationMinutes`는 기간을 분으로 나타낸 값이다. `image`는 보스 그림과 같은 규칙으로 `img/items/{image}.png`를 불러온다. 선택지의 `image`가 `null`이면 칸의 그림을 쓴다.
- `itemSlots`는 아이템 칸 id → 자리 번호 → 그 자리의 이름과 사용 기록이다. 기록도 이름도 없는 자리는 빠진다. 끝나는 시각은 `usedAt`에 그 선택지의 `durationMinutes`를 더해 사이트가 계산한다(I-3).
- 목록에 없는 아이템 칸이나 선택지의 기록도 올 수 있다(I-13). 사이트는 목록에 없는 칸은 무시하고, 목록에 없는 선택지의 기록은 기록이 없는 자리처럼 보여준다. 이름은 그대로 보여준다.
- `hiddenItems`는 그 캐릭터가 가린 아이템 칸의 id 목록이다(I-15). [`hiddenBosses`](../보스-카드-가리기/api.md)와 같은 규칙이다.
- 예전에 열어 둔 탭은 `items`, `itemSlots`, `hiddenItems`를 몰라 아이템 칸을 보여주지 않는다. 예전 펫 카드도 보스 목록에서 빠져 보이지 않는다. 새로고침하면 보인다.

## 3. 저장

| API | 보내는 것 | 받는 것 |
|---|---|---|
| `POST /timer/item/use` | `characterId`, `itemId`, `slotNo`, `optionId`, `usedAt`(선택) | `characterId`, `itemId`, `slotNo`, `optionId`, 저장된 `usedAt` |
| `POST /timer/item/reset` | `characterId`, `itemId`, `slotNo` | 없음 |
| `POST /timer/item/name` | `characterId`, `itemId`, `slotNo`, `name`(빈 글자면 이름을 지운다) | `characterId`, `itemId`, `slotNo`, 저장된 `name`(지웠으면 `null`) |
| `POST /timer/hidden` | `characterId`, `itemId`, `hidden` | `characterId`, `itemId`, 저장된 `hidden` |

- `POST /timer/item/use`는 `usedAt`이 없으면 서버 시각을 쓴다. 미래 시각이나 그 선택지의 기간이 이미 지난 시각이면 `invalid_input`이고 `field`는 `usedAt`이다(I-4, T-16). 아이템 칸이나 선택지가 목록에 없거나 사용하지 않는 것이면 `item_gone`이다. `slotNo`가 1보다 작거나 그 칸의 `slots`보다 크면 `invalid_input`이고 `field`는 `slotNo`다. 같은 자리에 다시 쓰면 덮어쓰고, 이름은 그대로 둔다.
- `POST /timer/item/reset`은 기록이 없어도 성공이다(3.3). 사용하지 않는 칸이어도 지운다. 이름은 남긴다(I-10).
- `POST /timer/item/name`은 앞뒤 공백을 빼고 저장한다. 닉네임보다 길면 `invalid_input`이고 `field`는 `name`이다(I-10). `namedSlots`가 아닌 칸이면 `invalid_input`이고 `field`는 `itemId`다. 사용하지 않는 칸이면 `item_gone`이다. 같은 이름을 다시 보내도 성공이다.
- `POST /timer/hidden`의 규칙은 [보스 카드 가리기 API](../보스-카드-가리기/api.md)와 같다. 가릴 때 사용하지 않는 칸이면 `item_gone`이다. 다시 보이기는 칸이 목록에서 빠졌어도 성공이다.

## 4. 예전 펫 카드의 기록 옮기기

- `POST /timer/import`로 받은 예전 펫 카드(`pet1`~`pet3`, `premiumpet1`~`premiumpet3`)의 기록은 펫 칸의 자리로 옮긴다. 같은 번호에 둘 다 있으면 사용 시각이 늦은 쪽을 옮긴다(I-21, I-22).
- `itemSlots`와 `hiddenItems`는 받지 않는다.

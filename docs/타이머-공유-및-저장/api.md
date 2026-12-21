# API와 사이트 주소 설계

> 상태: 초안 v24 (2026-12-22)
> 기준: [요구사항 초안 v52](multi-device-requirements.md), [DB 스키마 초안 v25](db-schema.md), [보스 기록 개선 요구사항](../보스-기록-개선/boss-record-requirements.md) 초안 v11, [보스 카드 가리기 요구사항](../보스-카드-가리기/hide-cards-requirements.md) 초안 v3, [기간제 아이템 요구사항](../기간제-아이템/expiring-items-requirements.md) 초안 v5
> T-1, U-2, "3.2" 같은 표시는 요구사항 문서의 항목과 절 번호다. B-2 같은 표시는 보스 기록 개선, H-1은 보스 카드 가리기, I-1은 기간제 아이템 요구사항의 항목이다.

## 1. 공통 약속

### 누구인지 알리는 방법

| 헤더 | 뜻 | 이 문서에서 부르는 이름 |
|---|---|---|
| `Authorization: Bearer <AT>` | 로그인한 계정 | **계정** |
| `X-Edit-Key` | 비로그인 타이머의 수정 키 | **수정 키** |
| `X-Guest-Key` | 비로그인 브라우저의 읽기용 키 | **읽기 키** |

- **주인**은 계정 또는 수정 키를 뜻한다. 둘 다 오면 계정만 본다.
- **보는 사람**은 계정 또는 읽기 키를 뜻한다. 읽기 키는 브라우저가 무작위로 만들어 초대 링크를 처음 열 때 보낸다. 응답을 못 받아 다시 보내도 같은 사람으로 센다.
- 키와 토큰은 주소에 넣지 않는다. 서버는 이 값들을 로그에 남기지 않는다.

### 요청과 응답

- 읽기는 `GET`, 바꾸는 것은 모두 `POST`다. 내용은 JSON으로 주고받고, 시각은 유닉스 밀리초다.
- 바꿀 대상은 주소가 아니라 내용에 넣는다. 브라우저는 다른 도메인에 요청하기 전에 허락을 묻는 요청(preflight)을 먼저 보내고, 그 결과를 **주소마다** 기억한다. 주소가 몇 개로 정해져 있어야 하루 요청 한도를 덜 쓴다.
- AT가 발급된 지 하루가 지났으면 성공한 응답의 헤더 `X-New-Token`에 새 AT를 넣는다(L-2). 로그인, 모든 기기에서 로그아웃, 탈퇴의 응답에는 넣지 않는다. 거절한 응답에도 넣지 않는다.
- 우리 사이트의 주소에서 온 브라우저 요청만 허용한다(CORS). 쿠키는 쓰지 않는다.

### 거절

```json
{ "error": { "code": "character_gone" } }
```

| HTTP | `code` | 뜻 (요구사항 3.1) |
|---|---|---|
| 400 | `invalid_input` | 입력값이 잘못됐다. `field`에 어느 값인지 넣는다. 개수 초과와 너무 큰 요청도 포함한다. |
| 401 | `login_expired` | 로그인이 풀렸다. |
| 403 | `no_permission` | 수정하거나 볼 권한이 없다. 없는 타이머도 똑같이 답한다. |
| 403 | `invite_invalid` | 쓸 수 없는 초대 링크다. |
| 409 | `character_gone` | 다른 기기에서 캐릭터를 지웠다. |
| 409 | `boss_gone` | 보스가 목록에서 빠졌다. |
| 409 | `item_gone` | 아이템 칸이나 기간 선택지가 목록에서 빠졌다. |
| 409 | `too_many_characters` | 합치면 캐릭터가 24개를 넘는다. `deleteCount`에 지워야 하는 개수를 넣는다. `POST /account/merge`에서만 쓴다. |
| 410 | `update_required` | 지금은 없앤 버전의 API를 불렀다. |
| 429 | `too_many_requests` | 짧은 시간에 너무 많이 요청했다. |
| 503 | `discord_unavailable` | 디스코드가 요청을 제한했거나 디스코드에 장애가 있다. `POST /login`에서만 쓴다. |

사이트는 HTTP 숫자가 아니라 **우리 `code`가 있을 때만** 거절로 본다. 무료 한도를 넘었을 때 Cloudflare도 429를 보낼 수 있는데, 이것은 "확인 못 함"이기 때문이다. 사이트가 모르는 `code`가 와도 거절로 보고, 알린 뒤 최신 내용을 불러온다.

### 서버가 처리하는 순서

1. 요청 크기와 형식을 확인한다.
2. AT가 있으면 서명과 유효 기간을 확인한다.
3. `POST`면 요청 수 제한을 확인한다. 타이머별 횟수는 계정 ID 또는 수정 키로 센다. 넘으면 DB에 접근하지 않고 거절한다.
4. DB에서 권한(토큰 버전 포함)을 확인하면서 읽거나 저장한다.

### API 버전

서버를 새로 배포해도 유저가 열어 둔 탭은 예전 사이트 코드로 요청한다. 그 탭이 깨지지 않도록 모든 API 주소 앞에 버전을 붙인다. 예: `/api/v1/timer`. 이 문서의 나머지 부분에서는 `/api/v1`을 생략한다.

| 바꾸는 것 | 버전 |
|---|---|
| API를 새로 만든다. 응답에 값을 더한다. 안 보내도 되는 값을 요청에 더한다. 거절 `code`를 더한다. | 그대로 둔다. |
| 값을 없애거나 이름, 단위, 뜻을 바꾼다. 꼭 보내야 하는 값을 더한다. | 그 API만 새 버전을 만든다. 예: `/api/v2/timer` |

- 다른 API는 `/api/v1`에 그대로 둔다. 버전이 달라도 저장하는 함수는 함께 쓰고, 주고받는 모양만 `api.ts`에서 바꾼다.
- 예전 버전은 새 사이트를 배포하고 30일 뒤에 없앤다. 그 뒤에 예전 버전을 부르면 `update_required`로 거절하고, 사이트는 새로고침해 달라고 안내한다.
- `update_required`를 처리하는 코드는 **사이트의 첫 버전부터** 넣는다. 이미 열려 있는 탭에는 나중에 넣을 수 없기 때문이다.
- 버전은 헤더가 아니라 주소에 둔다. 주소만 보고 어느 버전인지 알 수 있다.

## 2. API 목록

### 1단계: 서버 저장

| API | 누가 | 하는 일 | 근거 |
|---|---|---|---|
| `GET /timer` | 누구나 | 내 타이머, 보스 목록, 프로필을 한 번에 불러온다. 아직 타이머가 없는 유저는 보스 목록만 받는다. | T-3, T-8, G-9, U-9 |
| `POST /timer/new` | 누구나 | 비로그인 타이머를 만들고 수정 키를 받는다. | G-2, 3.2 |
| `POST /timer/import` | 주인 | 기존 `localStorage` 기록을 옮긴다. 20KB까지 받는다. | G-11 |
| `POST /timer/record` | 주인 | 기록 버튼이나 과거 시간 입력의 시각을 저장한다. | T-6, T-7, T-16, B-3, B-4 |
| `POST /timer/record/reset` | 주인 | 보스 기록을 초기화한다. 입장 하나만 지우거나 모두 지운다. | 7장, B-3, B-4 |
| `POST /timer/hidden` | 주인 | 보스 카드나 아이템 칸을 가리거나 다시 보이게 한다. | H-1, H-9, H-15, I-15 |
| `POST /timer/item/use` | 주인 | 아이템 칸의 자리에 쓴 것과 사용 시각을 저장한다. | I-2, I-3, I-4 |
| `POST /timer/item/reset` | 주인 | 아이템 칸 자리의 사용 기록을 지운다. | I-4, I-10 |
| `POST /timer/item/name` | 주인 | 펫 이름을 바꾸거나 지운다. | I-9, I-10 |
| `POST /timer/character/new` | 주인 | 캐릭터를 추가한다. | T-1 |
| `POST /timer/character/rename` | 주인 | 닉네임을 바꾼다. | T-15 |
| `POST /timer/character/delete` | 주인 | 캐릭터와 기록을 지운다. | T-2 |

### 2단계: 디스코드 로그인

| API | 누가 | 하는 일 | 근거 |
|---|---|---|---|
| `POST /login` | 누구나 | 디스코드가 준 일회용 코드로 로그인한다. 처음이면 계정을 만든다. 이 브라우저의 타이머와 읽기 권한도 계정으로 옮긴다. | U-1, U-2, U-4, 5.1, 5.2 |
| `POST /account/merge` | 계정 | 이 브라우저의 기록을 계정과 합치거나 지운다. | U-2, 5.3 |
| `POST /account/logout-all` | 계정 | 모든 기기에서 로그아웃한다. | L-7 |
| `POST /account/delete` | 계정 | 탈퇴한다. | U-5 |

로그아웃은 브라우저에서 AT를 지우면 끝나므로 API가 없다(L-4).

### 3단계: 공유

| API | 누가 | 하는 일 | 근거 |
|---|---|---|---|
| `POST /share` | 계정 | 캐릭터 하나의 공유 화면에 보여줄 내용을 받는다. 처음이면 초대 링크를 만든다. | S-1, S-2, S-6 |
| `POST /share/new-invite` | 계정 | 그 캐릭터의 초대 링크를 새로 만든다. | S-3 |
| `POST /share/reset` | 계정 | 그 캐릭터의 공유를 초기화한다. | S-4 |
| `POST /shared/join` | 누구나 | 초대 링크로 읽기 권한을 얻는다. | S-9 |
| `GET /shared` | 보는 사람 | 공유받은 타이머 목록 | S-12 |
| `GET /shared/{타이머 주소}` | 보는 사람 | 공유받은 타이머 하나 | S-10, S-11 |
| `POST /shared/remove` | 보는 사람 | 내 목록에서 지운다. | S-12 |

## 3. 주고받는 내용

### `GET /timer`

```json
{
  "account": { "name": "디스코드 이름", "avatarUrl": "https://…" },
  "bosses": [
    { "id": "zakum", "name": "일반자쿰 🗿", "cooldownMinutes": 1440, "entrySlots": 2, "buttonText": null, "timeLabel": null, "image": "zakum" },
    { "id": "pianus", "name": "피아누스 🐟", "cooldownMinutes": 10080, "entrySlots": 1, "buttonText": "⚔️ 피아누스의 비늘 수령 완료", "timeLabel": "수령 시각", "image": "pianus" }
  ],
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
        "id": 57, "createRequestId": "0b9e…", "nickname": "달빛궁수",
        "records": { "zakum": 1797672871000, "pianus": 1797500000000 },
        "extraRecords": { "zakum": { "2": 1797680071000 } },
        "hiddenBosses": ["masu", "toadboss"],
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

- `cooldownMinutes`는 쿨타임을 분으로 나타낸 값이다. 화면의 "주기: 1일"은 사이트가 이 값으로 만든다.
- `entrySlots`는 입장 기록을 몇 개까지 두는지다(B-9). 2 이상이면 입장마다 따로 도는 보스다(B-2).
- `buttonText`와 `timeLabel`은 기록 버튼 문구와 시각 이름이다(B-11, B-12). `null`이면 사이트의 기본값("⚔️ 지금 입장 완료", "입장 시각")을 쓴다.
- `image`는 보스 그림의 이름이다(B-14). 사이트는 `img/bosses/{image}.png`를 사이트 맨 위 주소 기준으로 불러온다. `null`이면 그림 대신 이름 끝의 이모지를 보여준다(B-15). 사이트는 영문 소문자, 숫자, `-`로만 된 이름만 쓰고, 다른 글자가 있으면 `null`처럼 다룬다.
- `records`는 보스마다 첫 번째 입장 기록의 시각이다. 두 번째부터는 `extraRecords`에 몇 번째 입장인지를 키로 담는다. 기록이 없는 입장은 빠진다. `entrySlots`를 넘는 입장 기록은 보내지 않는다(B-10).
- 첫 번째 입장을 `records`에 그대로 두고 나머지만 `extraRecords`로 더한 것은, 응답에 값을 더하기만 해서 API 버전을 올리지 않으려는 것이다(1장 "API 버전"). 예전에 열어 둔 탭은 `extraRecords`를 모른 채 첫 번째 입장 기록만 보여준다.
- `hiddenBosses`는 그 캐릭터가 가린 보스의 id 목록이다(H-1). 없으면 빈 목록이다. 목록에서 빠진 보스의 id도 올 수 있으며, 사이트는 보스 목록에 없는 id를 무시한다(H-14). 예전에 열어 둔 탭은 이 값을 몰라 모든 카드를 보여준다.
- `items`는 사용 중인 아이템 칸의 목록이고, 순서대로 보여준다(I-11). `slots`는 자리 수, `namedSlots`는 자리마다 이름을 붙일 수 있는지다(I-9). `options`는 사용 중인 기간 선택지이고, `durationMinutes`는 기간을 분으로 나타낸 값이다. `image`는 보스 그림과 같은 규칙으로 `img/items/{image}.png`를 불러온다. 선택지의 `image`가 `null`이면 칸의 그림을 쓴다.
- `itemSlots`는 아이템 칸 id → 자리 번호 → 그 자리의 이름과 사용 기록이다. 기록도 이름도 없는 자리는 빠진다. 끝나는 시각은 `usedAt`에 그 선택지의 `durationMinutes`를 더해 사이트가 계산한다(I-3).
- 목록에 없는 아이템 칸이나 선택지의 기록도 올 수 있다(I-13). 사이트는 목록에 없는 칸은 무시하고, 목록에 없는 선택지의 기록은 기록이 없는 자리처럼 보여준다. 이름은 그대로 보여준다.
- `hiddenItems`는 그 캐릭터가 가린 아이템 칸의 id 목록이다(I-15). `hiddenBosses`와 같은 규칙이다.
- 예전에 열어 둔 탭은 `items`, `itemSlots`, `hiddenItems`를 몰라 아이템 칸을 보여주지 않는다. 예전 펫 카드도 보스 목록에서 빠져 보이지 않는다. 새로고침하면 보인다.
- 비로그인이면 `account`가 `null`이다. 계정에 아직 타이머가 없으면 `timer`가 `null`이다.
- **AT와 수정 키가 모두 없으면** 처음 온 유저로 보고 `account`와 `timer`를 `null`로 준다. 사이트는 저장하지 않은 첫 캐릭터를 보여준다(T-18).
- **AT나 수정 키가 있는데 맞지 않으면** 빈 타이머로 답하지 않고 거절한다(`login_expired`, `no_permission`). 빈 타이머를 보여주면 유저가 기록이 모두 사라진 줄 알 수 있기 때문이다.
- `id`는 DB가 발급한 번호다. 이미 저장된 캐릭터를 바꾸거나 지울 때는 이 번호를 `characterId`로 보낸다.
- `createRequestId`는 캐릭터를 추가한 응답을 받지 못했을 때, 최신 내용에 그 캐릭터가 있는지 찾는 데 쓴다.
- `GET /shared/{타이머 주소}`는 `account` 대신 이름(`name`)을 주고, `timer.characters`에는 공유한 캐릭터 하나만 넣는다. 이름은 그 캐릭터의 닉네임이다(S-15). 캐릭터의 `createRequestId`는 빼고 준다. `hiddenBosses`, `items`, `itemSlots`, `hiddenItems`는 그대로 준다(H-11, I-19). 주인의 디스코드 정보는 넣지 않는다(비목표).
- 주인이 자기 주소나 초대 링크를 열면 `{ "mine": true }`만 준다. 사이트는 내 타이머를 연다(S-14).

### 저장

| API | 보내는 것 | 받는 것 |
|---|---|---|
| `POST /timer/new` | `createRequestId`, `indexedDbError`(선택) | `editKey`. 그 ID의 타이머가 계정으로 옮겨졌으면 `no_permission`으로 거절한다 |
| `POST /timer/import` | `characters` (`GET /timer`와 같은 모양이고 `id`는 없다) | `GET /timer`와 같은 내용 |
| `POST /timer/record` | `characterId`, `bossId`, `entryNo`(선택), `clearedAt`(선택) | `characterId`, `entryNo`, 저장된 `clearedAt` |
| `POST /timer/record/reset` | `characterId`, `bossId`, `entryNo`(선택) | 없음 |
| `POST /timer/hidden` | `characterId`, `bossId` 또는 `itemId`, `hidden`(`true`면 가리기, `false`면 다시 보이기) | `characterId`, 보낸 `bossId` 또는 `itemId`, 저장된 `hidden` |
| `POST /timer/item/use` | `characterId`, `itemId`, `slotNo`, `optionId`, `usedAt`(선택) | `characterId`, `itemId`, `slotNo`, `optionId`, 저장된 `usedAt` |
| `POST /timer/item/reset` | `characterId`, `itemId`, `slotNo` | 없음 |
| `POST /timer/item/name` | `characterId`, `itemId`, `slotNo`, `name`(빈 글자면 이름을 지운다) | `characterId`, `itemId`, `slotNo`, 저장된 `name`(지웠으면 `null`) |
| `POST /timer/character/new` | `createRequestId`, `nickname` | `characterId`, 저장된 `nickname` |
| `POST /timer/character/rename` | `characterId`, `nickname` | `characterId`, 저장된 `nickname` |
| `POST /timer/character/delete` | `characterId` | 없음 |

- `indexedDbError`는 브라우저에서 IndexedDB를 쓰지 못했을 때의 오류 이름이다. 통계에만 쓰므로 모양이 틀려도 거절하지 않고 버린다.
- `clearedAt`이 없으면 기록 버튼으로 보고 서버 시각을 쓴다(T-7).
- `entryNo`는 몇 번째 입장 기록인지다. `POST /timer/record`에서 없으면 첫 번째 입장이다. `POST /timer/record/reset`에서 없으면 그 보스의 입장 기록을 모두 지운다(B-4). 입장 기록 수를 넘어 숨긴 기록은 지우지 않는다(B-10). 예전에 열어 둔 탭은 `entryNo`를 보내지 않으므로 지금처럼 동작한다. 그래서 예전 탭의 초기화는 그 탭에 보이지 않는 두 번째부터의 입장 기록도 지운다. 이 동작은 그대로 둔다.
- `entryNo`가 1보다 작거나 그 보스의 `entrySlots`보다 크면 `invalid_input`으로 거절하고 `field`는 `entryNo`다(B-10).
- `POST /timer/hidden`은 이미 그 상태여도 성공이다(H-9). 가리려는 보스가 목록에 없거나 사용하지 않는 보스면 `boss_gone`이다(H-15). 다시 보이기는 보스가 목록에서 빠졌어도 성공이다. `hidden`이 `true`나 `false`가 아니면 `invalid_input`이고 `field`는 `hidden`이다. `bossId`와 `itemId` 중 정확히 하나를 보낸다. 둘 다 보내거나 둘 다 없으면 `invalid_input`이고 `field`는 `bossId`다. 아이템 칸을 가릴 때 사용하지 않는 칸이면 `item_gone`이다.
- `POST /timer/item/use`는 `usedAt`이 없으면 서버 시각을 쓴다. 미래 시각이나 그 선택지의 기간이 이미 지난 시각이면 `invalid_input`이고 `field`는 `usedAt`이다(I-4, T-16). 아이템 칸이나 선택지가 목록에 없거나 사용하지 않는 것이면 `item_gone`이다. `slotNo`가 1보다 작거나 그 칸의 `slots`보다 크면 `invalid_input`이고 `field`는 `slotNo`다. 같은 자리에 다시 쓰면 덮어쓰고, 이름은 그대로 둔다.
- `POST /timer/item/reset`은 기록이 없어도 성공이다(3.3). 사용하지 않는 칸이어도 지운다. 이름은 남긴다(I-10).
- `POST /timer/item/name`은 앞뒤 공백을 빼고 저장한다. 닉네임보다 길면 `invalid_input`이고 `field`는 `name`이다(I-10). `namedSlots`가 아닌 칸이면 `invalid_input`이고 `field`는 `itemId`다. 사용하지 않는 칸이면 `item_gone`이다. 같은 이름을 다시 보내도 성공이다.
- `POST /timer/character/new`는 내 타이머에 같은 `createRequestId`의 캐릭터가 이미 있으면 새로 만들지 않고 닉네임만 보낸 값으로 저장한다(3.2). `createRequestId`가 UUID v4가 아니면 거절한다. 캐릭터가 이미 최대 개수면 `invalid_input`으로 거절하고 `field`는 `characters`다. 사이트는 응답의 `characterId`를 다음 요청부터 쓴다.
- `POST /timer/import`는 `records`만 받아 첫 번째 입장 기록으로 옮긴다. 예전 사이트의 기록은 보스마다 하나이기 때문이다(B-7). 미래 시각, 깨진 기록, 목록에 없는 보스의 기록은 건너뛰고 나머지를 옮긴다. 긴 닉네임은 앞부분만 옮긴다(G-11). `hiddenBosses`는 받지 않는다. 예전 사이트에는 가리기가 없다(H-18). 예전 펫 카드(`pet1`~`pet3`, `premiumpet1`~`premiumpet3`)의 기록은 펫 칸의 자리로 옮긴다. 같은 번호에 둘 다 있으면 사용 시각이 늦은 쪽을 옮긴다(I-21, I-22). `itemSlots`와 `hiddenItems`는 받지 않는다. 캐릭터가 최대 개수를 넘으면 하나도 옮기지 않고 거절한다. 보낸 캐릭터가 하나라도 내 타이머에 있으면 이미 옮긴 것으로 보고, 바꾸지 않은 채 지금 내용을 준다(3.2).
- `characterId`로 보냈는데 내 타이머에 그 캐릭터가 없으면 `character_gone`이다(T-12). 다른 유저의 캐릭터여도 똑같이 답한다. 이미 지운 캐릭터를 다시 지우는 요청은 성공이다(3.3).
- 로그인했지만 타이머가 없는 계정은 첫 캐릭터를 추가할 때 서버가 타이머를 함께 만든다. 계정마다 하나만 생기도록 DB가 막는다.

### 로그인과 공유

| API | 보내는 것 | 받는 것 |
|---|---|---|
| `POST /login` | `code`, `editKey`(선택), `guestKey`(선택) | `token`, `GET /timer`의 내용, `askMerge` |
| `POST /account/merge` | `editKey`, `merge`(`true`면 합치기, `false`면 지우기) | `GET /timer`와 같은 내용 |
| `POST /share`, `/share/new-invite`, `/share/reset` | `characterId`(선택) | `characterId`, `name`, `inviteUrl`, `viewerCount` |
| `POST /shared/join` | `inviteCode` | `address`와 `GET /shared/{타이머 주소}`의 내용 |
| `GET /shared` | 없음 | `address`, `name`(닉네임)의 목록. 공유받은 캐릭터마다 하나다. |
| `POST /shared/remove` | `address` | 없음 |

- `/share`로 시작하는 셋은 아직 공유하지 않은 캐릭터에 보내도 된다. 먼저 타이머 주소와 초대 링크를 만든 뒤 처리한다.
- `characterId`를 보내지 않으면 첫 캐릭터가 대상이다. 캐릭터가 하나도 없으면 '닉네임' 캐릭터를 함께 만든다(S-1). 사이트는 그 뒤에 타이머를 다시 불러온다.
- 내 캐릭터가 아니거나 이미 지운 캐릭터면 `character_gone`이다.
- `name`은 그 캐릭터의 닉네임이다. `viewerCount`는 그 캐릭터를 볼 수 있는 사람 수다.
- 타이머 이름을 바꾸던 `POST /share/rename`은 없앴다. 공유한 사람이 없을 때 없앴으므로 예전 버전으로 남겨 두지 않는다.
- 읽기 키는 브라우저가 초대 링크로 처음 들어가기 전에 UUID v4로 만든다. `/shared`로 시작하는 요청에 AT와 읽기 키가 모두 없으면 `no_permission`이다.
- 타이머 주소와 초대 값은 영문자와 숫자 22자다. 모양이 틀리면 없는 값과 똑같이 답한다.
- 목록에서 이미 지운 타이머를 다시 지우는 요청은 성공이다.

## 4. 로그인 흐름

```mermaid
sequenceDiagram
  participant 사이트
  participant 디스코드
  participant 서버
  사이트->>사이트: 무작위 state를 만들어 보관
  사이트->>디스코드: 디스코드 로그인 화면으로 이동 (identify만 요청)
  디스코드->>사이트: 일회용 code와 state를 붙여 돌아옴
  사이트->>사이트: state가 같은지 확인하고 주소에서 code를 지움
  사이트->>서버: POST /login (code, 수정 키, 읽기 키)
  서버->>디스코드: code를 토큰으로 바꾸고 누구인지 확인
  서버->>서버: 계정을 찾거나 만들고, 타이머와 읽기 권한을 옮김 (한 트랜잭션)
  서버->>사이트: AT와 계정의 타이머
  alt 양쪽에 모두 기록이 있음 (askMerge)
    사이트->>사이트: 합칠지 묻기
    사이트->>서버: POST /account/merge (수정 키, 고른 것)
    서버->>사이트: 계정의 타이머 (24개를 넘으면 거절하고 지워야 하는 개수)
  end
  사이트->>사이트: 수정 키와 읽기 키를 지우고 내 타이머 표시
```

- **서버가 정하는 것:** 이 브라우저와 계정 중 한쪽에만 저장된 캐릭터가 있으면 그 캐릭터를 계정의 타이머로 쓴다. 양쪽에 모두 있으면 아무것도 바꾸지 않고 `askMerge: { "characterCount": 10 }`을 준다(U-2). 물어볼 것이 없으면 `null`이다. 수정 키에 맞는 타이머가 없으면 그 키는 무시하고 로그인한다.
- **`code`가 틀렸거나 이미 쓴 것이면** `invalid_input`으로 거절하고 `field`는 `code`다. 디스코드가 429나 500번대로 답하면 `discord_unavailable`로 거절하고, 서버가 디스코드에 다시 묻지 않는다. 그 밖의 예상하지 못한 답은 거절이 아니라 오류(500)다.
- 읽기 키(`guestKey`)로 받은 읽기 권한은 계정으로 옮긴다(U-4). 계정에 이미 있는 것과 내 타이머에 대한 것은 지운다. 키가 없거나 UUID v4가 아니면 무시하고 로그인한다.
- **`askMerge`를 받으면** 사이트는 유저가 고를 때까지 수정 키와 캐릭터 수를 `localStorage`에 남겨 두고, 페이지를 다시 열어도 묻는다(5.3). `POST /account/merge`는 다시 보내도 결과가 같다. 수정 키에 맞는 타이머가 이미 없으면 계정의 타이머를 그대로 돌려준다.
- `POST /account/merge`의 `editKey`가 없거나 UUID v4가 아니면 `invalid_input`으로 거절한다.
- **`merge`는 유저의 선택일 뿐이고, 합칠 수 있는지는 서버가 정한다.** 계정과 수정 키를 모두 확인하고, 양쪽의 캐릭터를 직접 센다. 합쳐서 24개를 넘으면 아무것도 바꾸지 않고 거절한다(5.3).

  ```json
  { "error": { "code": "too_many_characters", "deleteCount": 6 } }
  ```

  `deleteCount`는 "계정의 캐릭터 수 + 이 브라우저의 캐릭터 수 - 24"다. 사이트는 이 숫자를 유저에게 그대로 보여주고, 수정 키는 지우지 않는다. 캐릭터를 지운 뒤 다시 보내면 합쳐진다. 누르기 전에 보여주는 개수는 사이트가 계정의 타이머와 `askMerge.characterCount`로 같은 식으로 계산한다.
- **옮기기를 따로 두지 않는 이유:** 함께 처리하면 "로그인은 됐는데 아직 못 옮긴" 상태가 없다. 응답이 끊겨도 기록은 브라우저의 타이머나 계정 중 한 곳에 온전히 있다.
- 응답이 왔을 때는 이미 다 옮긴 뒤라 "옮기는 중" 표시는 주지 않는다. 사이트는 응답을 기다리는 동안 로딩 화면을 보여준다(U-6).
- `POST /login`의 응답을 받지 못하면 자동으로 다시 보내지 않고 로그인 모달을 다시 열어 알린다(U-7). 디스코드의 코드는 한 번만 쓸 수 있기 때문이다. 사이트는 응답을 받기 전에는 수정 키와 읽기 키를 지우지 않는다.
- 돌아올 주소는 서버 설정값만 쓴다. 브라우저가 보낸 주소는 받지 않는다.

## 5. 사이트 주소(URL)

화면은 `index.html` 하나가 모두 그린다. GitHub Pages는 실제로 있는 파일만 보여주므로, 배포할 때 같은 파일을 `invite/`와 `timer/` 폴더에 복사해 실제 주소로 만든다. 매번 다른 값은 폴더로 만들 수 없어 `?` 뒤에 둔다.

### 주소 목록

`https://yhwqwer.github.io/-/` 뒤에 붙는 부분만 적는다.

| 주소 | 화면 | 단계 |
|---|---|---|
| (없음) | 내 타이머. 기억한 타이머가 없으면 빈 타이머 | 1단계 |
| `?code=…&state=…` | 디스코드에서 돌아온 직후. 값을 읽고 바로 주소에서 지운다. | 2단계 |
| `invite/?code=<초대 값>` | 초대 링크. 들어가면 주소를 `timer/?id=…`로 바꾼다. 쓸 수 없는 링크면 안내 화면 | 3단계 |
| `timer/?id=<타이머 주소 값>` | 공유받은 타이머. 권한이 없으면 권한 오류 화면 | 3단계 |

- **주소를 두지 않는 것:** 로그인과 공유를 포함한 모든 모달, 프로필 메뉴, 타이머 목록, 저장 중과 저장 실패 안내, 서버 장애 화면. 새로고침하면 원래 화면으로 돌아가면 충분하다.
- **오류 화면은 주소를 바꾸지 않는다.** 권한을 얻거나 서버가 돌아온 뒤 새로고침하면 보려던 타이머가 나온다.
- 선택한 캐릭터는 지금처럼 주소에 넣지 않는다.
- 없는 주소는 GitHub Pages의 404 화면이 나온다.

### 뒤로 가기

| 이동 | 방문 기록 |
|---|---|
| 내 타이머 → 공유받은 타이머 | 남긴다. 뒤로 가기로 돌아올 수 있다. |
| 초대 링크 → 공유받은 타이머 | 덮어쓴다. 주소창이나 방문 기록을 복사해 남에게 보내도 초대되지 않는다. |
| 디스코드에서 돌아온 주소 → 원래 화면 | 덮어쓴다. 뒤로 가기를 눌러도 이미 쓴 `code`로 다시 로그인하지 않는다. |
| 모달 열기와 닫기 | 남기지 않는다. 모달이 열린 채 뒤로 가기를 누르면 이전 페이지로 간다. |

### 로그인한 뒤 돌아갈 곳

디스코드에 등록하는 돌아올 주소는 사이트 첫 주소 하나뿐이다. 디스코드로 보내기 전에 `state`와 함께 돌아갈 곳을 `localStorage`에 적어 두고, 돌아오면 읽고 지운다.

| 로그인을 시작한 곳 | 로그인한 뒤 |
|---|---|
| 내 타이머 | 내 타이머 |
| 공유 버튼을 눌러 열린 로그인 모달 | 내 타이머에서 공유 모달을 연다(G-14). |
| 공유받은 타이머, 권한 오류 화면 | 보던 `timer/?id=…` |
| 쓸 수 없는 초대 링크 | 내 타이머 |

취소하거나 실패하면 시작한 곳으로 돌아가 로그인 모달을 다시 열고 알린다(U-7).

### 값의 모양

- 초대 값과 타이머 주소 값은 서버가 만든 **영문자와 숫자 22자**다(약 131비트). `-`나 `_`로 끝나면 채팅 앱이 링크의 끝을 잘라낼 수 있어 쓰지 않는다.
- 사이트는 모양이 맞는 값만 서버에 보낸다.
- 전체 주소는 서버가 만들어 준다. 서버 설정에 사이트 주소를 두므로 개발 사이트에서는 개발 사이트의 링크가 나온다.

## 6. 정할 것과 확인할 것

- [ ] Worker에서 디스코드 API를 부를 때 막히지 않는지 개발용 Worker에서 확인한다.

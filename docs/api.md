# API

> 상태: 지금 코드 기준 (2026-12-27). `worker/src/routes.ts`에 있는 API를 모두 적었다.
> 지금 있는 것만 짧게 적는다. 자세한 동작, 거절하는 조건, 그렇게 정한 이유는 기능별 API 문서에 있다. 아직 만들지 않은 기능은 여기에 없고, 그 기능의 폴더에만 있다.

## 1. 공통 약속

모든 기능의 API가 지킨다.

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

- 읽기는 `GET`, 바꾸는 것은 모두 `POST`다. 내용은 JSON으로 주고받고, 시각은 유닉스 밀리초다. 돌려줄 내용이 없으면 내용 없이 204로 답한다.
- 요청 내용은 10KB까지 받는다. `POST /timer/import`만 20KB다. 넘으면 `invalid_input`이고 `field`는 `body`다.
- 바꿀 대상은 주소가 아니라 내용에 넣는다. 브라우저는 다른 도메인에 요청하기 전에 허락을 묻는 요청(preflight)을 먼저 보내고, 그 결과를 **주소마다** 기억한다. 주소가 몇 개로 정해져 있어야 하루 요청 한도를 덜 쓴다.
- AT가 발급된 지 하루가 지났으면 성공한 응답의 헤더 `X-New-Token`에 새 AT를 넣는다. 로그인, 모든 기기에서 로그아웃, 탈퇴의 응답에는 넣지 않는다. 거절한 응답에도 넣지 않는다.
- 우리 사이트의 주소에서 온 브라우저 요청만 허용한다(CORS). 쿠키는 쓰지 않는다.

### 거절

```json
{ "error": { "code": "character_gone" } }
```

| HTTP | `code` | 뜻 |
|---|---|---|
| 400 | `invalid_input` | 입력값이 잘못됐다. `field`에 어느 값인지 넣는다. 개수 초과와 너무 큰 요청도 포함한다. |
| 401 | `login_expired` | 로그인하지 않았거나 로그인이 풀렸다. |
| 403 | `no_permission` | 수정하거나 볼 권한이 없다. 없는 타이머도 똑같이 답한다. |
| 403 | `invite_invalid` | 쓸 수 없는 초대 링크다. |
| 409 | `character_gone` | 다른 기기에서 캐릭터를 지웠다. |
| 409 | `boss_gone` | 보스가 목록에서 빠졌다. |
| 409 | `item_gone` | 아이템 칸이나 기간 선택지가 목록에서 빠졌다. |
| 409 | `event_gone` | 이벤트가 목록에서 빠졌다. |
| 409 | `too_many_characters` | 합치면 캐릭터가 24개를 넘는다. `deleteCount`에 지워야 하는 개수를 넣는다. `POST /account/merge`에서만 쓴다. |
| 409 | `inquiry_pending` | 같은 문의를 만드는 중이거나, 만들었는지 확인하지 못했다. |
| 410 | `update_required` | 지금은 없앤 버전의 API를 불렀다. 없앤 버전이 아직 없어서 지금 서버는 보내지 않는다. |
| 429 | `too_many_requests` | 짧은 시간에 너무 많이 요청했다. |
| 429 | `too_many_inquiries` | 문의를 보낼 수 있는 개수를 넘었다. |
| 503 | `discord_unavailable` | 디스코드가 요청을 제한했거나 디스코드에 장애가 있다. `POST /login`에서만 쓴다. |
| 503 | `inquiry_unavailable` | GitHub가 이슈를 만들지 않겠다고 답했다. |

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

"없음"은 보내거나 받는 내용이 없다는 뜻이다. `?`가 붙은 값은 보내지 않아도 된다.

### 타이머와 캐릭터

자세한 내용: [타이머 공유 및 저장 API](타이머-공유-및-저장/api.md)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `GET /timer` | 누구나 | 내 타이머, 보스와 아이템 칸과 이벤트 목록, 프로필을 불러온다. | 없음. 헤더는 3장 | 3장 |
| `POST /timer/new` | 누구나 | 비로그인 타이머를 만든다. | `createRequestId`, `indexedDbError?` | `editKey` |
| `POST /timer/import` | 주인 | 기존 `localStorage` 기록을 옮긴다. | `characters`(`createRequestId`, `nickname`, `records`의 목록) | 3장 |
| `POST /timer/character/new` | 주인 | 캐릭터를 추가한다. | `createRequestId`, `nickname` | `characterId`, `nickname` |
| `POST /timer/character/rename` | 주인 | 닉네임을 바꾼다. | `characterId`, `nickname` | `characterId`, `nickname` |
| `POST /timer/character/delete` | 주인 | 캐릭터와 기록을 지운다. | `characterId` | 없음 |

### 보스 기록과 가리기

자세한 내용: [타이머 공유 및 저장 API](타이머-공유-및-저장/api.md), [보스 기록 개선 API](보스-기록-개선/api.md)(`entryNo`), [보스 카드 가리기 API](보스-카드-가리기/api.md), [할 일 API](할-일/api.md)(`eventId`)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `POST /timer/record` | 주인 | 입장 시각을 저장한다. | `characterId`, `bossId`, `entryNo?`, `clearedAt?` | `characterId`, `entryNo`, `clearedAt` |
| `POST /timer/record/reset` | 주인 | 입장 기록을 하나만 지우거나 모두 지운다. | `characterId`, `bossId`, `entryNo?` | 없음 |
| `POST /timer/hidden` | 주인 | 보스 카드, 아이템 칸, 이벤트를 가리거나 다시 보이게 한다. | `characterId`, `bossId`와 `itemId`와 `eventId` 중 하나, `hidden` | `characterId`, 보낸 id, `hidden` |

### 기간제 아이템

자세한 내용: [기간제 아이템 API](기간제-아이템/api.md)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `POST /timer/item/use` | 주인 | 쓴 것과 사용 시각을 저장한다. | `characterId`, `itemId`, `slotNo`, `optionId`, `usedAt?` | `characterId`, `itemId`, `slotNo`, `optionId`, `usedAt` |
| `POST /timer/item/reset` | 주인 | 사용 기록을 지운다. | `characterId`, `itemId`, `slotNo` | 없음 |
| `POST /timer/item/name` | 주인 | 펫 이름을 바꾸거나 지운다. | `characterId`, `itemId`, `slotNo`, `name` | `characterId`, `itemId`, `slotNo`, `name` |

### 로그인과 계정

자세한 내용: [타이머 공유 및 저장 API](타이머-공유-및-저장/api.md)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `POST /login` | 누구나 | 디스코드로 로그인하고, 이 브라우저의 타이머와 읽기 권한을 계정으로 옮긴다. | `code`, `editKey?`, `guestKey?` | `token`, `askMerge`, 3장 |
| `POST /account/merge` | 계정 | 이 브라우저의 기록을 계정과 합치거나 지운다. | `editKey`, `merge` | 3장 |
| `POST /account/logout-all` | 계정 | 모든 기기에서 로그아웃한다. | 없음 | 없음 |
| `POST /account/delete` | 계정 | 탈퇴한다. | 없음 | 없음 |

### 공유

자세한 내용: [타이머 공유 및 저장 API](타이머-공유-및-저장/api.md)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `POST /share` | 계정 | 공유 화면의 내용을 받는다. 처음이면 초대 링크를 만든다. | `characterId?` | `characterId`, `name`, `inviteUrl`, `viewerCount` |
| `POST /share/new-invite` | 계정 | 초대 링크를 새로 만든다. | `characterId?` | `POST /share`와 같다. |
| `POST /share/reset` | 계정 | 공유를 초기화한다. | `characterId?` | `POST /share`와 같다. |
| `POST /shared/join` | 보는 사람 | 초대 링크로 읽기 권한을 얻는다. | `inviteCode` | `GET /shared/{타이머 주소}`와 같다. |
| `GET /shared` | 보는 사람 | 공유받은 타이머 목록 | 없음 | `timers`(`address`, `name`의 목록) |
| `GET /shared/{타이머 주소}` | 보는 사람 | 공유받은 타이머 하나 | 없음 | `address`, `name`, `bosses`, `items`, `timer`. 내 타이머면 `mine: true`만 준다. |
| `POST /shared/remove` | 보는 사람 | 내 목록에서 지운다. | `address` | 없음 |

### 문의

자세한 내용: [문의 API](문의/api.md)

| API | 누가 | 하는 일 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| `POST /inquiry` | 계정 | 문의를 GitHub 이슈로 만든다. | `requestId`, `text` | `issueUrl` |

## 3. `GET /timer`의 내용

`POST /timer/import`, `POST /login`, `POST /account/merge`도 같은 내용을 준다.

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
  "events": {
    "revision": "2:4be0…",
    "list": [{ "id": "newyear-2027", "name": "새해 출석 이벤트", "icon": "bulb", "dueAt": 1799161200000, "noticeUrl": "https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn" }]
  },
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
    ],
    "todos": {
      "revision": "2:9c41…",
      "byCharacter": { "57": { "hiddenEvents": ["newyear-2027"] } }
    }
  }
}
```

| 값 | 내용 | 자세한 문서 |
|---|---|---|
| `account` | 디스코드 이름과 사진. 비로그인이면 `null` | [타이머 공유 및 저장](타이머-공유-및-저장/api.md) |
| `bosses` | 사용 중인 보스를 보여줄 순서대로 | [타이머 공유 및 저장](타이머-공유-및-저장/api.md), [보스 기록 개선](보스-기록-개선/api.md) |
| `items` | 사용 중인 아이템 칸과 기간 선택지를 보여줄 순서대로 | [기간제 아이템](기간제-아이템/api.md) |
| `events` | 사용 중인 이벤트. 순서는 정해져 있지 않다. | [할 일](할-일/api.md) |
| `timer` | 내 캐릭터 목록. 아직 타이머가 없으면 `null` | [타이머 공유 및 저장](타이머-공유-및-저장/api.md) |
| `records`, `extraRecords` | 첫 번째 입장 기록과, 두 번째부터의 입장 기록 | [보스 기록 개선](보스-기록-개선/api.md) |
| `hiddenBosses` | 가린 보스의 id | [보스 카드 가리기](보스-카드-가리기/api.md) |
| `itemSlots`, `hiddenItems` | 아이템 칸 자리의 이름과 사용 기록, 가린 아이템 칸의 id | [기간제 아이템](기간제-아이템/api.md) |
| `todos` | 캐릭터 id마다 가린 이벤트의 id. 가린 것이 없는 캐릭터는 빠진다. | [할 일](할-일/api.md) |

`GET /timer`에는 갖고 있는 `events.revision`과 `todos.revision`을 `X-Event-Revision`, `X-Todo-Revision` 헤더로 보낼 수 있다. 서버의 번호와 같으면 `events.list`와 `todos.byCharacter`가 각각 `null`이고, 갖고 있던 내용을 그대로 쓰면 된다.

`GET /shared/{타이머 주소}`의 `timer.characters`에는 공유한 캐릭터 하나만 있고, `createRequestId`가 없다. `events`와 `todos`도 없다.

# 할 일 API

> 상태: 초안 v4 (2026-12-27). 1차 배포 범위만 만들었고, 2차는 아직 만들지 않았다.
> 기준: [할 일 요구사항 초안 v14](todo-requirements.md), [DB 스키마 초안 v4](db-schema.md), [할 일 설계 초안 v10](todo-design.md)
> 요청과 응답, 거절의 공통 약속은 [전체 API](../api.md) 1장에 있다. `GET /timer`의 전체 모양은 3장에 있다.
> D-1 같은 표시는 요구사항의 항목이다.

## 1. API 목록

| API | 누가 | 하는 일 | 근거 |
|---|---|---|---|
| `POST /timer/todo/new` | 주인 | 내 할 일을 추가한다. | D-9, D-10, D-23 |
| `POST /timer/todo/edit` | 주인 | 내 할 일의 이름, 아이콘, 기한을 바꾼다. | D-16, D-17 |
| `POST /timer/todo/done` | 주인 | 내 할 일을 완료하거나 되돌린다. | D-18, D-19 |
| `POST /timer/todo/delete` | 주인 | 내 할 일을 지운다. | D-21 |
| `POST /timer/hidden` | 주인 | 이벤트를 가리거나 다시 보이게 한다. | D-8 |

1차 배포(요구사항 4장)에는 `POST /timer/hidden`과 2장의 불러오기만 넣는다. `/timer/todo/…`와 `todo_gone`은 2차에 넣는다.

거절 `code`를 두 개 더한다.

| HTTP | `code` | 뜻 |
|---|---|---|
| 409 | `todo_gone` | 다른 기기에서 할 일을 지웠거나 완료했다. |
| 409 | `event_gone` | 이벤트가 목록에서 빠졌다. |

## 2. 불러오기

`GET /timer`에 다음 값을 더한다.

```json
{
  "events": {
    "revision": "2:4be0…",
    "list": [{ "id": "newyear-2027", "name": "새해 출석 이벤트", "icon": "bulb", "dueAt": 1799161200000, "noticeUrl": "https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn" }]
  },
  "timer": {
    "todos": {
      "revision": "2:9c41…",
      "byCharacter": {
        "57": {
          "list": [{ "id": "3f2a…", "name": "반송된 택배", "icon": "parcel", "dueAt": 1800793800000 }],
          "hiddenEvents": ["newyear-2027"]
        }
      }
    }
  }
}
```

- `events`는 사용 중인 이벤트의 목록이다. 순서는 정해져 있지 않고, 사이트가 기한과 이름으로 정렬한다(D-2). 아직 타이머가 없는 유저도 받는다. 기한이 지난 이벤트가 올 수 있으며, 사이트가 보여주지 않는다(D-5).
- `timer.todos.byCharacter`는 캐릭터 id → 완료하지 않은 내 할 일(`list`)과 가린 이벤트의 id(`hiddenEvents`)다. `list`는 만든 순서대로 온다. 둘 다 없는 캐릭터는 빠진다. 사이트는 목록에 없는 이벤트의 id를 무시한다. 1차 배포에는 `list`가 없고 `hiddenEvents`만 있다.
- `icon`은 [보스 그림](../보스-기록-개선/api.md)과 같은 규칙으로 `img/todos/{icon}.png`를 불러온다. 값은 `bulb`(전구), `exp-coupon`(경험치 2배 쿠폰), `parcel`(택배 NPC)이다.
- `noticeUrl`은 이벤트 공지의 주소다. 공지가 없으면 `null`이다. 사이트는 메이플랜드 공식 사이트의 글만 링크로 만든다(D-28).
- **변경 번호:** 사이트는 사본에 있는 두 `revision`을 `X-Event-Revision`, `X-Todo-Revision` 헤더로 보낸다. 서버의 번호와 같으면 `events.list`나 `timer.todos.byCharacter`가 `null`로 오고, 사이트는 사본의 내용을 쓴다. 헤더가 없거나 번호가 다르면 모두 온다. 사본에 내용이 없으면 헤더를 보내지 않는다. 자세한 규칙은 [할 일 설계](todo-design.md) 3장에 있다.
- 헤더는 `GET /timer`에서만 본다. 로그인, 합치기, 기존 기록 옮기기의 응답에는 언제나 모두 넣는다.
- 예전에 열어 둔 탭은 `events`와 `todos`를 몰라 할 일을 보여주지 않는다.
- `GET /shared/{타이머 주소}`에는 `events`와 `todos`를 넣지 않는다(D-25).
- `POST /timer/import`는 할 일을 받지 않는다.

## 3. 저장

| API | 보내는 것 | 받는 것 |
|---|---|---|
| `POST /timer/todo/new` | `characterId`, `todoId`, `name`, `icon`, `dueAt` | `characterId`, `todoId`, 저장된 `name`, `icon`, `dueAt` |
| `POST /timer/todo/edit` | `characterId`, `todoId`, `name`, `icon`, `dueAt` | `characterId`, `todoId`, 저장된 `name`, `icon`, `dueAt` |
| `POST /timer/todo/done` | `characterId`, `todoId`, `done`(`true`면 완료, `false`면 되돌리기) | `characterId`, `todoId`, 저장된 `done` |
| `POST /timer/todo/delete` | `characterId`, `todoId` | 없음 |
| `POST /timer/hidden` | `characterId`, `eventId`, `hidden` | `characterId`, `eventId`, 저장된 `hidden` |

- `todoId`는 할 일을 추가할 때 브라우저가 만드는 UUID v4다. 모양이 틀리면 `invalid_input`이고 `field`는 `todoId`다. 응답을 못 받아 다시 보낼 때도 같은 값을 쓴다.
- `POST /timer/todo/new`는 같은 `todoId`의 할 일이 그 캐릭터에 이미 있으면 바꾸지 않고, 저장된 내용을 준다(D-23). 다른 캐릭터에 이미 있는 `todoId`면 `invalid_input`이고 `field`는 `todoId`다. 완료하지 않은 할 일이 이미 100개면 `invalid_input`이고 `field`는 `todos`다(D-9).
- 할 일의 `name`은 앞뒤 공백을 빼고 저장한다. 비었거나 닉네임보다 길면 `invalid_input`이고 `field`는 `name`이다(D-10). `icon`이 정해진 값이 아니면 `field`는 `icon`이다(D-11).
- `dueAt`이 이미 지난 시각이거나 날짜로 나타낼 수 없는 값이면 `invalid_input`이고 `field`는 `dueAt`이다. `POST /timer/todo/edit`에서는 지금 저장된 기한과 같으면 지났어도 받는다(D-16).
- `POST /timer/todo/edit`은 할 일이 없거나 이미 완료한 것이면 `todo_gone`이다. `POST /timer/todo/done`은 할 일이 없을 때만 `todo_gone`이고, 이미 그 상태면 성공이다. 되돌릴 때 완료하지 않은 할 일이 이미 100개면 `invalid_input`이고 `field`는 `todos`다(D-9). `done`이 `true`나 `false`가 아니면 `invalid_input`이고 `field`는 `done`이다. 서버는 완료한 지 5초가 지났는지 확인하지 않는다.
- `POST /timer/todo/delete`는 이미 지운 할 일이어도 성공이다(D-23).
- 할 일을 저장하는 응답에는 변경 번호가 없다. 사이트는 사본의 번호를 비운다. 다음에 불러올 때 번호를 보내지 않아 모두 받는다.
- `POST /timer/hidden`의 규칙은 [보스 카드 가리기 API](../보스-카드-가리기/api.md)와 같다. `bossId`, `itemId`, `eventId` 중 정확히 하나를 보낸다. 여럿을 보내거나 하나도 없으면 `invalid_input`이고 `field`는 `bossId`다. 이벤트를 가릴 때 사용하지 않는 이벤트면 `event_gone`이다. 다시 보이기는 이벤트가 목록에서 빠졌어도 성공이다.

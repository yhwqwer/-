# 보스 기록 개선 API

> 상태: 초안 v1 (2026-12-25)
> 기준: [보스 기록 개선 요구사항 초안 v12](boss-record-requirements.md), [DB 스키마 초안 v1](db-schema.md)
> 요청과 응답, 거절의 공통 약속은 [전체 API](../api.md) 1장에 있다. `GET /timer`의 전체 모양은 3장에 있다.
> 새 API는 없다. [타이머 공유 및 저장 API](../타이머-공유-및-저장/api.md)의 보스 목록과 기록 저장에 값을 더한다.
> B-2 같은 표시는 요구사항의 항목이다.

## 1. 불러오기

`GET /timer`와 `GET /shared/{타이머 주소}`에 다음 값을 더한다.

```json
{
  "bosses": [
    { "id": "zakum", "entrySlots": 2, "buttonText": null, "timeLabel": null, "image": "zakum" },
    { "id": "pianus", "entrySlots": 1, "buttonText": "⚔️ 피아누스의 비늘 수령 완료", "timeLabel": "수령 시각", "image": "pianus" }
  ],
  "timer": {
    "characters": [
      { "records": { "zakum": 1797672871000 }, "extraRecords": { "zakum": { "2": 1797680071000 } } }
    ]
  }
}
```

- `entrySlots`는 입장 기록을 몇 개까지 두는지다(B-9). 2 이상이면 입장마다 따로 도는 보스다(B-2).
- `buttonText`와 `timeLabel`은 기록 버튼 문구와 시각 이름이다(B-11, B-12). `null`이면 사이트의 기본값("⚔️ 지금 입장 완료", "입장 시각")을 쓴다.
- `image`는 보스 그림의 이름이다(B-14). 사이트는 `img/bosses/{image}.png`를 사이트 맨 위 주소 기준으로 불러온다. `null`이면 그림 대신 이름 끝의 이모지를 보여준다(B-15). 사이트는 영문 소문자, 숫자, `-`로만 된 이름만 쓰고, 다른 글자가 있으면 `null`처럼 다룬다.
- `records`는 보스마다 첫 번째 입장 기록의 시각이다. 두 번째부터는 `extraRecords`에 몇 번째 입장인지를 키로 담는다. 기록이 없는 입장은 빠진다. `entrySlots`를 넘는 입장 기록은 보내지 않는다(B-10).
- 첫 번째 입장을 `records`에 그대로 두고 나머지만 `extraRecords`로 더한 것은, 응답에 값을 더하기만 해서 API 버전을 올리지 않으려는 것이다([전체 API](../api.md)의 "API 버전"). 예전에 열어 둔 탭은 `extraRecords`를 모른 채 첫 번째 입장 기록만 보여준다.

## 2. 기록과 초기화

`POST /timer/record`와 `POST /timer/record/reset`에 `entryNo`를 더한다. 보내지 않아도 된다. `POST /timer/record`는 저장한 `entryNo`를 돌려준다.

- `entryNo`는 몇 번째 입장 기록인지다. `POST /timer/record`에서 없으면 첫 번째 입장이다. `POST /timer/record/reset`에서 없으면 그 보스의 입장 기록을 모두 지운다(B-4). 입장 기록 수를 넘어 숨긴 기록은 지우지 않는다(B-10). 예전에 열어 둔 탭은 `entryNo`를 보내지 않으므로 지금처럼 동작한다. 그래서 예전 탭의 초기화는 그 탭에 보이지 않는 두 번째부터의 입장 기록도 지운다. 이 동작은 그대로 둔다.
- `POST /timer/import`는 받은 기록을 첫 번째 입장 기록으로 옮긴다. 예전 사이트의 기록은 보스마다 하나이기 때문이다(B-7).
- `entryNo`가 1보다 작거나 그 보스의 `entrySlots`보다 크면 `invalid_input`으로 거절하고 `field`는 `entryNo`다(B-10).

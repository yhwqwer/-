# 할 일 그림

> 기준: [할 일 요구사항](todo-requirements.md) D-11

할 일의 그림 파일은 `public/img/todos/`에 있고, 빌드하면 사이트의 `img/todos/`에 그대로 복사된다. 이벤트마다 어느 파일을 쓸지는 DB의 `events.icon`이 정한다.

## 어디서 가져왔는지

그림은 [maplestory.io](https://maplestory.io)에서 가져왔다. 아래 표의 그림은 받은 그대로이고, 주소는 `https://maplestory.io/api/{지역}/{버전}/{종류}/{번호}/icon`이다.

| 파일 | 그림 | 지역과 버전 | 종류 | 번호 |
|---|---|---|---|---|
| `exp-coupon.png` | 경험치 2배 쿠폰 (1시간) | KMS 389 | item | 2450042 |
| `parcel.png` | 택배 NPC (Duey) | GMS 83 | npc | 9010009 |
| `thor.png` | 토르 (행복한 마을의 NPC) | KMS 389 | npc | 2002002 |
| `lilin-ring.png` | 리린의 반지 | KMS 389 | item | 1112405 |

`bulb.png`(퀘스트 알림 전구)는 `https://maplestory.io/api/wz/img/KMS/330/Effect/BasicEff.img/QuestAlert/Default/0`에서 받아, 전구 둘레의 빛을 지우고 전구 크기로 잘랐다. 그대로 쓰면 카드에서 전구가 너무 작게 보인다.

`golden-temple.png`(황금사원 맵 로고)는 `https://maplestory.io/api/wz/img/KMS/330/Map/MapHelper.img/mark/GoldTempleTH`에서 받아, 반투명한 회색 배경과 테두리를 지우고 건물 크기로 잘랐다.

## 그림을 더할 때

1. PNG를 `public/img/todos/`에 넣고 이 표에 적는다. 이름은 영문 소문자, 숫자, `-`만 쓴다.
2. 사이트를 배포한 뒤에 이벤트의 `icon`을 파일 이름(`.png` 뺀 것)으로 넣는다. 그림을 불러오지 못하면 그림 없이 보인다.

# 아이템 그림

> 기준: [기간제 아이템 요구사항](expiring-items-requirements.md) 3장 처음 넣는 아이템

아이템 칸의 그림 파일은 `public/img/items/`에 있고, 빌드하면 사이트의 `img/items/`에 그대로 복사된다. 칸과 기간 선택지마다 어느 파일을 쓸지는 DB의 `items.image`와 `item_options.image`가 정한다.

## 어디서 가져왔는지

그림은 [maplestory.io](https://maplestory.io)의 아이템 아이콘이다. 주소는 `https://maplestory.io/api/{지역}/{버전}/item/{번호}/icon`이다.

| 파일 | 쓰는 곳 | 지역과 버전 | 아이템 번호 |
|---|---|---|---|
| `water.png` | 펫 칸, 생명의 물 | GMS 83 | 5180000 |
| `premium-water.png` | 프리미엄 생명의 물 | KMS 389 | 5689000 |
| `msw-ring-30.png` | 코디 반지 칸, 30일권 | GMS 83 | 1112202 |
| `msw-ring-90.png` | 코디 반지 90일권 | GMS 83 | 1112206 |
| `pendant-slot.png` | 펜던트 슬롯 늘리기 칸, 30일권 | GMS 83 | 5550000 |

생명의 물 두 그림은 예전 펫 카드가 쓰던 것을 [보스 그림](../보스-기록-개선/boss-images.md)에서 옮겨 왔다. 나머지는 받은 그대로다.

## 눈 그림

모든 구역을 가렸을 때 보이는 "어라... 아무 것도 안보이네요"의 눈 그림(I-17)은 `public/img/eyes.svg`다. 이모지 글자는 기기마다 다르게 그려져서 그림 파일을 쓴다. 불러오지 못하면 👀 글자로 보인다.

- 가져온 곳: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)의 `assets/Eyes/Flat/eyes_flat.svg`. 받은 그대로다.
- 라이선스: MIT, Copyright (c) Microsoft Corporation.

## 그림을 더하거나 바꿀 때

1. PNG를 `public/img/items/`에 넣고 이 표에 적는다. 이름은 영문 소문자, 숫자, `-`만 쓴다.
2. 마이그레이션으로 그 칸이나 선택지의 `image`를 파일 이름(`.png` 뺀 것)으로 바꾼다. 서버 테스트가 모든 그림 파일이 있는지 확인한다.
3. 둘을 함께 배포한다. 그림을 불러오지 못하면 그림 없이 보인다.

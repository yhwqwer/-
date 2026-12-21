# 보스 그림

> 기준: [보스 기록 개선 요구사항](boss-record-requirements.md) B-13~B-16

보스 카드의 그림 파일은 `public/img/bosses/`에 있고, 빌드하면 사이트의 `img/bosses/`에 그대로 복사된다. 보스마다 어느 파일을 쓸지는 DB의 `bosses.image`가 정한다(B-14).

## 어디서 가져왔는지

그림은 [maplestory.io](https://maplestory.io)에서 받았다. 메이플랜드에 맞게 옛 버전(GMS v83)을 먼저 쓰고, 거기 없는 것만 다른 지역이나 버전에서 가져왔다.

| 파일 | 쓰는 보스 | 지역과 버전 | 종류와 번호 |
|---|---|---|---|
| `crackpiece.png` | 차원 균열의 조각 | GMS 83 | item 4031179 |
| `papulatus.png` | 파풀라투스 | GMS 83 | mob 8500002 |
| `pianus.png` | 피아누스 | GMS 83 | mob 8510000 |
| `crimsonwood.png` | 크림슨우드 (입장 NPC) | GMS 255 | npc 9201096 |
| `spookyworld.png` | 스푸키월드 (입장 NPC) | GMS 255 | npc 9201134 |
| `zakum.png` | 일반자쿰 | GMS 83 | mob 8800000 |
| `chaoszakum.png` | 카오스자쿰 | `zakum.png`에 색을 입힘 | |
| `horntail.png` | 혼테일 | GMS 83 | mob 8810000 |
| `bergamot.png` | 베르가모트 | GMS 83 | mob 7220003 |
| `dunas.png` | 듀나스 | GMS 83 | mob 8220010 |
| `nibelung.png` | 니벨룽겐 | GMS 83 | mob 8220013 |
| `masu.png` | 이름없는마수 | JMS 419 | mob 9400266 |
| `bluemushmom.png` | 블루머쉬맘 | GMS 83 | mob 8220007 |
| `toadboss.png` | 두꺼비영주 | KMS 389 | mob 6500011 |

주소는 `https://maplestory.io/api/{지역}/{버전}/{mob 또는 npc}/{번호}/render/stand`이다. 아이템은 `https://maplestory.io/api/{지역}/{버전}/item/{번호}/icon`이고, 32×32px PNG를 받은 그대로 넣었다. 예전 펫 카드의 생명의 물 그림은 펫 칸으로 옮겼다([아이템 그림](../기간제-아이템/item-images.md)).

## 어떻게 만들었는지

받은 그림은 움직이는 GIF라 크다. 아래처럼 손질해서 넣었다.

1. 첫 장면만 남긴다.
2. 둘레의 투명한 여백을 잘라 낸다.
3. 카드의 그림 칸(84×68px)의 2배인 168×136px 안에 들어가게 줄인다. 이보다 작은 그림은 키우지 않는다.
4. 256색 PNG로 저장한다.

카오스자쿰은 3번까지 한 일반자쿰 그림에 CSS의 `hue-rotate(230deg) saturate(1.6) brightness(0.95)`와 같은 계산으로 보라색을 입혔다.

## 그림을 더하거나 바꿀 때

1. 위처럼 만든 PNG를 `public/img/bosses/`에 넣고 이 표에 적는다. 이름은 영문 소문자, 숫자, `-`만 쓴다.
2. 마이그레이션으로 그 보스의 `image`를 파일 이름(`.png` 뺀 것)으로 바꾼다. 서버 테스트 609가 모든 보스의 그림 파일이 있는지 확인한다.
3. 둘을 함께 배포한다.

배포는 서버가 먼저라서, 사이트가 배포될 때까지 몇 분 동안은 새 그림을 불러오지 못해 이모지가 보인다(B-15).

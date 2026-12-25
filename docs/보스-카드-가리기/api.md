# 보스 카드 가리기 API

> 상태: 초안 v1 (2026-12-25)
> 기준: [보스 카드 가리기 요구사항 초안 v4](hide-cards-requirements.md), [DB 스키마 초안 v1](db-schema.md)
> 요청과 응답, 거절의 공통 약속은 [전체 API](../api.md) 1장에 있다. `GET /timer`의 전체 모양은 3장에 있다.
> H-1 같은 표시는 요구사항의 항목이다.

## 1. 불러오기

캐릭터마다 `hiddenBosses`를 더한다. 예: `"hiddenBosses": ["masu", "toadboss"]`

- `hiddenBosses`는 그 캐릭터가 가린 보스의 id 목록이다(H-1). 없으면 빈 목록이다. 목록에서 빠진 보스의 id도 올 수 있으며, 사이트는 보스 목록에 없는 id를 무시한다(H-14). 예전에 열어 둔 탭은 이 값을 몰라 모든 카드를 보여준다.
- `GET /shared/{타이머 주소}`도 `hiddenBosses`를 그대로 준다(H-11).
- `POST /timer/import`는 `hiddenBosses`를 받지 않는다. 예전 사이트에는 가리기가 없다(H-18).

## 2. `POST /timer/hidden`

주인만 할 수 있다. 보스 카드를 가리거나 다시 보이게 한다(H-1, H-9, H-15).

| | 내용 |
|---|---|
| 보내는 것 | `characterId`, `bossId`, `hidden`(`true`면 가리기, `false`면 다시 보이기) |
| 받는 것 | `characterId`, `bossId`, 저장된 `hidden` |

- 이미 그 상태여도 성공이다(H-9).
- 가리려는 보스가 목록에 없거나 사용하지 않는 보스면 `boss_gone`이다(H-15). 다시 보이기는 보스가 목록에서 빠졌어도 성공이다.
- `hidden`이 `true`나 `false`가 아니면 `invalid_input`이고 `field`는 `hidden`이다.
- 아이템 칸을 가릴 때는 `bossId` 대신 `itemId`를 보낸다([기간제 아이템 API](../기간제-아이템/api.md)). 이벤트를 가릴 때는 `eventId`를 보낸다([할 일 API](../할-일/api.md)). 셋 중 정확히 하나를 보낸다. 여럿을 보내거나 하나도 없으면 `invalid_input`이고 `field`는 `bossId`다.

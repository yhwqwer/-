# 문의 DB 스키마

> 상태: 초안 v3 (2026-12-25)
> 기준: [문의 요구사항 초안 v3](inquiry-requirements.md)
> 지금 DB 전체는 [전체 DB 스키마](../db-schema.md)에 있다.

## 1. 테이블

```sql
-- 보낸 문의 하나. 개수를 세고 같은 문의가 두 번 오는 것을 막는 데만 쓴다. 문의 내용은 저장하지 않는다.
CREATE TABLE inquiries (
  request_id TEXT    PRIMARY KEY,  -- 사이트가 만든 UUID v4 (Q-7)
  account_id TEXT    NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  issue_url  TEXT,                 -- 만든 이슈의 주소. 만드는 중이거나 확인하지 못했으면 NULL
  created_at INTEGER NOT NULL
);
CREATE INDEX inquiries_by_account ON inquiries (account_id, created_at);  -- 한 계정이 보낸 개수를 셀 때 쓴다
CREATE INDEX inquiries_by_time ON inquiries (created_at);                  -- 오래된 행을 찾을 때 쓴다
```

## 2. 동작별로 바뀌는 것

| 동작 | 바뀌는 것 |
|---|---|
| 문의 보내기 | 개수가 남았으면 행을 하나 더한다. 이슈를 만들면 `issue_url`을 적고, GitHub가 거절하면 그 행을 지운다. |
| 하루 한 번 (Cloudflare Cron Trigger) | 7일 지난 행을 지운다(Q-11). Cron Trigger는 무료 플랜에서 쓸 수 있다. |
| 탈퇴 | 그 계정의 행이 함께 지워진다(Q-11). |

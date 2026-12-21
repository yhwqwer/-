-- 보낸 문의. 개수를 세고 같은 문의가 두 번 오는 것을 막는 데만 쓴다. 문의 내용은 저장하지 않는다.
-- 자세한 내용은 docs/문의/db-schema.md에 있다.
CREATE TABLE inquiries (
  request_id TEXT    PRIMARY KEY,  -- 사이트가 만든 UUID v4
  account_id TEXT    NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  issue_url  TEXT,                 -- 만든 이슈의 주소. 만드는 중이거나 확인하지 못했으면 NULL
  created_at INTEGER NOT NULL
);
CREATE INDEX inquiries_by_account ON inquiries (account_id, created_at);
CREATE INDEX inquiries_by_time ON inquiries (created_at);

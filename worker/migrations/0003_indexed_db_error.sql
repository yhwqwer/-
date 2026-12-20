-- IndexedDB를 쓰지 못하는 브라우저가 얼마나 있는지 센다. 세는 방법은 docs/타이머-공유-및-저장/db-schema.md에 있다.
-- 비로그인 타이머를 만든 브라우저의 오류 이름. 예: 'InvalidStateError'. 쓸 수 있으면 NULL
ALTER TABLE timers ADD COLUMN indexed_db_error TEXT;

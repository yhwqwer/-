-- 이벤트 공지의 주소 (docs/할-일 D-28). 공지가 없으면 NULL
ALTER TABLE events ADD COLUMN notice_url TEXT CHECK (notice_url GLOB 'https://*');

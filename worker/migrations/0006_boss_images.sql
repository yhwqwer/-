-- 보스 그림과 마수의 이름. 규칙은 docs/보스-기록-개선/boss-record-requirements.md에 있다.

-- 그림 이름 (B-14). 사이트는 img/bosses/{image}.png를 보여준다. NULL이면 이름 끝의 이모지를 보여준다 (B-15).
ALTER TABLE bosses ADD COLUMN image TEXT;

-- 보스 그림은 보스 id와 같은 이름이다. 카오스자쿰은 일반자쿰에 색을 입힌 그림이다.
UPDATE bosses SET image = id WHERE id IN (
  'papulatus', 'pianus', 'crimsonwood', 'spookyworld', 'zakum', 'chaoszakum', 'horntail',
  'bergamot', 'dunas', 'nibelung', 'masu', 'bluemushmom', 'toadboss');
-- 펫은 생명의 물, 프리미엄 펫은 프리미엄 생명의 물을 함께 쓴다.
UPDATE bosses SET image = 'water' WHERE id IN ('pet1', 'pet2', 'pet3');
UPDATE bosses SET image = 'premium-water' WHERE id IN ('premiumpet1', 'premiumpet2', 'premiumpet3');

-- B-16
UPDATE bosses SET name = '이름없는마수 👹' WHERE id = 'masu';

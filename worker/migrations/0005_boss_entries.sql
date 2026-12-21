-- 입장마다 따로 도는 보스, 기록 버튼 문구, 새 보스. 규칙은 docs/보스-기록-개선/boss-record-requirements.md에 있다.

-- 입장 기록을 몇 개까지 두는지 (B-9). 입장마다 따로 도는 보스만 2 이상이다.
ALTER TABLE bosses ADD COLUMN entry_slots INTEGER NOT NULL DEFAULT 1 CHECK (entry_slots > 0);
-- 기록 버튼 문구와 시각 이름 (B-11, B-12). NULL이면 사이트의 기본값을 쓴다.
ALTER TABLE bosses ADD COLUMN button_text TEXT;
ALTER TABLE bosses ADD COLUMN time_label TEXT;

-- SQLite는 기본 키를 바꿀 수 없어서 새로 만들어 옮긴다. 지금 있는 기록은 모두 첫 번째 입장 기록이 된다 (B-7).
-- 보스마다 기록 하나였던 예전 테이블의 이름을 바꿔 두고, 같은 이름으로 새 테이블을 만든다.
ALTER TABLE boss_records RENAME TO boss_records_one_per_boss;
CREATE TABLE boss_records (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id),
  entry_no     INTEGER NOT NULL DEFAULT 1 CHECK (entry_no > 0),  -- 몇 번째 입장인지. 1부터
  cleared_at   INTEGER NOT NULL,
  PRIMARY KEY (character_id, boss_id, entry_no)
) WITHOUT ROWID;
INSERT INTO boss_records (character_id, boss_id, entry_no, cleared_at)
  SELECT character_id, boss_id, 1, cleared_at FROM boss_records_one_per_boss;
DROP TABLE boss_records_one_per_boss;

-- 새 보스 (B-8). 카오스자쿰은 일반자쿰(50) 다음, 혼테일은 카오스자쿰 다음이다.
INSERT INTO bosses (id, name, cooldown_minutes, sort_order) VALUES
  ('chaoszakum', '카오스자쿰 🗿', 10080, 52),
  ('horntail', '혼테일 🐉', 1440, 54);

-- 입장마다 따로 도는 보스 (B-1, B-2)
UPDATE bosses SET entry_slots = 2 WHERE id IN ('zakum', 'crimsonwood', 'chaoszakum');

-- 따로 정한 문구 (B-11, B-12)
UPDATE bosses SET button_text = '⚔️ 피아누스의 비늘 수령 완료', time_label = '수령 시각' WHERE id = 'pianus';
UPDATE bosses SET button_text = '⚔️ 퀘스트 보상 수령 완료', time_label = '수령 시각' WHERE id = 'bluemushmom';
UPDATE bosses SET button_text = '⚔️ 생명의 물 사용 완료', time_label = '사용 시각'
  WHERE id IN ('pet1', 'pet2', 'pet3', 'premiumpet1', 'premiumpet2', 'premiumpet3');

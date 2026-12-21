-- 캐릭터마다 가린 보스. 규칙은 docs/보스-카드-가리기/hide-cards-requirements.md에 있다.

-- 가린 보스만 적고, 다시 보이면 행을 지운다 (H-13). 캐릭터를 지우면 함께 지워진다 (H-16).
CREATE TABLE hidden_bosses (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  boss_id      TEXT    NOT NULL REFERENCES bosses(id) ON UPDATE CASCADE,
  PRIMARY KEY (character_id, boss_id)
) WITHOUT ROWID;

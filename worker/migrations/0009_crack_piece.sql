-- 차원 균열의 조각을 보스 목록 맨 앞에 더한다. 규칙은 docs/보스-기록-개선/boss-record-requirements.md B-8에 있다.
-- 하루에 한 번 받는다. 그림은 아이템 그림이다. 이름 끝의 이모지는 그림을 불러오지 못할 때 보인다 (B-15).
INSERT INTO bosses (id, name, cooldown_minutes, sort_order, entry_slots, button_text, time_label, image)
VALUES ('crackpiece', '차원 균열의 조각 🌀', 1440, 0, 1, '⚔️ 조각 수령 완료', '수령 시각', 'crackpiece');

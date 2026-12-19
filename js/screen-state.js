// 지금 화면에 보여줄 내용: 캐릭터 목록과 선택한 캐릭터.

import { CHARACTER_COUNT } from './timer-rules.js';

export function createScreenState(storage) {
  const characters = Array.from({ length: CHARACTER_COUNT }, (_, i) => {
    const id = `char${i + 1}`;
    return { id, number: i + 1, nickname: storage.readNickname(id) || `닉네임${i + 1}` };
  });
  return { characters, selected: characters[0] };
}

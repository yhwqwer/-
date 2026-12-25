// 맨 아래의 "가린 항목 n개"와, 모든 구역이 비었을 때의 큰 안내.
// 탭마다 따로 센다. 보스 타이머 탭은 보스와 아이템 칸을, 할 일 탭은 이벤트를 센다 (docs/기간제-아이템 I-17, I-18, docs/보스-카드-가리기 H-4, docs/할-일 D-8).

import { hiddenCountText, nothingShownText } from '../notices.js';
import { hiddenBossesOf, hiddenEventsOf, hiddenItemsOf, showsHiding } from '../screen-state.js';
import { openEventsOf } from '../timer-rules.js';
import { makeButton, makeElement } from './safe-element.js';

// eyesImage: 눈 그림 파일의 주소. 이모지 글자는 기기마다 다르게 그려져서 그림 파일을 쓴다.
export function createHiddenInfo({ document, now, eyesImage, onShowHiding }) {
  const count = makeButton(document, 'hidden-count', '', onShowHiding);
  const eyes = document.createElement('img');
  eyes.className = 'nothing-eyes';
  eyes.alt = '';
  // 그림을 불러오지 못하면 이모지 글자로 보여준다.
  eyes.addEventListener('error', () => eyes.replaceWith(makeElement(document, 'span', 'nothing-eyes', '👀')), { once: true });
  eyes.src = eyesImage;
  const nothing = makeElement(document, 'div', 'nothing-shown', eyes, makeElement(document, 'p', 'nothing-text', nothingShownText));
  const info = makeElement(document, 'div', 'hidden-info', nothing, count);
  document.getElementById('todo-tab').after(info);

  return {
    show({ bosses, items, events, selected, mode, page, hiding, showsTodo }) {
      // 목록에 없는 id는 세지 않는다 (H-14). 기한이 지난 이벤트도 화면에 없으므로 세지 않는다.
      const countHidden = (parts, hiddenIds) => parts.filter(({ id }) => hiddenIds.includes(id)).length;
      const open = openEventsOf(events, now());
      const total = showsTodo ? open.length : bosses.length + items.length;
      const hidden = showsTodo ? countHidden(open, hiddenEventsOf(selected)) : countHidden(bosses, hiddenBossesOf(selected)) + countHidden(items, hiddenItemsOf(selected));
      info.hidden = showsHiding({ hiding, page, mode }) || hidden === 0;
      nothing.hidden = hidden < total;
      count.textContent = hiddenCountText(hidden);
      count.dataset.count = String(hidden);
      // 공유받은 사람은 모드를 켤 수 없다 (H-11). 수정할 수 없는 동안에는 눈 모양 버튼이 없으므로 누를 수 없다.
      count.disabled = page.kind !== 'mine' || mode !== 'ready';
    },
  };
}

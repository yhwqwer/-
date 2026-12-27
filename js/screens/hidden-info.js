// 카드 위의 "가린 항목 n개"와, 모든 구역이 비었을 때의 큰 안내.
// "가린 항목 n개"를 누르면 가린 것이 펼쳐지고, 하나를 누르면 그것만 다시 보인다 (docs/보스-카드-가리기 H-4).
// 탭마다 따로 센다. 보스 타이머 탭은 보스와 아이템 칸을, 할 일 탭은 이벤트를 센다 (docs/기간제-아이템 I-17, I-18, docs/할-일 D-8).

import { hiddenCountText, nothingShownText } from '../notices.js';
import { hiddenPartsOf, partCardId, showsHiding } from '../screen-state.js';
import { openEventsOf } from '../timer-rules.js';
import { splitName } from './boss-name.js';
import { makeHiddenIcon } from './hiding-card.js';
import { makeButton, makeElement, makeImage } from './safe-element.js';

// imageFolders: 종류(boss, item, event)마다 그림 파일이 있는 폴더의 주소
// eyesImage: 눈 그림 파일의 주소. 이모지 글자는 기기마다 다르게 그려져서 그림 파일을 쓴다.
// onShowAgain: 가린 것 하나를 다시 보이게 할 때. (종류, 보스나 아이템 칸이나 이벤트)를 준다.
export function createHiddenInfo({ document, now, imageFolders, eyesImage, onShowAgain }) {
  let isOpen = false; // 목록을 펼쳤는지. 저장하지 않는다.
  let shownParts = '';
  let buttons = []; // 목록의 { kind, part, button }
  const text = makeElement(document, 'span', '');
  const count = makeButton(document, 'hidden-count', makeHiddenIcon(document), () => {
    isOpen = !isOpen;
    showOpen();
  });
  count.append(text);
  const list = makeElement(document, 'div', 'hidden-list');
  const bar = makeElement(document, 'div', 'hidden-bar', count, list);
  document.getElementById('boss-tab').before(bar);

  const eyes = document.createElement('img');
  eyes.className = 'nothing-eyes';
  eyes.alt = '';
  // 그림을 불러오지 못하면 이모지 글자로 보여준다.
  eyes.addEventListener('error', () => eyes.replaceWith(makeElement(document, 'span', 'nothing-eyes', '👀')), { once: true });
  eyes.src = eyesImage;
  const nothing = makeElement(document, 'div', 'nothing-shown', eyes, makeElement(document, 'p', 'nothing-text', nothingShownText));
  document.getElementById('todo-tab').after(nothing);

  function showOpen() {
    const opened = isOpen && !count.disabled;
    list.hidden = !opened;
    count.setAttribute('aria-expanded', String(opened));
  }

  function createButton({ kind, part }) {
    const name = nameOf(kind, part);
    const button = makeButton(document, 'show-again', '', () => onShowAgain(kind, part));
    button.append(...makeImage(document, imageFolders[kind], kind === 'event' ? part.icon : part.image),
      makeElement(document, 'span', 'show-again-name', name), makeElement(document, 'span', 'show-again-label', '다시 보이기'));
    button.dataset.kind = kind;
    button.dataset.id = part.id;
    return { kind, part, button };
  }

  // 카드의 가리기 버튼. 화면에 없으면 undefined
  const hideButtonOf = (kind, part) => [...document.querySelectorAll(`[data-${kind}]`)].find((card) => card.dataset[kind] === part.id)?.querySelector('.hide-card');

  return {
    // 가리거나 다시 보이게 한 뒤에 부른다. 누른 버튼이 사라져서 키보드로 하던 자리를 잃었으면 가까운 버튼으로 옮긴다.
    keepFocus(kind, part, isHidden) {
      const focused = document.activeElement;
      const isLost = !focused || focused === document.body || focused.disabled || Boolean(focused.closest('[hidden]'));
      if (!isLost) return;
      const next = isHidden ? count : list.hidden || bar.hidden ? hideButtonOf(kind, part) : buttons[0]?.button;
      next?.focus({ preventScroll: true });
    },
    show({ bosses, items, events, selected, saving, savingFirst, mode, page, hiding, showsTodo }) {
      // 목록에 없는 id는 세지 않는다 (H-14). 기한이 지난 이벤트도 화면에 없으므로 세지 않는다.
      const shown = showsTodo ? { event: openEventsOf(events, now()) } : { boss: bosses, item: items };
      const total = Object.values(shown).flat().length;
      const hidden = Object.entries(shown).flatMap(([kind, parts]) => hiddenPartsOf(selected, kind, parts).map((part) => ({ kind, part })));
      const isHiding = showsHiding({ hiding, page, mode });
      nothing.hidden = isHiding || hidden.length === 0 || hidden.length < total;
      bar.hidden = isHiding || hidden.length === 0;
      if (hidden.length === 0) isOpen = false;
      text.textContent = hiddenCountText(hidden.length);
      count.dataset.count = String(hidden.length);
      // 공유받은 사람은 다시 보이게 할 수 없다 (H-11). 수정할 수 없는 동안에도 펼치지 않는다.
      count.disabled = page.kind !== 'mine' || mode !== 'ready';
      showOpen();

      // 목록이 그대로면 버튼을 다시 만들지 않는다.
      if (JSON.stringify(hidden) !== shownParts) {
        shownParts = JSON.stringify(hidden);
        buttons = hidden.map(createButton);
        list.replaceChildren(...buttons.map(({ button }) => button));
      }
      for (const { kind, part, button } of buttons) {
        const isSaving = saving.has(partCardId(selected.id, kind, part.id));
        button.disabled = isSaving || savingFirst;
        button.setAttribute('aria-busy', String(isSaving));
      }
    },
  };
}

export const nameOf = (kind, part) => (kind === 'boss' ? splitName(part.name).text : part.name);

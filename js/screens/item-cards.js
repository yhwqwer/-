// 기간제 아이템 구역. 보스 카드 아래에 있다 (docs/기간제-아이템 I-14). 남은 시간을 1초마다 바꾼다.
// 아이템 칸마다 카드 하나이고, 자리마다 한 줄이다. 자리가 여럿인 칸(펫)은 카드 두 개 폭이다.
// 가리기 버튼은 보스 카드와 같다. 가린 칸은 숨기고, 가림 설정 모드에서는 칸 전체를 눌러 가리거나 다시 보이게 한다 (I-15). 모두 가리면 구역을 비운다 (I-16).

import { canEdit, hiddenItemsOf, itemCardId, itemSlotId, showsHiding } from '../screen-state.js';
import { itemEndOf, itemSlotOf, itemStageOf, slotLabelOf } from '../timer-rules.js';
import { listenHiding, makeHideButton, showHiding } from './hiding-card.js';
import { makeButton, makeElement, makeImage } from './safe-element.js';
import { formatEnd, formatTimeLeft } from './time-text.js';

const DAY_MINUTES = 24 * 60;

// imageFolder: 아이템 그림 파일이 있는 폴더의 주소
export function createItemCards({ document, now, imageFolder, onUse, onUseAt, onReset, onRename, onToggleHidden, onHide }) {
  const section = document.getElementById('item-section');
  const container = document.getElementById('item-list');
  let cards = new Map(); // 아이템 칸 id → 카드
  let shownItems = '';
  let isHiding = false; // 화면이 가림 설정 모드인지

  const createImage = (image) => makeImage(document, imageFolder, image);

  function createCard(item) {
    const options = item.options.map((option) => `${durationText(option)}`).join(' · ');
    const heading = makeElement(document, 'div', 'item-heading', makeElement(document, 'div', 'item-name', item.name), makeElement(document, 'div', 'item-sub', options));
    const header = makeElement(document, 'div', 'item-header', makeElement(document, 'span', 'item-art', ...createImage(item.image)), heading);
    const slots = Array.from({ length: item.slots }, (_, i) => createSlot(item, i + 1));
    const hideButton = makeHideButton(document, item.name, () => onHide(item));
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');
    const element = makeElement(document, 'div', `item-card${item.slots > 1 ? ' wide' : ''}`, header, hideButton, makeElement(document, 'ul', 'item-slots', ...slots.map((slot) => slot.element)), message);
    element.dataset.item = item.id;
    listenHiding(element, () => isHiding, () => onToggleHidden(item));
    return { element, slots, message, hideButton, interval: null };
  }

  function createSlot(item, slotNo) {
    const label = slotLabelOf(item, slotNo);
    const rename = makeButton(document, 'item-slot-name', '', () => onRename(item, slotNo));
    rename.title = `${label} 이름 바꾸기`;
    const used = makeElement(document, 'div', 'item-used');
    const ends = makeElement(document, 'div', 'item-ends');
    const useAt = makeButton(document, 'item-tool item-use-at', '🕒', () => onUseAt(item, slotNo));
    useAt.title = `${label}에 쓴 것과 시각 입력`;
    useAt.setAttribute('aria-label', useAt.title);
    const reset = makeButton(document, 'item-tool item-reset', '✕', () => onReset(item, slotNo));
    reset.title = `${label} 기록 지우기`;
    reset.setAttribute('aria-label', reset.title);
    const tools = makeElement(document, 'span', 'item-tools', useAt, reset);
    const left = makeElement(document, 'div', 'item-left');
    const uses = item.options.map((option, i) => {
      const button = makeButton(document, `item-use${i > 0 ? ' premium' : ''}`, '', () => onUse(item, slotNo, option));
      button.append(...createImage(option.image ?? item.image), durationText(option));
      button.title = `${label}에 ${option.name} 지금 사용`;
      button.dataset.option = option.id;
      return button;
    });
    const buttons = makeElement(document, 'div', 'item-buttons', ...uses);
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');
    const who = makeElement(document, 'div', 'item-who', ...(item.namedSlots ? [rename] : []), used);
    const when = makeElement(document, 'div', 'item-when', makeElement(document, 'div', 'item-time-line', ends, tools), left);
    const element = makeElement(document, 'li', 'item-slot', who, when, buttons, message);
    element.dataset.slot = String(slotNo);
    return { element, rename, used, ends, left, useAt, reset, tools, uses, buttons, message, endAt: null };
  }

  function showSlot(slot, item, slotNo, character, { saving, notice, editable, disabled, unsaved }) {
    const { name, option, usedAt } = itemSlotOf(character, item, slotNo);
    slot.rename.replaceChildren(name ?? slotLabelOf(item, slotNo), ...(editable ? [makeElement(document, 'span', 'item-pen', '✎')] : []));
    slot.rename.classList.toggle('unnamed', name === null);
    slot.rename.disabled = !editable || disabled;
    slot.element.setAttribute('aria-busy', String(saving));
    slot.endAt = option ? itemEndOf(usedAt, option.durationMinutes) : null;
    if (option) slot.used.replaceChildren(...createImage(option.image ?? item.image), `${option.name} 사용`);
    else slot.used.textContent = '아직 쓰지 않음';
    if (saving) {
      slot.ends.replaceChildren(makeElement(document, 'span', 'loading-dots',
        makeElement(document, 'span', '', '.'), ' ', makeElement(document, 'span', '', '.'), ' ', makeElement(document, 'span', '', '.')));
    } else if (option) {
      slot.ends.replaceChildren(...formatEnd(document, new Date(slot.endAt), 'item-day'));
    } else {
      slot.ends.textContent = '기록 없음';
    }
    slot.tools.hidden = !editable;
    slot.buttons.hidden = !editable;
    slot.useAt.disabled = disabled;
    slot.reset.disabled = disabled || unsaved || !option;
    for (const button of slot.uses) button.disabled = disabled;
    slot.message.hidden = !notice;
    slot.message.textContent = notice?.line ?? '';
    slot.message.dataset.kind = notice?.kind ?? '';
  }

  // disabled: 가리기 버튼을 누를 수 없는지
  function showHidden(card, item, { isHidden, isSaving, notice, editable, disabled }) {
    const inner = card.slots.flatMap((slot) => [slot.rename, slot.tools, slot.buttons]);
    showHiding(card.element, { name: item.name, isHiding, isHidden, isSaving, inner, hideButton: card.hideButton, editable, disabled, isSavingHidden: isSaving });
    card.message.hidden = !notice;
    card.message.textContent = notice?.line ?? '';
    card.message.dataset.kind = notice?.kind ?? '';
  }

  function showTimeLeft(card) {
    const at = now();
    let ticking = false;
    for (const slot of card.slots) {
      if (slot.endAt === null || slot.element.getAttribute('aria-busy') === 'true') {
        slot.element.dataset.stage = slot.endAt === null ? 'empty' : '';
        slot.left.textContent = '';
        continue;
      }
      const timeLeft = slot.endAt - at;
      const stage = itemStageOf(timeLeft);
      slot.element.dataset.stage = stage;
      slot.left.textContent = stage === 'over' ? '끝남' : formatTimeLeft(timeLeft);
      if (stage !== 'over') ticking = true;
    }
    if (!ticking) clearInterval(card.interval);
  }

  return {
    show({ items, selected, saving, savingFirst, messages, mode, page, hiding }) {
      isHiding = showsHiding({ hiding, page, mode });
      const hidden = new Set(hiddenItemsOf(selected));
      // 목록이 그대로면 카드를 다시 만들지 않는다.
      if (JSON.stringify(items) !== shownItems) {
        shownItems = JSON.stringify(items);
        for (const { interval } of cards.values()) clearInterval(interval);
        cards = new Map(items.map((item) => [item.id, createCard(item)]));
        container.replaceChildren(...[...cards.values()].map(({ element }) => element));
      }
      // 모두 가렸으면 구역을 비운다. 가림 설정 모드에서는 가린 칸도 흐리게 보인다 (I-16).
      section.hidden = items.length === 0 || (items.every(({ id }) => hidden.has(id)) && !isHiding);

      const editable = canEdit({ page, mode });
      for (const item of items) {
        const card = cards.get(item.id);
        clearInterval(card.interval);
        const cardId = itemCardId(selected.id, item.id);
        // 칸을 가리는 동안에는 그 칸의 자리를 저장할 수 없다. 보스 카드와 같다.
        const isSavingHidden = saving.has(cardId);
        card.slots.forEach((slot, i) => {
          const id = itemSlotId(selected.id, item.id, i + 1);
          const isSaving = saving.has(id);
          const disabled = isSaving || isSavingHidden || savingFirst || mode !== 'ready';
          showSlot(slot, item, i + 1, selected, { saving: isSaving, notice: messages.get(id), editable, disabled, unsaved: selected.unsaved });
        });
        // 자리를 저장하는 동안에는 칸을 가릴 수 없다.
        const isSavingSlot = card.slots.some((slot, i) => saving.has(itemSlotId(selected.id, item.id, i + 1)));
        showHidden(card, item, {
          isHidden: hidden.has(item.id), isSaving: isSavingHidden, notice: messages.get(cardId),
          editable, disabled: isSavingHidden || isSavingSlot || savingFirst || mode !== 'ready',
        });
        card.interval = setInterval(() => showTimeLeft(card), 1000);
        showTimeLeft(card);
      }
    },
  };
}

// 기간 버튼의 글자. 예: 30일
function durationText(option) {
  return option.durationMinutes % DAY_MINUTES === 0 ? `${option.durationMinutes / DAY_MINUTES}일` : option.name;
}

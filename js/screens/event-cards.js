// 할 일 탭의 이벤트 (docs/할-일). 남은 시간을 1초마다 바꾸고, 기한이 지나면 뺀다 (D-5).
// 이벤트는 보거나 가릴 수만 있다 (D-7).

import { eventCardId, hiddenEventsOf, showsHiding } from '../screen-state.js';
import { eventStageOf, openEventsOf } from '../timer-rules.js';
import { listenHiding, showHiding } from './hiding-card.js';
import { makeElement, makeImage } from './safe-element.js';
import { formatEnd, formatTimeLeft } from './time-text.js';

// imageFolder: 할 일 그림 파일이 있는 폴더의 주소
// onDue: 화면을 열어 둔 사이에 기한이 지난 이벤트가 있을 때. 화면을 다시 그린다.
export function createEventCards({ document, now, imageFolder, onToggleHidden, onDue }) {
  const section = document.getElementById('event-section');
  const container = document.getElementById('event-list');
  const empty = document.getElementById('no-events');
  let cards = new Map(); // 이벤트 id → 카드
  let shownEvents = '';
  let interval = null;
  let isHiding = false; // 화면이 가림 설정 모드인지

  function createCard(event) {
    const header = makeElement(document, 'div', 'item-header',
      makeElement(document, 'span', 'item-art', ...makeImage(document, imageFolder, event.icon)),
      makeElement(document, 'div', 'item-name', event.name));
    const due = makeElement(document, 'div', 'event-due', ...formatEnd(document, new Date(event.dueAt), 'event-day'));
    const left = makeElement(document, 'div', 'event-left');
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');
    const element = makeElement(document, 'div', 'item-card event-card', header, due, left, message);
    element.dataset.event = event.id;
    listenHiding(element, () => isHiding, () => onToggleHidden(event));
    return { element, left, message };
  }

  function showTimeLeft(events) {
    const at = now();
    if (events.some(({ dueAt }) => dueAt <= at)) return onDue();
    for (const { id, dueAt } of events) {
      const { element, left } = cards.get(id);
      element.dataset.stage = eventStageOf(dueAt - at);
      left.textContent = formatTimeLeft(dueAt - at);
    }
  }

  return {
    show({ events, hasEventList, selected, saving, messages, mode, page, hiding, showsTodo }) {
      clearInterval(interval);
      if (!showsTodo) return;
      isHiding = showsHiding({ hiding, page, mode });
      const open = openEventsOf(events, now());
      const hidden = new Set(hiddenEventsOf(selected));
      // 목록이 그대로면 카드를 다시 만들지 않는다.
      if (JSON.stringify(open) !== shownEvents) {
        shownEvents = JSON.stringify(open);
        cards = new Map(open.map((event) => [event.id, createCard(event)]));
        container.replaceChildren(...[...cards.values()].map(({ element }) => element));
      }
      // 모두 가렸으면 구역을 비운다. 가림 설정 모드에서는 가린 것도 흐리게 보인다.
      section.hidden = open.every(({ id }) => hidden.has(id)) && !(isHiding && open.length > 0);
      // 아직 서버에서 목록을 받은 적이 없으면 이벤트가 없다고 말하지 않는다 (D-27).
      empty.hidden = !hasEventList || open.length > 0;

      for (const event of open) {
        const { element, message } = cards.get(event.id);
        const id = eventCardId(selected.id, event.id);
        const notice = messages.get(id);
        showHiding(element, { name: event.name, isHiding, isHidden: hidden.has(event.id), isSaving: saving.has(id) });
        message.hidden = !notice;
        message.textContent = notice?.line ?? '';
        message.dataset.kind = notice?.kind ?? '';
      }
      if (open.length === 0) return;
      interval = setInterval(() => showTimeLeft(open), 1000);
      showTimeLeft(open);
    },
  };
}

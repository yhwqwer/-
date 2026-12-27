// 카드의 가리기. 보스 카드, 아이템 칸, 이벤트가 함께 쓴다.
// 평소에는 카드 오른쪽 위의 버튼으로 가린다 (docs/보스-카드-가리기 H-19).
// 가림 설정 모드에서는 카드 전체가 하나의 버튼이고, 누르면 가리거나 다시 보이게 한다 (H-3).

import { makeButton, makeElement, makeIcon } from './safe-element.js';

// 빗금 그은 눈. "가린 항목 n개"에도 쓴다.
export const makeHiddenIcon = (document) => makeIcon(document, 'hidden-icon', '0 0 24 24',
  'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M4 20L20 4');

// 카드에 넣을 가리기 버튼. 툴팁에는 "가리기"만 보이고, 화면을 읽어 주는 프로그램은 name까지 읽는다.
// 브라우저의 툴팁(title)은 늦게 뜨고 겹쳐 보이므로 쓰지 않는다.
export function makeHideButton(document, name, onHide) {
  const tooltip = makeElement(document, 'span', 'hide-tooltip', '가리기');
  tooltip.setAttribute('aria-hidden', 'true');
  const button = makeButton(document, 'hide-card', makeHiddenIcon(document), onHide);
  button.append(tooltip);
  button.setAttribute('aria-label', `${name} 가리기`);
  return button;
}

// isHiding: 지금 가림 설정 모드인지 알려 주는 함수
export function listenHiding(element, isHiding, onToggle) {
  // 카드 안의 버튼보다 먼저 받아서, 기록하지 않고 가리기만 바꾼다.
  const toggle = (event) => {
    if (!isHiding()) return;
    event.preventDefault();
    event.stopPropagation();
    onToggle();
  };
  element.addEventListener('click', toggle, true);
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.repeat) event.preventDefault(); // 누르고 있으면 가렸다가 다시 보이기를 되풀이한다
    else toggle(event);
  }, true);
}

// 가린 카드를 숨기거나 흐리게 보여준다. inner: 모드에서 키보드로 가지 못하게 할, 카드 안의 버튼이 있는 곳
// hideButton: 가리기 버튼   editable: 버튼을 보여줄지   disabled: 누를 수 없는지   isSavingHidden: 가리기를 저장하는 중인지
export function showHiding(element, { name, isHiding, isHidden, isSaving, inner = [], hideButton, editable, disabled, isSavingHidden }) {
  hideButton.hidden = isHiding || !editable;
  hideButton.disabled = disabled;
  hideButton.setAttribute('aria-busy', String(isSavingHidden));
  element.hidden = isHidden && !isHiding;
  element.classList.toggle('is-hiding', isHiding);
  element.classList.toggle('is-hidden', isHiding && isHidden);
  element.setAttribute('aria-busy', String(isSaving));
  for (const inside of inner) inside.toggleAttribute('inert', isHiding);
  if (isHiding) {
    element.setAttribute('role', 'button');
    element.tabIndex = 0;
    element.setAttribute('aria-pressed', String(isHidden)); // 눌려 있으면 가린 것이다
    element.setAttribute('aria-label', `${name} 가리기`);
  } else {
    for (const attribute of ['role', 'tabindex', 'aria-pressed', 'aria-label']) element.removeAttribute(attribute);
  }
}

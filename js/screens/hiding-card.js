// 가림 설정 모드의 카드 (docs/보스-카드-가리기 H-3). 보스 카드, 아이템 칸, 이벤트가 함께 쓴다.
// 모드에서는 카드 전체가 하나의 버튼이고, 누르면 가리거나 다시 보이게 한다.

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
export function showHiding(element, { name, isHiding, isHidden, isSaving, inner = [] }) {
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

// 방금 가린 것을 바로 되돌리는 알림 (docs/보스-카드-가리기 H-20). 화면 아래에 잠깐 떴다가 사라진다.

import { hiddenNoticeText } from '../notices.js';
import { hiddenPartsOf, partCardId } from '../screen-state.js';
import { nameOf } from './hidden-info.js';
import { makeButton, makeElement, makeIcon } from './safe-element.js';

export const NOTICE_MS = 5000; // 알림을 보여주는 시간

const CIRCLE = 'M10 2a8 8 0 1 1 0 16a8 8 0 1 1 0-16';

// onExpire: 알림을 보여줄 시간이 지났을 때. 그 알림의 justHidden을 준다.
export function createHiddenNotice({ document, now, onUndo, onExpire }) {
  const text = makeElement(document, 'span', 'hidden-notice-text');
  const ring = makeElement(document, 'span', 'hidden-notice-ring');
  const undo = makeButton(document, 'hidden-notice-undo', ring, onUndo);
  undo.append('되돌리기');
  const notice = makeElement(document, 'div', 'hidden-notice', text, undo);
  notice.hidden = true;
  // 화면을 읽어 주는 프로그램이 알림을 읽게 하려면, 알림을 넣기 전부터 있는 요소여야 한다.
  const place = makeElement(document, 'div', '', notice);
  place.setAttribute('role', 'status');
  document.body.append(place);
  let shown = null;
  let timer = null;
  let startedAt = 0; // 시간을 재기 시작한 때
  let shownRing = ''; // 지금 고리가 무엇을 보여주는지
  let isSaving = false; // 되돌리는 중인지

  // 되돌리는 중이면 끝날 때까지 알림을 남겨 둔다.
  function startTimer() {
    startedAt = now();
    timer = setTimeout(() => (isSaving ? startTimer() : onExpire(shown)), NOTICE_MS);
  }

  // 알림이 사라질 때까지 차오르는 고리. 되돌리는 중에는 CSS가 돌린다.
  // 그대로면 다시 만들지 않는다. 다시 만들면 움직임이 처음부터 시작하므로, 지난 시간만큼 건너뛴다.
  function showRing(isShown) {
    const next = isShown ? `${startedAt}/${isSaving}` : '';
    if (next === shownRing) return;
    shownRing = next;
    if (!isShown) return;
    const icon = makeIcon(document, '', '0 0 20 20', CIRCLE, CIRCLE);
    icon.lastChild.style.animationDuration = `${NOTICE_MS}ms`;
    icon.lastChild.style.animationDelay = `${startedAt - now()}ms`;
    ring.replaceChildren(icon);
  }

  return {
    show({ justHidden, selected, saving, savingFirst, mode, showsTodo }) {
      if (justHidden !== shown) {
        clearTimeout(timer);
        shown = justHidden;
        if (shown) startTimer();
      }
      isSaving = Boolean(justHidden) && saving.has(partCardId(justHidden.characterId, justHidden.kind, justHidden.part.id));
      // 다른 캐릭터나 다른 탭으로 갔으면 보여주지 않는다. 무엇이 되돌아왔는지 볼 수 없다.
      // 다른 기기에서 다시 보이게 했을 수도 있어서, 아직 가려져 있는지도 본다.
      const isShown = justHidden && mode === 'ready' && selected?.id === justHidden.characterId
        && (justHidden.kind === 'event') === showsTodo
        && hiddenPartsOf(selected, justHidden.kind, [justHidden.part]).length > 0;
      notice.hidden = !isShown;
      showRing(isShown);
      if (!isShown) return;
      text.textContent = hiddenNoticeText(nameOf(justHidden.kind, justHidden.part));
      undo.disabled = isSaving || savingFirst;
      undo.setAttribute('aria-busy', String(isSaving));
    },
  };
}

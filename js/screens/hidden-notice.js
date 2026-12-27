// 방금 가린 것을 바로 되돌리는 알림 (docs/보스-카드-가리기 H-20). 화면 아래에 잠깐 떴다가 사라진다.

import { hiddenNoticeText } from '../notices.js';
import { hiddenPartsOf, partCardId } from '../screen-state.js';
import { nameOf } from './hidden-info.js';
import { makeButton, makeElement } from './safe-element.js';

export const NOTICE_MS = 5000; // 알림을 보여주는 시간

// onExpire: 알림을 보여줄 시간이 지났을 때. 그 알림의 justHidden을 준다.
export function createHiddenNotice({ document, onUndo, onExpire }) {
  const text = makeElement(document, 'span', 'hidden-notice-text');
  const undo = makeButton(document, 'hidden-notice-undo', '되돌리기', onUndo);
  const notice = makeElement(document, 'div', 'hidden-notice', text, undo);
  notice.hidden = true;
  // 화면을 읽어 주는 프로그램이 알림을 읽게 하려면, 알림을 넣기 전부터 있는 요소여야 한다.
  const place = makeElement(document, 'div', '', notice);
  place.setAttribute('role', 'status');
  document.body.append(place);
  let shown = null;
  let timer = null;
  let isSaving = false; // 되돌리는 중인지

  // 되돌리는 중이면 끝날 때까지 알림을 남겨 둔다.
  function startTimer() {
    timer = setTimeout(() => (isSaving ? startTimer() : onExpire(shown)), NOTICE_MS);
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
      if (!isShown) return;
      text.textContent = hiddenNoticeText(nameOf(justHidden.kind, justHidden.part));
      undo.disabled = isSaving || savingFirst;
      undo.setAttribute('aria-busy', String(isSaving));
    },
  };
}

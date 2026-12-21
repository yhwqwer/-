// 타이머 위에 보여주는 안내: 불러오는 중, 로그인하는 중, 서버 장애, 열 수 없는 타이머와 초대 링크, 미뤄 둔 합치기.

import { statusNotice } from '../notices.js';
import { makeMovingScreen } from './login.js';
import { makeButton, makeElement } from './safe-element.js';

// actions: 안내의 버튼(notices.js의 action)을 눌렀을 때 할 일
export function createTimerStatus({ document, now, actions }) {
  const container = document.getElementById('timer-status');
  container.setAttribute('role', 'status');
  let shown = null;

  function makeContent(state, notice) {
    if (state.mode === 'logging_in') return [makeMovingScreen(document, state.hasGuestTimer)];
    if (state.mode === 'loading') {
      if (state.hasContent) return [makeElement(document, 'div', 'status-updating', '⏳ 최신 내용을 불러오는 중...')];
      const dots = makeElement(document, 'div', 'loading-dots', ...['', '', ''].map(() => makeElement(document, 'span')));
      return [makeElement(document, 'div', 'status-loading', dots, '타이머를 불러오고 있어요')];
    }
    if (!notice) return [];
    const buttons = (notice.buttons ?? []).map(({ label, action }) => {
      const button = makeButton(document, 'btn-manual status-button', label, () => actions[action]());
      button.dataset.action = action;
      return button;
    });
    return [makeElement(document, 'div', 'status-notice',
      makeElement(document, 'div', 'status-title', notice.title),
      ...(notice.todo ? [makeElement(document, 'div', 'status-todo', notice.todo)] : []),
      notice.text,
      ...(notice.reasons ? [makeElement(document, 'ul', 'status-reasons', ...notice.reasons.map((reason) => makeElement(document, 'li', '', reason)))] : []),
      ...(notice.note ? [makeElement(document, 'div', '', notice.note)] : []),
      ...buttons,
    )];
  }

  return {
    show(state) {
      const notice = statusNotice(state, now());
      const status = JSON.stringify([state.mode, state.hasContent, notice]);
      if (status === shown) return;
      shown = status;
      container.dataset.mode = state.mode;
      if (notice?.count === undefined) delete container.dataset.count;
      else container.dataset.count = String(notice.count);
      container.replaceChildren(...makeContent(state, notice));
    },
  };
}

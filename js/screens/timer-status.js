// 타이머 위에 보여주는 안내: 불러오는 중, 서버 장애, 열 수 없는 타이머, 캐릭터가 없는 타이머.

import { statusNotice } from '../notices.js';
import { makeButton, makeElement } from './safe-element.js';

export function createTimerStatus({ document, now, onRetry, onStartNew }) {
  const container = document.getElementById('timer-status');
  container.setAttribute('role', 'status');
  const actions = { retry: onRetry, start_new: onStartNew };
  let shown = null;

  function makeContent(state) {
    if (state.mode === 'loading') {
      if (state.hasContent) return [makeElement(document, 'div', 'status-updating', '⏳ 최신 내용을 불러오는 중...')];
      const dots = makeElement(document, 'div', 'loading-dots', ...['', '', ''].map(() => makeElement(document, 'span')));
      return [makeElement(document, 'div', 'status-loading', dots, '타이머를 불러오고 있어요')];
    }
    const notice = statusNotice(state, now());
    if (!notice) return [];
    const buttons = notice.button ? [makeButton(document, 'btn-manual status-button', notice.button.label, actions[notice.button.action])] : [];
    return [makeElement(document, 'div', 'status-notice', makeElement(document, 'div', 'status-title', notice.title), notice.text, ...buttons)];
  }

  return {
    show(state) {
      const status = JSON.stringify([state.mode, state.hasContent, state.loadedAt, state.characters.length === 0]);
      if (status === shown) return;
      shown = status;
      container.dataset.mode = state.mode;
      container.replaceChildren(...makeContent(state));
    },
  };
}

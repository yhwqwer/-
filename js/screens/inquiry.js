// 화면 오른쪽 아래의 문의 버튼과 문의 창 (docs/문의/screen-design.md). 모달이 아니라서 열어 둔 채로 타이머를 쓸 수 있다.

import { inquiryNotice } from '../notices.js';
import { MAX_INQUIRY_LENGTH, countLetters } from '../timer-rules.js';
import { makeButton, makeElement } from './safe-element.js';

// 서버가 준 주소라도 GitHub 주소가 아니면 링크로 만들지 않는다 (C-1). javascript: 주소는 누르면 스크립트가 실행된다.
const isIssueUrl = (url) => typeof url === 'string' && url.startsWith('https://github.com/');

// onLogIn: 로그인 버튼을 눌렀을 때   onSend(text): 보내기를 눌렀을 때
export function createInquiryWidget({ document, onLogIn, onSend }) {
  const root = document.getElementById('inquiry');
  const panel = document.getElementById('inquiry-panel');
  const toggleButton = document.getElementById('open-inquiry');
  const notice = inquiryNotice;

  let canWrite = false; // 로그인해서 문의를 쓸 수 있는지
  let view = 'write'; // 'write' 쓰기 | 'sending' 보내는 중 | 'sent' 보냄
  let failure = null; // 보내지 못한 이유 (notices.js의 inquiryFailedNotice)
  let issueUrl = null;

  // 닫았다 열어도 쓰던 내용이 남도록 입력란은 한 번만 만든다.
  const input = makeElement(document, 'textarea', 'inquiry-input');
  input.placeholder = notice.placeholder;
  input.setAttribute('aria-label', notice.title);
  const count = makeElement(document, 'span', 'inquiry-count');
  const sendButton = makeButton(document, 'btn-primary inquiry-send', notice.send, () => onSend(input.value.trim()));
  input.addEventListener('input', updateSendButton);

  const closeButton = makeButton(document, 'modal-close inquiry-close', '✕', () => setOpen(false));
  closeButton.setAttribute('aria-label', '닫기');
  const head = makeElement(document, 'div', 'inquiry-head', makeElement(document, 'div', 'inquiry-title', notice.title), closeButton);

  toggleButton.addEventListener('click', () => setOpen(panel.hidden));
  document.addEventListener('keydown', (event) => {
    // 모달이 열려 있으면 Esc는 모달을 닫는다.
    if (event.key === 'Escape' && !panel.hidden && !document.querySelector('dialog[open]')) setOpen(false);
  });

  function setOpen(isOpen) {
    panel.hidden = !isOpen;
    root.classList.toggle('is-open', isOpen);
    toggleButton.setAttribute('aria-expanded', String(isOpen));
    if (isOpen && canWrite && view === 'write') input.focus();
  }

  function updateSendButton() {
    const letters = countLetters(input.value.trim());
    count.textContent = `${letters} / ${MAX_INQUIRY_LENGTH}`;
    count.classList.toggle('is-over', letters > MAX_INQUIRY_LENGTH);
    const isSending = view === 'sending';
    input.disabled = isSending;
    sendButton.disabled = isSending || letters === 0 || letters > MAX_INQUIRY_LENGTH;
    sendButton.classList.toggle('is-waiting', isSending);
    sendButton.textContent = isSending ? `⏳ ${notice.sending}` : notice.send;
  }

  function makeLogIn() {
    return [
      makeElement(document, 'div', 'inquiry-notice', notice.logIn),
      makeButton(document, 'btn-discord inquiry-log-in', notice.logInButton, onLogIn),
    ];
  }

  function makeWrite() {
    updateSendButton();
    const alert = failure && makeElement(document, 'div', 'modal-alert inquiry-alert', failure.text);
    if (alert) {
      alert.dataset.kind = failure.kind;
      alert.setAttribute('role', 'alert');
    }
    return [
      ...(alert ? [alert] : []),
      makeElement(document, 'div', 'inquiry-notice', notice.warning, makeElement(document, 'small', '', notice.public)),
      input,
      makeElement(document, 'div', 'inquiry-foot', count, sendButton),
    ];
  }

  function makeSent() {
    const parts = [makeElement(document, 'div', 'inquiry-done',
      makeElement(document, 'div', 'inquiry-done-mark', '✅'),
      makeElement(document, 'div', 'inquiry-done-title', notice.sentTitle),
      notice.sentText,
    )];
    if (isIssueUrl(issueUrl)) {
      const link = makeElement(document, 'a', 'inquiry-link', notice.openIssue);
      link.href = issueUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      parts.push(link);
    }
    parts.push(makeButton(document, 'btn-reset inquiry-again', notice.writeAgain, () => {
      view = 'write';
      draw();
      input.focus();
    }));
    return parts;
  }

  function draw() {
    const body = !canWrite ? makeLogIn() : view === 'sent' ? makeSent() : makeWrite();
    panel.replaceChildren(head, makeElement(document, 'div', 'inquiry-body', ...body));
  }

  return {
    // 로그인했는지에 따라 쓰기와 로그인 안내를 바꾼다. 처음 부를 때 버튼이 보인다.
    show({ loggedIn, mode }) {
      const next = loggedIn && mode !== 'login_expired';
      const isFirst = root.hidden;
      root.hidden = false;
      if (next === canWrite && !isFirst) return;
      canWrite = next;
      draw();
    },
    showSending() {
      view = 'sending';
      failure = null;
      draw();
    },
    showSent(url) {
      view = 'sent';
      issueUrl = url;
      input.value = '';
      draw();
    },
    showFailure(reason) {
      view = 'write';
      failure = reason;
      draw();
    },
    // 보내던 것을 멈추고 쓰기로 돌아간다. 쓴 내용은 그대로다.
    showWriting() {
      view = 'write';
      draw();
    },
  };
}

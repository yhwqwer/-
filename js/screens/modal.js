// 알리거나 묻는 창. 닫으면 화면에서 지운다.

import { makeButton, makeElement } from './safe-element.js';

export function createModal({ document }) {
  const openNotices = new Map(); // 열려 있는 알림의 제목 → 자세한 내용을 적는 곳

  // 누른 버튼의 value를 준다. 버튼을 누르지 않고 닫으면 null이다.
  // buttons의 note: 버튼 위에 적는 설명   icon: 글자 앞에 넣는 그림
  // content 안에 버튼이 있으면 buttons를 비워도 된다.
  // canClose가 false면 버튼을 눌러야만 닫힌다. closable이 true면 ✕와 바깥 누르기로도 닫는다 (S-13).
  // count: 안내에 담긴 수. 화면에는 글자로 보이고, 테스트는 data-count로 읽는다.
  function open({ kind, title, text, count }, buttons, { canClose = true, closable = false, content = [] } = {}) {
    return new Promise((resolve) => {
      let answer = null;
      const dialog = makeElement(document, 'dialog', 'modal',
        makeElement(document, 'div', 'modal-title', title),
        ...(text ? [makeElement(document, 'div', 'modal-text', text)] : []),
        ...content,
        makeElement(document, 'div', 'btn-group', ...buttons.flatMap(({ label, className, value, note, icon, autofocus = false }) => {
          const button = makeButton(document, className, label, () => {
            answer = value;
            dialog.close();
          });
          button.autofocus = autofocus;
          if (icon) button.prepend(icon);
          return note ? [makeElement(document, 'div', 'modal-note', note), button] : [button];
        })),
      );
      if (closable) {
        const close = makeButton(document, 'modal-close', '✕', () => dialog.close());
        close.setAttribute('aria-label', '닫기');
        dialog.append(close);
        dialog.addEventListener('click', (event) => {
          if (event.target === dialog && isOutside(dialog, event)) dialog.close();
        });
      }
      dialog.dataset.kind = kind;
      if (count !== undefined) dialog.dataset.count = String(count);
      dialog.addEventListener('close', () => {
        // Esc를 연달아 누르면 브라우저가 cancel 없이 닫을 때가 있다.
        if (answer === null && !canClose) return dialog.showModal();
        dialog.remove();
        resolve(answer);
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  return {
    choose: open,

    // 이 종류(kind)의 창을 답을 고르지 않은 것으로 하고 닫는다.
    close(kinds) {
      for (const dialog of [...document.querySelectorAll('dialog')]) if (kinds.includes(dialog.dataset.kind)) dialog.close();
    },

    // 같은 제목의 창이 열려 있으면 거기에 detail만 더한다. 연달아 누른 저장이 모두 실패했을 때 창이 쌓이지 않게 한다.
    async tell({ detail, ...notice }) {
      const opened = openNotices.get(notice.title);
      const details = opened ?? makeElement(document, 'div', 'modal-details');
      if (detail) details.append(makeElement(document, 'div', '', detail));
      if (opened) return;
      openNotices.set(notice.title, details);
      await open(notice, [{ label: '확인', className: 'btn-primary', value: true }], { content: [details] });
      openNotices.delete(notice.title);
    },

    // 되돌릴 수 없는 일을 하기 전에 묻는다. yes는 누를 버튼의 글자다.
    async ask({ yes, ...question }) {
      const answer = await open(question, [
        { label: yes, className: 'btn-danger', value: true },
        { label: '취소', className: 'btn-reset', value: false, autofocus: true }, // Enter를 잘못 눌러 지우지 않게 한다
      ]);
      return answer === true;
    },

    // 닉네임을 묻는다. 처음에는 nickname을 채워 둔다. 쓸 수 없는 닉네임이면 버튼을 누를 수 없다. 고르지 않으면 null이다.
    async askNickname({ yes, ...question }, nickname, isRight) {
      const input = makeElement(document, 'input', 'modal-input');
      input.type = 'text';
      input.value = nickname;
      input.autocomplete = 'off';
      const answered = open(question, [
        { label: yes, className: 'btn-primary', value: true },
        { label: '취소', className: 'btn-reset', value: false },
      ], { content: [input] });
      const accept = input.closest('dialog').querySelector('.btn-primary');
      input.addEventListener('input', () => { accept.disabled = !isRight(input.value.trim()); });
      input.addEventListener('keydown', (event) => {
        // 한글을 조합하는 중에 누른 Enter는 글자를 완성하는 것이다. 229는 Safari가 이때 보내는 값이다.
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) accept.click();
      });
      input.select(); // 바로 새로 쓸 수 있게 한다
      return await answered === true ? input.value.trim() : null;
    },

    // 시각을 묻는다. 처음에는 time을 채워 둔다. 고르지 않으면 null이고, 고르면 { time, entryNo }다.
    // 날짜 선택 창은 값을 하나 바꿀 때마다 change를 보내 언제 다 골랐는지 알 수 없다. 그래서 버튼을 눌러야 저장한다.
    // entries: 입장마다 따로 도는 보스면 고를 입장의 이름. 처음에는 entryNo번째를 골라 둔다 (B-4).
    async askTime({ yes, ...question }, time, { entries = [], entryNo = 1 } = {}) {
      const input = makeElement(document, 'input', 'modal-input');
      input.type = 'datetime-local';
      input.value = toLocalText(time);
      const choices = entries.map((label, i) => {
        const radio = makeElement(document, 'input', '');
        radio.type = 'radio';
        radio.name = 'entry';
        radio.value = String(i + 1);
        radio.checked = i + 1 === entryNo;
        return makeElement(document, 'label', 'entry-pick-item', radio, label);
      });
      const picker = choices.length > 1 ? [makeElement(document, 'div', 'entry-pick', ...choices)] : [];
      const answered = open(question, [
        { label: yes, className: 'btn-primary', value: true },
        { label: '취소', className: 'btn-reset', value: false },
      ], { content: [...picker, input] });
      try {
        input.showPicker(); // 날짜 선택 창을 바로 연다
      } catch {
        // 열지 못하는 브라우저에서는 입력란을 눌러 고른다.
      }
      if (await answered !== true) return null;
      const chosen = new Date(input.value).getTime();
      if (Number.isNaN(chosen)) return null; // 입력란을 비웠으면 고르지 않은 것이다
      const picked = choices.find((choice) => choice.querySelector('input').checked);
      return { time: chosen, entryNo: picked ? Number(picked.querySelector('input').value) : 1 };
    },

    // 버튼을 눌러야만 닫힌다.
    mustAccept: ({ yes, ...notice }) => open(notice, [{ label: yes, className: 'btn-primary', value: true }], { canClose: false }),
  };
}

// 창의 여백을 눌러도 event.target이 dialog라서, 누른 위치로 구분한다.
function isOutside(dialog, { clientX, clientY }) {
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}

// 입력란에 넣는 형식. 예: 2026-12-20T09:30
function toLocalText(time) {
  const local = new Date(time);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 16);
}

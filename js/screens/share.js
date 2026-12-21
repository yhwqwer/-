// 공유 버튼, 공유 모달, 타이머 목록, 공유받은 타이머의 이름 (요구사항 6장).

import { listNotice, sharedNotice, shareNotice, shareNotes } from '../notices.js';
import { MAX_TIMER_NAME_LENGTH, countLetters } from '../timer-rules.js';
import { makeDiscordIcon } from './login.js';
import { makeButton, makeElement } from './safe-element.js';

const isRightName = (name) => name !== '' && countLetters(name) <= MAX_TIMER_NAME_LENGTH;

export function createShareBar({ document, onShare, onOpenList }) {
  const bar = document.getElementById('account-bar');
  const floatButtons = document.getElementById('float-buttons');
  const title = document.getElementById('shared-title');
  const listButton = document.getElementById('open-timer-list');
  const shareButton = document.getElementById('open-share');
  listButton.addEventListener('click', onOpenList);
  shareButton.addEventListener('click', onShare);
  // 아이콘만 보이므로 이름은 마우스를 올렸을 때와 화면 낭독기에 알려준다.
  function showButton(button, { isShown, isDisabled, isWaiting, name }) {
    button.hidden = !isShown;
    button.disabled = isDisabled;
    button.classList.toggle('is-waiting', isWaiting);
    button.setAttribute('aria-busy', String(isWaiting));
    button.title = name;
    button.setAttribute('aria-label', name);
  }

  return {
    show({ mode, page, loggedIn, hasSharedTimers, sharedName, waitingFor, accountBusy }) {
      const isMine = page.kind === 'mine';
      bar.hidden = mode === 'logging_in';
      floatButtons.hidden = bar.hidden;
      title.hidden = !sharedName;
      title.replaceChildren(
        makeElement(document, 'span', 'shared-name', sharedName ?? ''),
        makeElement(document, 'span', 'shared-note', sharedNotice),
      );
      // 공유받은 적이 없는 비로그인 유저에게는 목록을 보여주지 않는다. 열 수 없다는 안내에는 같은 버튼이 이미 있다.
      showButton(listButton, {
        isShown: !(isMine && !hasSharedTimers) && mode !== 'not_shared' && mode !== 'invite_invalid',
        isDisabled: waitingFor !== null || accountBusy,
        isWaiting: waitingFor === 'list',
        name: '타이머 목록',
      });
      showButton(shareButton, {
        isShown: isMine,
        isDisabled: waitingFor !== null || accountBusy || (loggedIn && mode !== 'ready'),
        isWaiting: waitingFor === 'share',
        name: '공유',
      });
    },
  };
}

export function createShareModals({ document, modal }) {
  return {
    // 함수들은 바뀐 공유 내용(content)과 창을 닫아야 하는지(mustClose)를 준다. content가 없으면 실패한 것이다.
    async openShare(first, { copy, rename, makeNewInvite, reset }) {
      let share = first;
      const nameInput = makeElement(document, 'input', 'modal-input');
      nameInput.type = 'text';
      nameInput.autocomplete = 'off';
      nameInput.setAttribute('aria-label', shareNotice.nameLabel);
      const linkInput = makeElement(document, 'input', 'modal-input share-link');
      linkInput.type = 'text';
      linkInput.readOnly = true;
      linkInput.setAttribute('aria-label', shareNotice.linkLabel);
      linkInput.addEventListener('click', () => linkInput.select());
      const inviteNote = makeElement(document, 'div', 'modal-note');
      const resetNote = makeElement(document, 'div', 'modal-note');
      const message = makeElement(document, 'div', 'share-message');
      message.setAttribute('role', 'status');

      const saveName = makeButton(document, 'btn-manual share-save-name', '저장',
        () => run(() => rename(nameInput.value.trim()), '이름을 저장했어요.'));
      const copyButton = makeButton(document, 'btn-primary share-copy', '초대 링크 복사', async () => {
        try {
          await copy(share.inviteUrl);
          message.textContent = '초대 링크를 복사했어요. 보여줄 사람에게 보내 주세요.';
          message.dataset.kind = 'copied';
        } catch {
          linkInput.focus();
          linkInput.select();
          message.textContent = '복사하지 못했어요. 위의 링크를 직접 복사해 주세요.';
          message.dataset.kind = 'copy_failed';
        }
      });
      copyButton.autofocus = true; // 이름 입력란이 먼저 선택되면 폰에서 키보드가 올라온다
      const inviteButton = makeButton(document, 'btn-manual share-new-invite', '초대 링크 새로 만들기',
        () => run(makeNewInvite, '초대 링크를 새로 만들었어요.'));
      const resetButton = makeButton(document, 'btn-danger share-reset', '공유 전체 초기화',
        () => run(reset, '공유를 초기화했어요.'));
      const content = makeElement(document, 'div', 'share-content',
        makeElement(document, 'div', 'modal-note', shareNotice.nameLabel),
        makeElement(document, 'div', 'share-name-row', nameInput, saveName),
        makeElement(document, 'div', 'modal-note', shareNotice.linkLabel),
        linkInput,
        copyButton,
        message,
        inviteNote, inviteButton,
        resetNote, resetButton,
      );

      const showSaveName = () => {
        const name = nameInput.value.trim();
        saveName.disabled = !isRightName(name) || name === share.name;
      };
      function show() {
        linkInput.value = share.inviteUrl;
        const notes = shareNotes(share.viewerCount);
        inviteNote.textContent = notes.newInvite;
        resetNote.textContent = notes.reset;
        showSaveName();
      }
      // 서버가 확인할 때까지 아무것도 누를 수 없게 한다 (C-2).
      async function run(change, done) {
        const controls = [nameInput, saveName, copyButton, inviteButton, resetButton];
        message.textContent = '⏳ 저장 중...';
        message.dataset.kind = 'saving';
        for (const control of controls) control.disabled = true;
        const { content: changed, mustClose } = await change();
        for (const control of controls) control.disabled = false;
        if (mustClose) {
          content.closest('dialog')?.close();
          return;
        }
        const isSame = !changed || (changed.inviteUrl === share.inviteUrl && changed.name === share.name);
        message.textContent = isSame ? '' : done;
        message.dataset.kind = isSame ? '' : 'saved';
        if (changed) share = changed;
        show();
      }
      nameInput.addEventListener('input', showSaveName);
      nameInput.addEventListener('keydown', (event) => {
        // 한글을 조합하는 중에 누른 Enter는 글자를 확정하는 것이다.
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) saveName.click();
      });
      nameInput.value = share.name;
      show();
      await modal.choose(shareNotice, [], { closable: true, content: [content] });
    },

    // { open: 열 화면 }, { leave: 지울 타이머 }, { logIn: true } 중 하나를 준다. 고르지 않고 닫으면 null이다.
    askTimer({ timers, page, isGuest }) {
      let answer = null;
      let dialog = null;
      const choose = (value) => () => {
        answer = value;
        dialog.close();
      };
      function makeRow(name, target, isShown, ...others) {
        const button = makeButton(document, `${isShown ? 'btn-primary' : 'btn-reset'} timer-choice`,
          isShown ? `${name} · 보는 중` : name, choose({ open: target }));
        button.title = name; // 길어서 잘린 이름을 볼 수 있게 한다
        button.disabled = isShown;
        return makeElement(document, 'div', 'timer-row', button, ...others);
      }
      const rows = timers.map((timer) => {
        const leave = makeButton(document, 'btn-reset timer-leave', '지우기', choose({ leave: timer }));
        leave.setAttribute('aria-label', `${timer.name} 목록에서 지우기`);
        const isShown = page.kind === 'shared' && page.address === timer.address;
        return makeRow(timer.name, { kind: 'shared', address: timer.address }, isShown, leave);
      });
      const content = makeElement(document, 'div', 'timer-list',
        makeRow('내 타이머', { kind: 'mine' }, page.kind === 'mine'),
        makeElement(document, 'div', 'shared-timers',
          makeElement(document, 'div', 'shared-timers-title', listNotice.shared),
          ...(rows.length > 0 ? rows : [makeElement(document, 'div', 'shared-timers-empty',
            makeElement(document, 'div', '', listNotice.empty),
            makeElement(document, 'div', 'modal-note', listNotice.howToAdd),
          )]),
        ),
      );
      if (isGuest) {
        const logIn = makeButton(document, 'btn-discord', '로그인', choose({ logIn: true }));
        logIn.prepend(makeDiscordIcon(document));
        content.append(makeElement(document, 'div', 'modal-note', listNotice.guest), logIn);
      }
      const closed = modal.choose(listNotice, [], { closable: true, content: [content] });
      dialog = content.closest('dialog');
      return closed.then(() => answer);
    },
  };
}

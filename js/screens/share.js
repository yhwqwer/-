// 공유 버튼, 공유 모달, 타이머 목록, 공유받은 타이머의 이름 (요구사항 6장).

import { listNotice, sharedNotice, shareNotice, shareNotes } from '../notices.js';
import { makeDiscordIcon } from './login.js';
import { makeButton, makeElement } from './safe-element.js';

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
    // 캐릭터마다 공유한다 (S-1). first: 처음 보여줄 캐릭터의 공유   characters: 고를 수 있는 캐릭터 ({ id, nickname })
    // 함수들은 캐릭터 번호를 받고, 바뀐 공유 내용(content)과 창을 닫아야 하는지(mustClose)를 준다. content가 없으면 실패한 것이다.
    async openShare(first, { characters, copy, choose, makeNewInvite, reset }) {
      let share = first;
      const characterSelect = makeElement(document, 'select', 'modal-input share-character');
      characterSelect.setAttribute('aria-label', shareNotice.characterLabel);
      for (const { id, nickname } of characters) {
        const option = makeElement(document, 'option', '', nickname);
        option.value = String(id);
        characterSelect.append(option);
      }
      characterSelect.addEventListener('change', () => run(() => choose(Number(characterSelect.value)), { waiting: '⏳ 불러오는 중...' }));
      const linkInput = makeElement(document, 'input', 'modal-input share-link');
      linkInput.type = 'text';
      linkInput.readOnly = true;
      linkInput.setAttribute('aria-label', shareNotice.linkLabel);
      linkInput.addEventListener('click', () => linkInput.select());
      const inviteNote = makeElement(document, 'div', 'modal-note');
      const resetNote = makeElement(document, 'div', 'modal-note');
      const message = makeElement(document, 'div', 'share-message');
      message.setAttribute('role', 'status');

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
      copyButton.autofocus = true; // 링크를 복사하러 온 사람이 많다. 캐릭터 목록이 먼저 선택되면 폰에서 목록이 펼쳐진다
      const inviteButton = makeButton(document, 'btn-manual share-new-invite', '초대 링크 새로 만들기',
        () => run(() => makeNewInvite(share.characterId), { done: '초대 링크를 새로 만들었어요.' }));
      const resetButton = makeButton(document, 'btn-danger share-reset', '공유 초기화',
        () => run(() => reset(share.characterId), { done: '공유를 초기화했어요.' }));
      const content = makeElement(document, 'div', 'share-content',
        makeElement(document, 'div', 'modal-note', shareNotice.characterLabel),
        characterSelect,
        makeElement(document, 'div', 'modal-note', shareNotice.linkLabel),
        linkInput,
        copyButton,
        message,
        inviteNote, inviteButton,
        resetNote, resetButton,
      );

      function show() {
        characterSelect.value = String(share.characterId);
        linkInput.value = share.inviteUrl;
        const notes = shareNotes(share.viewerCount);
        inviteNote.textContent = notes.newInvite;
        resetNote.textContent = notes.reset;
      }
      // 서버가 확인할 때까지 아무것도 누를 수 없게 한다 (C-2). 실패하면 고른 캐릭터도 원래대로 돌린다.
      // waiting: 기다리는 동안의 안내   done: 링크가 바뀌었을 때의 안내. 다른 캐릭터를 고를 때는 없다.
      async function run(change, { waiting = '⏳ 저장 중...', done = '' }) {
        const controls = [characterSelect, copyButton, inviteButton, resetButton];
        message.textContent = waiting;
        message.dataset.kind = 'saving';
        for (const control of controls) control.disabled = true;
        const { content: changed, mustClose } = await change();
        for (const control of controls) control.disabled = false;
        if (mustClose) {
          content.closest('dialog')?.close();
          return;
        }
        const isSame = !changed || !done || changed.inviteUrl === share.inviteUrl;
        message.textContent = isSame ? '' : done;
        message.dataset.kind = isSame ? '' : 'saved';
        if (changed) share = changed;
        show();
      }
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

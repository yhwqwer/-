// 내 타이머를 공유하고, 공유받은 타이머를 고르는 일 (요구사항 6장). user-actions.js가 불러서 쓴다.

import { accountFailedNotice, leaveQuestion, listFailedNotice, resetShareQuestion, shareUnsureNotice } from './notices.js';
import { OwnerChanged, Rejected, Unconfirmed } from './server-api.js';

export function createShareActions({
  state, api, storage, queue, modal, askTimer, openShareModal, draw, refresh, tellOwnerChanged, showUpdateRequired, logIn, copyText, openPage,
}) {
  let isOpen = false; // 공유 모달이나 타이머 목록이 열려 있거나 여는 중이다

  // 서버의 답(content)을 준다. 실패하면 알리고 content 없이 준다.
  // mustClose: 열어 둔 창의 내용이 이제 맞지 않아 닫아야 하는지. 아니면 그 창에서 다시 누를 수 있다.
  async function request(send, unsureNotice) {
    try {
      return { content: await send(api.current()), mustClose: false };
    } catch (error) {
      if (error.code === 'update_required') {
        showUpdateRequired();
      } else if (error instanceof OwnerChanged) {
        await refresh();
      } else if (error instanceof Rejected) {
        modal.tell(accountFailedNotice(error));
        // 지워진 캐릭터면 열어 둔 창의 캐릭터 목록이 맞지 않는다.
        if (!['login_expired', 'character_gone'].includes(error.code)) return { mustClose: false };
        await refresh();
      } else {
        if (!(error instanceof Unconfirmed)) console.error(error);
        modal.tell(unsureNotice);
      }
      return { mustClose: true };
    }
  }

  // 내 공유를 바꾸는 요청. 저장과 같은 순서로 보낸다. 그러지 않으면 겹쳐서 불러온 예전 내용이 화면을 덮고,
  // 다시 연 공유 모달에 앞의 요청이 곧 막을 초대 링크가 보인다.
  const requestShare = (send) => request((server) => queue.add('share', () => send(server)), shareUnsureNotice);

  async function openOnce(open) {
    if (isOpen) return;
    isOpen = true;
    try {
      await open();
    } finally {
      isOpen = false;
    }
  }

  // 답을 기다리는 동안 누른 버튼에 표시한다. what: 'share' 또는 'list'
  async function waitFor(what, answer) {
    state.waitingFor = what;
    draw();
    try {
      return await answer;
    } finally {
      state.waitingFor = null;
      draw();
    }
  }

  // 보고 있는 캐릭터를 공유한다. 저장된 캐릭터가 없으면 서버가 첫 캐릭터를 만들어 공유한다 (S-1).
  async function prepareShare() {
    await queue.waitUntilEmpty(); // 추가하던 캐릭터와 바꾸던 닉네임을 먼저 저장한다
    const isEmpty = state.savedCount === 0;
    const characterId = isEmpty ? null : state.selected.id;
    const { content } = await requestShare((server) => server.openShare(characterId));
    if (isEmpty) await refresh();
    return content;
  }

  async function share() {
    const { id } = storage.readLogin();
    const first = await waitFor('share', prepareShare());
    if (!first || storage.readLogin()?.id !== id) return;

    async function change(send) {
      // 창을 열어 둔 사이에 다른 탭에서 계정을 바꿨으면, 바꾼 계정의 공유를 바꾸지 않는다.
      if (storage.readLogin()?.id !== id) {
        tellOwnerChanged();
        return { mustClose: true };
      }
      return requestShare(send);
    }
    // 서버가 첫 캐릭터를 만든 뒤 다시 불러오지 못했으면 화면에는 아직 없다. 공유한 캐릭터는 언제나 고를 수 있게 한다.
    const characters = state.characters.filter(({ unsaved }) => !unsaved).map(({ id: characterId, nickname }) => ({ id: characterId, nickname }));
    if (!characters.some(({ id: characterId }) => characterId === first.characterId)) characters.push({ id: first.characterId, nickname: first.name });
    await openShareModal(first, {
      characters,
      copy: copyText,
      choose: (characterId) => change((server) => server.openShare(characterId)),
      makeNewInvite: (characterId) => change((server) => server.makeNewInvite(characterId)),
      async reset(characterId) {
        // 창을 연 뒤에 들어온 사람이 있을 수 있어 몇 명인지 다시 확인한다 (S-4).
        const latest = await change((server) => server.openShare(characterId));
        const count = latest.content?.viewerCount;
        if (count === undefined || (count > 0 && !await modal.ask(resetShareQuestion(count)))) return latest;
        return change((server) => server.resetShare(characterId));
      },
    });
  }

  // 로그인을 골랐으면 true를 준다.
  async function chooseTimer() {
    for (;;) {
      const isGuest = !storage.readLogin();
      // 로그인하지 않았고 초대 링크로 들어온 적도 없으면 서버에 물을 것이 없다.
      const { content } = storage.readViewer() === null
        ? { content: { timers: [] } }
        : await waitFor('list', request((server) => server.loadSharedTimers(), listFailedNotice));
      if (!content) return false;

      const viewer = storage.readViewer();
      const chosen = await askTimer({ timers: content.timers, page: state.page, isGuest });
      if (chosen === null) return false;
      if (chosen.logIn) return true;
      if (chosen.open) {
        await waitFor('list', queue.waitUntilEmpty()); // 페이지를 옮기면 차례를 기다리던 저장을 보내지 못한다
        openPage(chosen.open);
        return false;
      }

      const { address } = chosen.leave;
      const isSure = await modal.ask(leaveQuestion(chosen.leave));
      if (storage.readViewer() !== viewer) {
        if (isSure) tellOwnerChanged();
        return false;
      }
      if (!isSure) continue; // 취소하면 목록으로 돌아간다
      const { content: left, mustClose } = await waitFor('list', request(async (server) => {
        await server.leaveTimer(address);
        return true;
      }, listFailedNotice));
      if (mustClose) return false;
      if (!left) continue;
      storage.deleteSharedCopy(address);
      // 보고 있던 타이머를 지웠으면 내 타이머로 간다.
      if (state.page.kind === 'shared' && state.page.address === address) {
        openPage({ kind: 'mine' });
        return false;
      }
    }
  }

  return {
    // 로그인하지 않았으면 로그인 모달을 열고, 로그인하면 공유 모달을 이어서 연다 (G-14).
    async openShare() {
      if (!storage.readLogin()) return logIn({ forShare: true });
      if (state.mode === 'ready') await openOnce(share);
    },

    // 내 타이머와 공유받은 타이머의 목록 (S-12)
    async openTimerList() {
      let wantsLogin = false;
      await openOnce(async () => { wantsLogin = await chooseTimer(); });
      if (wantsLogin) await logIn();
    },
  };
}

// 내 타이머를 공유하고, 공유받은 타이머를 고르는 일 (요구사항 6장). user-actions.js가 불러서 쓴다.

import { accountFailedNotice, leaveQuestion, listFailedNotice, resetShareQuestion, shareUnsureNotice } from './notices.js';
import { OwnerChanged, Rejected, Unconfirmed } from './server-api.js';

export function createShareActions({
  state, api, storage, queue, modal, askTimer, openShareModal, draw, refresh, tellOwnerChanged, showUpdateRequired, logIn, copyText, openPage,
}) {
  let isOpen = false; // 공유 모달이나 타이머 목록이 열려 있거나 여는 중이다

  // 서버의 답을 준다. 실패하면 알리고, 열어 둔 창을 닫아야 하면 null, 다시 눌러도 되면 undefined를 준다.
  async function request(send, unsureNotice) {
    try {
      return await send(api.current());
    } catch (error) {
      if (error.code === 'update_required') {
        showUpdateRequired();
        return null;
      }
      if (error instanceof OwnerChanged) {
        await refresh();
        return null;
      }
      if (error instanceof Rejected) {
        modal.tell(accountFailedNotice(error));
        if (error.code !== 'login_expired') return undefined;
        await refresh();
        return null;
      }
      if (!(error instanceof Unconfirmed)) console.error(error);
      modal.tell(unsureNotice);
      return null;
    }
  }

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

  async function prepareShare() {
    await queue.waitUntilEmpty(); // 첫 캐릭터의 닉네임으로 타이머 이름을 정하므로, 바꾸던 닉네임을 먼저 저장한다
    const isEmpty = state.savedCount === 0;
    const content = await request((server) => server.openShare(), shareUnsureNotice);
    if (isEmpty) await refresh(); // 서버가 첫 캐릭터를 만들었다 (S-1)
    return content;
  }

  async function share() {
    const { id } = storage.readLogin();
    const first = await waitFor('share', prepareShare());
    if (!first) return;

    async function change(send) {
      // 창을 열어 둔 사이에 다른 탭에서 계정을 바꿨으면, 바꾼 계정의 공유를 바꾸지 않는다.
      if (storage.readLogin()?.id !== id) {
        tellOwnerChanged();
        return null;
      }
      return request(send, shareUnsureNotice);
    }
    await openShareModal(first, {
      copy: copyText,
      rename: (name) => change((server) => server.renameTimer(name)),
      makeNewInvite: () => change((server) => server.makeNewInvite()),
      async reset() {
        // 창을 연 뒤에 들어온 사람이 있을 수 있어 몇 명인지 다시 확인한다 (S-4).
        const latest = await change((server) => server.openShare());
        if (!latest) return latest;
        if (latest.viewerCount > 0 && !await modal.ask(resetShareQuestion(latest.viewerCount))) return latest;
        return change((server) => server.resetShare());
      },
    });
  }

  // 로그인을 골랐으면 true를 준다.
  async function chooseTimer() {
    for (;;) {
      const isGuest = !storage.readLogin();
      // 로그인하지 않았고 초대 링크로 들어온 적도 없으면 서버에 물을 것이 없다.
      const content = storage.readViewer() === null
        ? { timers: [] }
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
      if (!await modal.ask(leaveQuestion(chosen.leave))) continue; // 취소하면 목록으로 돌아간다
      if (storage.readViewer() !== viewer) {
        tellOwnerChanged();
        return false;
      }
      const left = await waitFor('list', request(async (server) => {
        await server.leaveTimer(address);
        return true;
      }, listFailedNotice));
      if (left === null) return false;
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

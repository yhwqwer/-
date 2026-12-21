// 로그인 버튼. 로그인하면 그 자리에 프로필 사진을 보여주고, 누르면 메뉴를 연다 (U-9).

import { profileNotice } from '../notices.js';
import { makeLoginButton } from './login.js';
import { makeButton, makeElement } from './safe-element.js';

export function createProfileMenu({ document, modal, onLogIn, onOpenProfile, onLogOut }) {
  const container = document.getElementById('account-menu');
  let shown = null;
  let opened = null; // 열려 있는 메뉴를 닫는 함수

  document.addEventListener('click', (event) => {
    if (opened && !container.contains(event.target)) opened();
  });
  document.addEventListener('keydown', (event) => {
    if (opened && event.key === 'Escape') opened();
  });

  // 사진이 없거나 불러오지 못하면 기본 그림을 보여준다 (U-11).
  function makePicture(account) {
    const basic = makeElement(document, 'span', 'avatar avatar-basic', '🍁');
    if (!account?.avatarUrl) return basic;
    const picture = makeElement(document, 'img', 'avatar');
    picture.alt = '';
    picture.addEventListener('error', () => picture.replaceWith(basic));
    picture.src = account.avatarUrl;
    return picture;
  }

  function makeProfileButton(account, isBusy) {
    const menu = makeElement(document, 'div', 'profile-menu');
    menu.hidden = true;
    const button = makeButton(document, 'btn-profile', '', () => (opened ? opened() : open()));
    button.append(makePicture(account));
    button.disabled = isBusy;
    button.setAttribute('aria-label', '계정 메뉴');
    button.setAttribute('aria-expanded', 'false');

    function open() {
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      opened = () => {
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        opened = null;
      };
    }
    const makeItem = (label, run) => makeButton(document, 'profile-menu-item', label, () => {
      opened?.();
      run();
    });
    menu.append(makeItem('프로필', onOpenProfile), makeItem('로그아웃', onLogOut));
    return makeElement(document, 'div', 'profile', button, menu);
  }

  return {
    show({ mode, page, loggedIn, account, accountBusy }) {
      container.hidden = page.kind !== 'mine'; // 공유받은 타이머에서는 타이머 목록에서 로그인한다
      // 로그인이 풀렸으면 다시 로그인할 수 있게 로그인 버튼을 보여준다.
      const hasProfile = loggedIn && mode !== 'login_expired';
      const status = JSON.stringify([hasProfile, account, accountBusy]);
      if (status === shown) return;
      shown = status;
      opened = null;
      container.replaceChildren(hasProfile ? makeProfileButton(account, accountBusy) : makeLoginButton(document, onLogIn, accountBusy));
    },

    // 'log_out_everywhere', 'delete_account' 중 하나를 준다. 고르지 않고 닫으면 null이다.
    askProfile(account) {
      const { title, kind, label, logOutEverywhere, deleteAccount } = profileNotice;
      const name = makeElement(document, 'div', 'profile-name', account?.name || label);
      const summary = makeElement(document, 'div', 'profile-summary', makePicture(account), makeElement(document, 'div', 'profile-text', name, label));
      return modal.choose({ kind, title, text: '' }, [
        { ...logOutEverywhere, className: 'btn-manual', value: 'log_out_everywhere' },
        { ...deleteAccount, className: 'btn-danger', value: 'delete_account' },
      ], { closable: true, content: [summary] });
    },
  };
}

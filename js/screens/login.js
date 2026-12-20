// 로그인 모달, 로그인하는 동안 보여주는 화면, 기록 합치기 모달.

import { LOGIN_BENEFITS, loginForShare, loginIntro, mergeQuestion, movingNotice } from '../notices.js';
import { makeButton, makeElement } from './safe-element.js';

export function createLoginModals({ document, modal }) {
  // 로그인하지 못했을 때 모달 안에 적는 이유
  function makeAlert(failure) {
    const alert = makeElement(document, 'div', 'modal-alert', makeElement(document, 'div', 'modal-alert-title', failure.title), failure.text);
    alert.dataset.kind = failure.kind;
    alert.setAttribute('role', 'alert');
    return alert;
  }

  return {
    // 디스코드로 로그인하기를 누르면 true다. failure: 방금 로그인하지 못했으면 그 이유. 아니면 null
    // forShare: 로그인하지 않고 공유를 눌러서 열었는지 (G-14)
    async askLogin(failure, forShare) {
      const benefits = LOGIN_BENEFITS.map(({ icon, title, text }) => makeElement(document, 'div', 'benefit',
        makeElement(document, 'span', 'benefit-icon', icon),
        makeElement(document, 'div', '', makeElement(document, 'div', 'benefit-title', title), text),
      ));
      const answer = await modal.choose(forShare ? loginForShare : loginIntro, [
        { label: '디스코드로 로그인', className: 'btn-discord', value: true, icon: makeDiscordIcon(document) },
      ], {
        closable: true,
        content: [...(failure ? [makeAlert(failure)] : []), makeElement(document, 'div', 'benefits', ...benefits), makeElement(document, 'div', 'modal-note', loginIntro.privacy)],
      });
      return answer === true;
    },

    // 'merge', 'drop', 'later' 중 하나를 준다. 고르기 전에는 닫히지 않는다.
    // counts: { guest: 이 브라우저의 캐릭터 수, account: 계정의 캐릭터 수, toDelete: 합치려면 지워야 하는 수 }
    askMerge(counts, failure) {
      const { drop, merge, later, ...question } = mergeQuestion(counts);
      return modal.choose(question, [
        counts.toDelete > 0 ? { ...later, className: 'btn-primary', value: 'later' } : { ...merge, className: 'btn-primary', value: 'merge' },
        { ...drop, className: 'btn-danger', value: 'drop' },
      ], { canClose: false, content: failure ? [makeAlert(failure)] : [] });
    },
  };
}

// 로그인하는 동안 타이머 대신 보여준다 (U-6).
export function makeMovingScreen(document, hasGuestTimer) {
  const { title, text } = movingNotice(hasGuestTimer);
  const dots = makeElement(document, 'div', 'loading-dots', ...['', '', ''].map(() => makeElement(document, 'span')));
  const icons = makeElement(document, 'div', 'moving-icons',
    makeElement(document, 'div', 'moving-icon', '🍁'), dots, makeElement(document, 'div', 'moving-icon moving-discord', makeDiscordIcon(document)));
  icons.setAttribute('aria-hidden', 'true');
  return makeElement(document, 'div', 'status-moving', icons, makeElement(document, 'div', 'moving-title', title), text);
}

// isBusy: 로그인을 누른 뒤 앞의 저장이 끝나기를 기다리는 중
export function makeLoginButton(document, onClick, isBusy) {
  const button = makeButton(document, 'btn-discord btn-login', isBusy ? '이동 중…' : '로그인', onClick);
  button.disabled = isBusy;
  button.prepend(makeDiscordIcon(document));
  return button;
}

export function makeDiscordIcon(document) {
  const SVG = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 -28.5 256 256');
  icon.setAttribute('class', 'discord-icon');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', DISCORD_LOGO);
  icon.append(path);
  return icon;
}

// 디스코드 로고
const DISCORD_LOGO = 'M216.86,16.6 C200.29,8.84 182.57,3.21 164.04,0 C161.77,4.11 159.11,9.65 157.28,14.05 C137.58,11.08 118.07,11.08 98.74,14.05 C96.91,9.65 94.19,4.11 91.9,0 C73.35,3.21 55.61,8.86 39.04,16.64 C5.62,67.15 -3.44,116.4 1.09,164.96 C23.26,181.51 44.74,191.57 65.86,198.15 C71.08,190.97 75.73,183.34 79.74,175.3 C72.1,172.4 64.79,168.82 57.89,164.67 C59.72,163.31 61.51,161.89 63.24,160.43 C105.37,180.13 151.13,180.13 192.75,160.43 C194.51,161.89 196.3,163.31 198.11,164.67 C191.18,168.84 183.85,172.42 176.22,175.32 C180.23,183.34 184.86,190.99 190.1,198.17 C211.24,191.59 232.74,181.53 254.91,164.96 C260.23,108.67 245.83,59.87 216.86,16.6 Z M85.47,135.09 C72.83,135.09 62.46,123.29 62.46,108.91 C62.46,94.54 72.61,82.71 85.47,82.71 C98.34,82.71 108.71,94.52 108.49,108.91 C108.51,123.29 98.34,135.09 85.47,135.09 Z M170.53,135.09 C157.88,135.09 147.51,123.29 147.51,108.91 C147.51,94.54 157.66,82.71 170.53,82.71 C183.39,82.71 193.76,94.52 193.54,108.91 C193.54,123.29 183.39,135.09 170.53,135.09 Z';

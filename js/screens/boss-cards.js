// 보스 카드. 남은 시간을 1초마다 바꾼다.

import { cardId } from '../screen-state.js';
import { respawnTimeOf, splitDuration } from '../timer-rules.js';
import { makeButton, makeElement } from './safe-element.js';

export function createBossCards({ document, now, onRecordNow, onRecordAt, onReset }) {
  const container = document.getElementById('boss-list');
  let cards = new Map(); // 보스 id → 카드
  let shownBosses = '';

  function createCard(boss) {
    const name = makeElement(document, 'span', 'boss-name', boss.name);
    name.title = boss.name;
    const clear = makeElement(document, 'span', 'time-value');
    const respawn = makeElement(document, 'span', 'time-value');
    const display = makeElement(document, 'div', 'timer-display');
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');

    const recordNow = makeButton(document, 'btn-primary', '', () => onRecordNow(boss));
    const recordAt = makeButton(document, 'btn-manual', '🕒 과거 시간 입력', () => onRecordAt(boss));
    const reset = makeButton(document, 'btn-reset', '초기화', () => onReset(boss));
    const buttons = makeElement(document, 'div', 'btn-group', recordNow, recordAt, reset);

    const element = makeElement(document, 'div', 'boss-card',
      makeElement(document, 'div', 'boss-header', name, makeElement(document, 'span', 'boss-cycle', `주기: ${formatCooldown(boss.cooldownMinutes)}`)),
      makeElement(document, 'div', 'time-info', '격파 시각: ', clear, makeElement(document, 'br'), '입장 가능: ', respawn),
      display,
      message,
      buttons,
    );
    element.dataset.boss = boss.id;
    return { element, clear, respawn, display, message, buttons, recordNow, recordAt, reset, interval: null };
  }

  function showRecord(card, boss, clearedAt) {
    clearInterval(card.interval);
    if (clearedAt === undefined) {
      card.clear.textContent = '-';
      card.respawn.textContent = '-';
      card.display.textContent = '대기 중';
      card.display.className = 'timer-display';
      return;
    }
    const respawnTime = respawnTimeOf(clearedAt, boss.cooldownMinutes);
    card.clear.textContent = formatDate(new Date(clearedAt));
    card.respawn.textContent = formatDate(new Date(respawnTime));

    function showTimeLeft() {
      const timeLeft = respawnTime - now();
      const ready = timeLeft <= 0;
      if (ready) clearInterval(card.interval);
      card.display.className = `timer-display${ready ? ' ready' : ''}`;
      card.display.textContent = ready ? '🚨 입장 가능합니다!' : formatTimeLeft(timeLeft);
    }
    card.interval = setInterval(showTimeLeft, 1000);
    showTimeLeft();
  }

  // saving이면 그 카드를, savingFirst면 모든 카드를 저장이 끝날 때까지 누를 수 없다.
  // 수정할 수 없는 타이머면 버튼을 숨긴다.
  function showButtons(card, { saving, savingFirst, mode, page, unsaved }) {
    card.buttons.hidden = page.kind !== 'mine' || (mode !== 'ready' && mode !== 'loading');
    card.recordNow.textContent = saving ? '⏳ 저장 중...' : '⚔️ 지금 격파 완료';
    card.recordNow.setAttribute('aria-busy', String(saving));
    for (const button of [card.recordNow, card.recordAt, card.reset]) button.disabled = saving || savingFirst || mode !== 'ready';
    if (unsaved) card.reset.disabled = true; // 서버에 없어서 지울 기록이 없다
  }

  return {
    show({ bosses, selected, saving, savingFirst, messages, mode, page }) {
      // 보스 목록이 그대로면 카드를 다시 만들지 않는다.
      if (JSON.stringify(bosses) !== shownBosses) {
        shownBosses = JSON.stringify(bosses);
        for (const { interval } of cards.values()) clearInterval(interval);
        cards = new Map(bosses.map((boss) => [boss.id, createCard(boss)]));
        container.replaceChildren(...[...cards.values()].map(({ element }) => element));
      }

      for (const boss of bosses) {
        const card = cards.get(boss.id);
        const id = cardId(selected.id, boss.id);
        const notice = messages.get(id);
        showRecord(card, boss, selected.records[boss.id]);
        showButtons(card, { saving: saving.has(id), savingFirst, mode, page, unsaved: selected.unsaved });
        card.message.hidden = !notice;
        card.message.textContent = notice?.line ?? '';
        card.message.dataset.kind = notice?.kind ?? '';
      }
    },
  };
}

function formatCooldown(minutes) {
  const { days, hours, minutes: rest } = splitDuration(minutes * 60 * 1000);
  return [days && `${days}일`, hours && `${hours}시간`, rest && `${rest}분`].filter(Boolean).join(' ');
}

function formatTimeLeft(ms) {
  const { days, hours, minutes, seconds } = splitDuration(ms);
  return `${days > 0 ? `${days}일 ` : ''}${hours}시간 ${minutes}분 ${seconds}초 남음`;
}

function formatDate(date) {
  const two = (number) => String(number).padStart(2, '0');
  return `${two(date.getMonth() + 1)}/${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

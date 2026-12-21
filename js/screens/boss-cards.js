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
    const clear = makeElement(document, 'span', 'clear-time');
    const respawn = makeElement(document, 'div', 'respawn-time');
    const display = makeElement(document, 'div', 'timer-display');
    const when = makeElement(document, 'div', 'time-info',
      makeElement(document, 'div', 'clear-line', '격파 시각 ', clear),
      makeElement(document, 'div', 'respawn-label', '입장 가능'),
      respawn,
      display,
    );
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');

    const recordNow = makeButton(document, 'btn-primary', '', () => onRecordNow(boss));
    const recordAt = makeButton(document, 'btn-manual', '🕒 과거 시간 입력', () => onRecordAt(boss));
    const reset = makeButton(document, 'btn-reset', '초기화', () => onReset(boss));
    const buttons = makeElement(document, 'div', 'btn-group', recordNow, recordAt, reset);

    const element = makeElement(document, 'div', 'boss-card',
      makeElement(document, 'div', 'boss-header', name, makeElement(document, 'span', 'boss-cycle', `주기: ${formatCooldown(boss.cooldownMinutes)}`)),
      when,
      message,
      buttons,
    );
    element.dataset.boss = boss.id;
    return { element, when, clear, respawn, display, message, buttons, recordNow, recordAt, reset, interval: null };
  }

  function showRecord(card, boss, clearedAt) {
    clearInterval(card.interval);
    if (clearedAt === undefined) {
      card.when.className = 'time-info idle';
      card.clear.textContent = '-';
      card.respawn.textContent = '대기 중';
      card.display.className = 'timer-display';
      card.display.textContent = '';
      return;
    }
    const respawnTime = respawnTimeOf(clearedAt, boss.cooldownMinutes);
    card.clear.textContent = formatDate(new Date(clearedAt));
    card.respawn.replaceChildren(...formatRespawn(document, new Date(respawnTime), showsWeekday(boss)));

    function showTimeLeft() {
      const timeLeft = respawnTime - now();
      const ready = timeLeft <= 0;
      if (ready) clearInterval(card.interval);
      card.when.className = `time-info${ready ? ' ready' : ''}`;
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

const two = (number) => String(number).padStart(2, '0');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// 쿨타임이 1일보다 긴 보스만 입장 가능 시각에 요일을 붙인다 (T-19).
function showsWeekday(boss) {
  return boss.cooldownMinutes > 24 * 60;
}

function formatDate(date) {
  return `${two(date.getMonth() + 1)}/${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

// 입장 가능 시각. 요일은 색을 따로 주려고 다른 요소에 넣는다.
function formatRespawn(document, date, weekday) {
  const day = `${two(date.getMonth() + 1)}/${two(date.getDate())}`;
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (!weekday) return [`${day} ${time}`];
  return [`${day} `, makeElement(document, 'span', 'respawn-day', `(${WEEKDAYS[date.getDay()]})`), ` ${time}`];
}

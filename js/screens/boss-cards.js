// 보스 카드. 남은 시간을 1초마다 바꾼다.

import { splitDuration } from '../timer-rules.js';

export function createBossCards({ document, now, onRecordNow, onRecordAt, onReset }) {
  const container = document.getElementById('boss-list');
  const cards = new Map(); // 보스 id → { 글자를 바꿀 요소들, 1초마다 실행하는 타이머 }

  function createCard(boss) {
    const element = document.createElement('div');
    element.className = 'boss-card';
    element.innerHTML = `
      <div class="boss-header">
        <span class="boss-name" title="${boss.name}">${boss.name}</span>
        <span class="boss-cycle">주기: ${boss.label}</span>
      </div>
      <div class="time-info">
        격파 시각: <span id="${boss.id}-clear" class="time-value">-</span><br>
        입장 가능: <span id="${boss.id}-respawn" class="time-value">-</span>
      </div>
      <div id="${boss.id}-display" class="timer-display">대기 중</div>
      <div class="btn-group">
        <button class="btn-primary">⚔️ 지금 격파 완료</button>
        <button class="btn-manual">🕒 과거 시간 입력</button>
        <input type="datetime-local" id="${boss.id}-picker" class="hidden-datetime">
        <button class="btn-reset">초기화</button>
      </div>
    `;

    const picker = element.querySelector('.hidden-datetime');
    element.querySelector('.btn-primary').addEventListener('click', () => onRecordNow(boss));
    element.querySelector('.btn-manual').addEventListener('click', () => openPicker(picker, now()));
    element.querySelector('.btn-reset').addEventListener('click', () => onReset(boss));
    picker.addEventListener('change', () => {
      const clearTime = new Date(picker.value).getTime();
      if (Number.isNaN(clearTime)) return; // 비웠거나 잘못된 시각
      onRecordAt(boss, clearTime);
      picker.value = '';
    });

    const [clear, respawn] = element.querySelectorAll('.time-value');
    cards.set(boss.id, { clear, respawn, display: element.querySelector('.timer-display'), interval: null });
    return element;
  }

  function showRecord(bossId, { clearTime, respawnTime }) {
    const card = cards.get(bossId);
    clearInterval(card.interval);
    card.clear.textContent = formatDate(new Date(clearTime));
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

  return {
    showAll(bosses, readRecord) {
      for (const { interval } of cards.values()) clearInterval(interval);
      cards.clear();
      container.replaceChildren(...bosses.map(createCard));
      for (const boss of bosses) {
        const record = readRecord(boss);
        if (record) showRecord(boss.id, record);
      }
    },

    showRecord,

    clearRecord(bossId) {
      const card = cards.get(bossId);
      clearInterval(card.interval);
      card.clear.textContent = '-';
      card.respawn.textContent = '-';
      card.display.textContent = '대기 중';
      card.display.className = 'timer-display';
    },
  };
}

// 지금 시각을 채운 날짜 선택 창을 연다.
function openPicker(picker, time) {
  const local = new Date(time);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  picker.value = local.toISOString().slice(0, 16);

  if (typeof picker.showPicker === 'function') picker.showPicker();
  else picker.click();
}

function formatTimeLeft(ms) {
  const { days, hours, minutes, seconds } = splitDuration(ms);
  return `${days > 0 ? `${days}일 ` : ''}${hours}시간 ${minutes}분 ${seconds}초 남음`;
}

function formatDate(date) {
  const two = (number) => String(number).padStart(2, '0');
  return `${two(date.getMonth() + 1)}/${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

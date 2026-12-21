// 보스 카드. 남은 시간을 1초마다 바꾼다.
// 입장마다 따로 도는 보스는 입장 기록을 한 줄씩 보여주고, 줄마다 기록 버튼과 초기화를 둔다 (docs/보스-기록-개선 B-3, B-5).
// 보스 그림은 서버가 정한 이름의 파일을 보여주고, 없으면 이름 끝의 이모지를 보여준다 (B-13~B-15).
// 캐릭터가 가린 보스의 카드는 숨긴다. 가림 설정 모드에서는 흐리게 보여주고, 카드를 누르면 가리거나 다시 보이게 한다 (docs/보스-카드-가리기).

import { allHiddenText, hiddenCountText } from '../notices.js';
import { cardId, hiddenBossesOf } from '../screen-state.js';
import { DEFAULT_BUTTON_TEXT, DEFAULT_TIME_LABEL, entrySlotsOf, entryTimesOf, respawnTimeOf, splitDuration } from '../timer-rules.js';
import { makeButton, makeElement } from './safe-element.js';

// 그림 이름은 서버가 주는 값이다. 주소를 바꾸는 글자가 없는 이름만 쓴다 (B-14, C-1).
const IMAGE_NAME = /^[a-z0-9-]{1,40}$/;
// 보스 이름 끝의 이모지. 예: "파풀라투스 ⏰", "니벨룽겐 🛡️"
const NAME_EMOJI = /^(.*?)\s*(\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]*)$/u;

function splitName(name) {
  const [, text, emoji] = name.match(NAME_EMOJI) ?? [];
  return text ? { text, emoji } : { text: name, emoji: '' };
}

// imageFolder: 보스 그림 파일이 있는 폴더의 주소. 사이트 맨 위 주소 기준이다.
export function createBossCards({ document, now, imageFolder, onRecordNow, onRecordAt, onReset, onToggleHiding, onShowHiding, onToggleHidden }) {
  const container = document.getElementById('boss-list');
  const hidingButton = document.getElementById('toggle-hiding');
  hidingButton.addEventListener('click', onToggleHiding);
  // 카드 목록 아래의 "가린 보스 n개"와, 모두 가렸을 때의 안내 (H-4, H-5)
  const hiddenCount = makeButton(document, 'hidden-count', '', onShowHiding);
  const allHidden = makeElement(document, 'p', 'all-hidden', allHiddenText);
  const hiddenInfo = makeElement(document, 'div', 'hidden-info', allHidden, hiddenCount);
  container.after(hiddenInfo);
  let cards = new Map(); // 보스 id → 카드
  let shownBosses = '';
  let isHiding = false; // 화면이 가림 설정 모드인지

  function createCard(boss) {
    const slots = entrySlotsOf(boss);
    const { text, emoji } = splitName(boss.name);
    const name = makeElement(document, 'span', 'boss-name', text);
    name.title = text;
    const cycle = `주기: ${formatCooldown(boss.cooldownMinutes)}${slots > 1 ? ` · ${slots}회` : ''}`;
    const heading = makeElement(document, 'div', 'boss-heading', name, makeElement(document, 'span', 'boss-cycle', cycle));
    const header = makeElement(document, 'div', 'boss-header', createArt(boss, emoji), heading);
    const message = makeElement(document, 'div', 'save-message');
    message.setAttribute('role', 'status');
    const card = slots > 1 ? createEntriesCard(boss, slots) : createSingleCard(boss);

    card.element = makeElement(document, 'div', 'boss-card', header, card.when, message, card.buttons);
    card.element.dataset.boss = boss.id;
    // 가림 설정 모드에서는 카드 안의 버튼보다 먼저 받아서, 기록하지 않고 가리기만 바꾼다 (H-3).
    const toggle = (event) => {
      if (!isHiding) return;
      event.preventDefault();
      event.stopPropagation();
      onToggleHidden(boss);
    };
    card.element.addEventListener('click', toggle, true);
    card.element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.repeat) event.preventDefault(); // 누르고 있으면 가렸다가 다시 보이기를 되풀이한다
      else toggle(event);
    }, true);
    // 가림 설정 모드에서 카드 안의 버튼에 키보드로 가지 못하게 할 곳
    const inner = [card.buttons, ...(card.rows ?? []).flatMap(({ record, reset }) => [record, reset])];
    return { ...card, message, inner, interval: null };
  }

  // 그림을 불러오지 못하면 이모지를 보여준다. 이모지도 없으면 빈 칸으로 둔다 (B-15).
  function createArt(boss, emoji) {
    const art = makeElement(document, 'span', 'boss-art');
    const showEmoji = () => art.replaceChildren(makeElement(document, 'span', 'boss-emoji', emoji));
    if (typeof boss.image !== 'string' || !IMAGE_NAME.test(boss.image)) {
      showEmoji();
      return art;
    }
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', showEmoji, { once: true });
    image.src = `${imageFolder}${boss.image}.png`;
    art.append(image);
    return art;
  }

  // 입장 기록이 하나인 보스
  function createSingleCard(boss) {
    const clear = makeElement(document, 'span', 'clear-time');
    const respawn = makeElement(document, 'div', 'respawn-time');
    const display = makeElement(document, 'div', 'timer-display');
    const when = makeElement(document, 'div', 'time-info',
      makeElement(document, 'div', 'clear-line', `${timeLabelOf(boss)} `, clear),
      makeElement(document, 'div', 'respawn-label', '입장 가능'),
      respawn,
      display,
    );
    const recordNow = makeButton(document, 'btn-primary', '', () => onRecordNow(boss, 1));
    const recordAt = makeButton(document, 'btn-manual', '🕒 과거 시간 입력', () => onRecordAt(boss));
    const reset = makeButton(document, 'btn-reset', '초기화', () => onReset(boss, null));
    const buttons = makeElement(document, 'div', 'btn-group', recordNow, recordAt, reset);
    return { kind: 'single', when, clear, respawn, display, buttons, recordNow, recordAt, reset };
  }

  // 입장마다 따로 도는 보스 (B-2). 카드 아래에는 과거 시간 입력과 모두 초기화만 둔다 (B-4).
  function createEntriesCard(boss, slots) {
    const left = makeElement(document, 'div', 'respawn-label');
    const summary = makeElement(document, 'div', 'entry-summary');
    const rows = Array.from({ length: slots }, (_, i) => createEntryRow(boss, i + 1));
    const when = makeElement(document, 'div', 'time-info', left, summary, makeElement(document, 'ul', 'entries', ...rows.map(({ element }) => element)));
    const recordAt = makeButton(document, 'btn-manual', '🕒 과거 시간 입력', () => onRecordAt(boss));
    const reset = makeButton(document, 'btn-reset', '모두 초기화', () => onReset(boss, null));
    const buttons = makeElement(document, 'div', 'btn-group', recordAt, reset);
    return { kind: 'entries', when, left, summary, rows, buttons, recordAt, reset };
  }

  function createEntryRow(boss, entryNo) {
    const label = `${entryNo}번째 입장`;
    const record = makeButton(document, 'entry-record', makeElement(document, 'span', 'entry-icon', '⚔️'), () => onRecordNow(boss, entryNo));
    record.title = `${label}을 지금 시각으로 기록`;
    record.setAttribute('aria-label', record.title);
    const reset = makeButton(document, 'entry-reset', '✕', () => onReset(boss, entryNo));
    reset.title = `${label} 기록 지우기`;
    reset.setAttribute('aria-label', reset.title);
    const clear = makeElement(document, 'span', 'entry-clear');
    const respawn = makeElement(document, 'div', 'entry-respawn');
    const timeLeft = makeElement(document, 'div', 'entry-left');
    const body = makeElement(document, 'div', 'entry-body', makeElement(document, 'div', 'entry-top', clear, reset), respawn, timeLeft);
    const element = makeElement(document, 'li', 'entry', record, body);
    element.dataset.entry = String(entryNo);
    return { element, record, reset, clear, respawn, timeLeft };
  }

  function showSingle(card, boss, clearedAt) {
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

  // times: 입장 기록마다 기록한 시각. savingEntry: 저장 중인 입장 번호. 모두 초기화하는 중이면 null, 저장 중이 아니면 undefined
  function showEntries(card, boss, times, savingEntry) {
    const label = timeLabelOf(boss);
    const respawnTimes = times.map((time) => (time === undefined ? undefined : respawnTimeOf(time, boss.cooldownMinutes)));
    card.rows.forEach((row, i) => {
      const time = times[i];
      const saving = savingEntry === null || savingEntry === i + 1;
      row.element.setAttribute('aria-busy', String(saving));
      row.clear.textContent = `${label} ${time === undefined ? '-' : formatDate(new Date(time))}`;
      if (saving) {
        row.respawn.replaceChildren(makeElement(document, 'span', 'loading-dots',
          makeElement(document, 'span', '', '.'), ' ', makeElement(document, 'span', '', '.'), ' ', makeElement(document, 'span', '', '.')));
      } else if (time === undefined) {
        row.respawn.textContent = '기록 없음';
      } else {
        row.respawn.replaceChildren(...formatRespawn(document, new Date(respawnTimes[i]), showsWeekday(boss)));
      }
    });

    function showTimeLeft() {
      const at = now();
      const used = respawnTimes.filter((time) => time !== undefined && time > at);
      const free = times.length - used.length;
      card.rows.forEach((row, i) => {
        const time = respawnTimes[i];
        const ready = time !== undefined && time <= at;
        row.element.className = `entry${time === undefined ? ' empty' : ''}${ready ? ' ready' : ''}`;
        row.timeLeft.textContent = time === undefined || savingEntry === null || savingEntry === i + 1 ? '' : ready ? '다시 입장 가능' : formatTimeLeft(time - at);
      });
      card.left.textContent = `입장 ${times.length}회 중 ${free}회 남음`;
      card.element.dataset.free = String(free);
      // idle: 기록 없음   ready: 모두 들어갈 수 있음   some: 일부만 들어갈 수 있음   waiting: 남은 입장이 없음
      const kind = times.every((time) => time === undefined) ? 'idle' : free === 0 ? 'waiting' : used.length === 0 ? 'ready' : 'some';
      card.summary.className = `entry-summary ${kind}`;
      card.summary.dataset.kind = kind;
      if (kind === 'waiting') {
        // 날짜는 아래 줄에 있으므로 시:분만 크게 보여준다. 요일은 그 오른쪽에 작게 붙인다 (T-19).
        const next = new Date(Math.min(...used));
        const day = showsWeekday(boss) ? [makeElement(document, 'span', 'respawn-day entry-next-day', `(${WEEKDAYS[next.getDay()]})`)] : [];
        card.summary.replaceChildren('다음 입장 ', makeElement(document, 'span', 'entry-next', `${two(next.getHours())}:${two(next.getMinutes())}`), ...day);
      } else {
        card.summary.textContent = { idle: '대기 중', ready: '🚨 입장 가능', some: '입장 가능' }[kind];
      }
      if (used.length === 0) clearInterval(card.interval);
    }
    card.interval = setInterval(showTimeLeft, 1000);
    showTimeLeft();
  }

  // saving이면 그 카드를, savingFirst면 모든 카드를 저장이 끝날 때까지 누를 수 없다.
  // 수정할 수 없는 타이머면 버튼을 숨긴다.
  function showButtons(card, boss, times, { saving, savingEntry, savingFirst, mode, page, unsaved }) {
    const hidden = page.kind !== 'mine' || (mode !== 'ready' && mode !== 'loading');
    const disabled = saving || savingFirst || mode !== 'ready';
    const isRecording = saving && savingEntry !== 'hidden'; // 가리기를 저장하는 중이면 기록 버튼에 저장 중이라고 적지 않는다
    card.buttons.hidden = hidden;
    card.recordAt.disabled = disabled;
    card.reset.disabled = disabled || unsaved; // 서버에 없어서 지울 기록이 없다
    if (card.kind === 'single') {
      card.recordNow.textContent = isRecording ? '⏳ 저장 중...' : boss.buttonText ?? DEFAULT_BUTTON_TEXT;
      card.recordNow.setAttribute('aria-busy', String(isRecording));
      card.recordNow.disabled = disabled;
      return;
    }
    if (times.every((time) => time === undefined)) card.reset.disabled = true;
    card.rows.forEach((row, i) => {
      row.record.hidden = hidden;
      row.reset.hidden = hidden;
      row.record.disabled = disabled;
      row.reset.disabled = disabled || unsaved || times[i] === undefined;
    });
    card.element.dataset.saving = saving ? String(savingEntry ?? 'all') : '';
  }

  // 가린 카드를 숨기거나 흐리게 보여준다. 가림 설정 모드에서는 카드 전체가 하나의 버튼이다.
  function showHidden(card, boss, isHidden, isSaving) {
    const { element } = card;
    element.hidden = isHidden && !isHiding;
    element.classList.toggle('is-hiding', isHiding);
    element.classList.toggle('is-hidden', isHiding && isHidden);
    element.setAttribute('aria-busy', String(isSaving));
    for (const inside of card.inner) inside.toggleAttribute('inert', isHiding);
    if (isHiding) {
      element.setAttribute('role', 'button');
      element.tabIndex = 0;
      element.setAttribute('aria-pressed', String(isHidden)); // 눌려 있으면 가린 것이다
      element.setAttribute('aria-label', `${splitName(boss.name).text} 가리기`);
    } else {
      for (const name of ['role', 'tabindex', 'aria-pressed', 'aria-label']) element.removeAttribute(name);
    }
  }

  // 눈 모양 버튼. 공유받은 타이머에는 없다 (H-12). 수정할 수 없는 동안에는 누를 수 없다.
  function showHidingButton({ page, mode, hiding }) {
    const name = hiding ? '가림 설정 끄기' : '보스 카드 가리기';
    hidingButton.hidden = page.kind !== 'mine' || (mode !== 'ready' && mode !== 'loading');
    hidingButton.disabled = mode !== 'ready';
    hidingButton.classList.toggle('is-on', hiding);
    hidingButton.setAttribute('aria-pressed', String(hiding));
    hidingButton.title = name;
    hidingButton.setAttribute('aria-label', name);
  }

  // count: 보스 목록에 있는 보스 중 가린 수
  // 공유받은 사람은 모드를 켤 수 없다 (H-11). 수정할 수 없는 동안에는 눈 모양 버튼이 없으므로 그 안내도 하지 않는다.
  function showHiddenInfo(count, total, { page, mode }) {
    const canHide = page.kind === 'mine' && mode === 'ready';
    hiddenInfo.hidden = isHiding || count === 0;
    allHidden.hidden = count < total || !canHide;
    hiddenCount.textContent = hiddenCountText(count);
    hiddenCount.dataset.count = String(count);
    hiddenCount.disabled = !canHide;
  }

  return {
    show({ bosses, selected, saving, savingFirst, messages, mode, page, hiding }) {
      showHidingButton({ page, mode, hiding });
      // 수정할 수 있는 내 타이머에서만 가림 설정 모드로 보여준다.
      isHiding = hiding && page.kind === 'mine' && (mode === 'ready' || mode === 'loading');
      const hidden = new Set(hiddenBossesOf(selected));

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
        const times = entryTimesOf(selected, boss);
        const isSaving = saving.has(id);
        clearInterval(card.interval);
        if (card.kind === 'single') showSingle(card, boss, times[0]);
        else showEntries(card, boss, times, isSaving ? saving.get(id) : undefined);
        showButtons(card, boss, times, { saving: isSaving, savingEntry: saving.get(id), savingFirst, mode, page, unsaved: selected.unsaved });
        showHidden(card, boss, hidden.has(boss.id), isSaving);
        card.message.hidden = !notice;
        card.message.textContent = notice?.line ?? '';
        card.message.dataset.kind = notice?.kind ?? '';
      }
      showHiddenInfo(bosses.filter((boss) => hidden.has(boss.id)).length, bosses.length, { page, mode });
    },
  };
}

const timeLabelOf = (boss) => boss.timeLabel ?? DEFAULT_TIME_LABEL;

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

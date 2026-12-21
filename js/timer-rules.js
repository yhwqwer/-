// 시각 계산과 개수, 길이 제한. 화면이나 저장 공간을 쓰지 않는다. 서버(worker/)도 이 파일을 함께 쓴다.

export const MAX_CHARACTERS = 24;
export const MAX_NICKNAME_LENGTH = 20;
export const FIRST_NICKNAME = '닉네임'; // 첫 캐릭터의 닉네임 (T-18)
export const MAX_TIMER_NAME_LENGTH = 30; // 공유받은 사람에게 보이는 이름 (S-15)
export const MAX_INQUIRY_LENGTH = 1000; // 문의 내용 (docs/문의 Q-2)

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// 두 타이머를 합치려면 지워야 하는 캐릭터 수. 음수면 그만큼 자리가 남는다.
/** @param {number} accountCount @param {number} guestCount */
export const countToDelete = (accountCount, guestCount) => accountCount + guestCount - MAX_CHARACTERS;

// 이모지도 한 글자로 센다.
/** @param {string} text */
export function countLetters(text) {
  return [...text].length;
}

// 최대 길이를 넘는 닉네임은 앞부분만 남긴다.
/** @param {string} nickname */
export function cutNickname(nickname) {
  return [...nickname.trim()].slice(0, MAX_NICKNAME_LENGTH).join('').trim();
}

// 기록 버튼 문구와 시각 이름의 기본값. 보스 목록에 따로 정한 값이 없으면 쓴다 (docs/보스-기록-개선 B-11, B-12).
export const DEFAULT_BUTTON_TEXT = '⚔️ 지금 입장 완료';
export const DEFAULT_TIME_LABEL = '입장 시각';

// 입장 가능 시각. 저장하지 않고 기록한 시각과 지금 쿨타임으로 계산한다.
/** @param {number} clearedAt @param {number} cooldownMinutes */
export function respawnTimeOf(clearedAt, cooldownMinutes) {
  return clearedAt + cooldownMinutes * MINUTE;
}

// 입장 기록을 몇 개까지 두는지 (B-9). 2 이상이면 입장마다 타이머가 따로 돈다 (B-2).
// 이 값이 생기기 전에 적은 사본에는 없으므로 1로 본다.
/** @param {{ entrySlots?: number }} boss */
export const entrySlotsOf = (boss) => boss.entrySlots ?? 1;

// 입장 기록마다 기록한 시각. 기록이 없으면 undefined다.
// 첫 번째는 records에, 두 번째부터는 extraRecords에 있다 (docs/타이머-공유-및-저장/api.md 3장).
/**
 * @param {{ records: Record<string, number>, extraRecords?: Record<string, Record<string, number>> }} character
 * @param {{ id: string, entrySlots?: number }} boss
 */
export function entryTimesOf(character, boss) {
  return Array.from({ length: entrySlotsOf(boss) }, (_, i) => (i === 0 ? character.records[boss.id] : character.extraRecords?.[boss.id]?.[i + 1]));
}

// 과거 시간 입력에서 먼저 골라 둘 입장 번호 (B-4). 기록이 없거나 다시 들어갈 수 있는 입장 중 앞의 것이다.
// 모두 쿨타임 중이면 가장 먼저 풀리는 입장이다.
/** @param {(number | undefined)[]} times @param {number} cooldownMinutes @param {number} now */
export function entryToFill(times, cooldownMinutes, now) {
  const free = times.findIndex((time) => time === undefined || respawnTimeOf(time, cooldownMinutes) <= now);
  if (free !== -1) return free + 1;
  const earliest = Math.min(.../** @type {number[]} */ (times));
  return times.indexOf(earliest) + 1;
}

// 저장할 수 없는 시각이면 이유를, 저장할 수 있으면 null을 준다 (T-16).
/** @param {number} clearedAt @param {number} cooldownMinutes @param {number} now */
export function findWrongTime(clearedAt, cooldownMinutes, now) {
  if (clearedAt > now) return 'future';
  return respawnTimeOf(clearedAt, cooldownMinutes) <= now ? 'cooldown_over' : null;
}

/** @param {number} ms */
export function splitDuration(ms) {
  return {
    days: Math.floor(ms / DAY),
    hours: Math.floor((ms % DAY) / HOUR),
    minutes: Math.floor((ms % HOUR) / MINUTE),
    seconds: Math.floor((ms % MINUTE) / SECOND),
  };
}

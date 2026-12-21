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

// 입장 가능 시각. 저장하지 않고 격파 시각과 지금 쿨타임으로 계산한다.
/** @param {number} clearedAt @param {number} cooldownMinutes */
export function respawnTimeOf(clearedAt, cooldownMinutes) {
  return clearedAt + cooldownMinutes * MINUTE;
}

// 저장할 수 없는 격파 시각이면 이유를, 저장할 수 있으면 null을 준다 (T-16).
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

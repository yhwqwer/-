// 시각 계산과 개수, 길이 제한. 화면이나 저장 공간을 쓰지 않는다. 서버(worker/)도 이 파일을 함께 쓴다.

export const CHARACTER_COUNT = 18; // 지금 사이트의 캐릭터 수. 사이트를 서버에 연결하면 지운다.

export const MAX_CHARACTERS = 24;
export const MAX_NICKNAME_LENGTH = 20;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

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

// 격파 시각(clearTime)으로 입장 가능 시각(respawnTime)을 계산한다.
/** @param {number} clearTime @param {number} cooldownHours */
export function makeRecord(clearTime, cooldownHours) {
  return { clearTime, respawnTime: clearTime + cooldownHours * HOUR };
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

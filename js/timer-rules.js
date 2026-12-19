// 시각 계산과 개수 제한. 화면이나 저장 공간을 쓰지 않는다. 나중에 서버도 이 파일을 함께 쓴다.

export const CHARACTER_COUNT = 18;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// 격파 시각(clearTime)으로 입장 가능 시각(respawnTime)을 계산한다.
export function makeRecord(clearTime, cooldownHours) {
  return { clearTime, respawnTime: clearTime + cooldownHours * HOUR };
}

export function splitDuration(ms) {
  return {
    days: Math.floor(ms / DAY),
    hours: Math.floor((ms % DAY) / HOUR),
    minutes: Math.floor((ms % HOUR) / MINUTE),
    seconds: Math.floor((ms % MINUTE) / SECOND),
  };
}

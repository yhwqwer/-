// 기간제 아이템과 할 일의 시각과 남은 시간을 글자로 바꾼다.

import { splitDuration } from '../timer-rules.js';
import { makeElement } from './safe-element.js';

const two = (number) => String(number).padStart(2, '0');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// 1시간을 넘으면 초를 빼고, 1시간 안이면 초까지 보여준다 (docs/기간제-아이템 I-5).
export function formatTimeLeft(ms) {
  const { days, hours, minutes, seconds } = splitDuration(ms);
  if (days > 0) return `${days}일 ${hours}시간 남음`;
  if (hours > 0) return `${hours}시간 ${minutes}분 남음`;
  return `${minutes}분 ${seconds}초 남음`;
}

// 끝나는 시각. 요일은 색을 따로 주려고 다른 요소(dayClass)에 넣는다.
export function formatEnd(document, date, dayClass) {
  return [
    `${two(date.getMonth() + 1)}/${two(date.getDate())} `,
    makeElement(document, 'span', dayClass, `(${WEEKDAYS[date.getDay()]})`),
    ` ${two(date.getHours())}:${two(date.getMinutes())}`,
  ];
}

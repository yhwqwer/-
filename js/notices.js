// 유저에게 알리는 문구.

import { MAX_CHARACTERS, MAX_NICKNAME_LENGTH } from './timer-rules.js';

// 저장하지 못한 이유 (요구사항 3.1). 서버가 준 code와 같은 이름이다.
const REJECTED = {
  character_gone: { title: '이미 지워진 캐릭터예요', text: '다른 기기에서 지운 캐릭터라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  boss_gone: { title: '목록에서 빠진 보스예요', text: '지금은 기록할 수 없는 보스라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  no_permission: { title: '수정할 수 없는 타이머예요', text: '이 브라우저에 수정 권한이 없어 저장하지 않았어요. 최신 내용을 불러올게요.' },
  too_many_requests: { title: '잠시 뒤 다시 눌러 주세요', text: '짧은 시간에 너무 많이 눌러서 저장하지 않았어요.' },
  discord_unavailable: { title: '지금은 디스코드 로그인을 쓸 수 없어요', text: '몇 분 뒤에 다시 시도해 주세요.' },
};
// 다시 불러오기를 누르는 버튼
const RETRY = { action: 'retry', label: '다시 시도' };
const UNKNOWN_REASON = { title: '저장하지 못했어요', text: '최신 내용을 불러올게요.' };

export const wrongInput = {
  future: { title: '미래 시각은 넣을 수 없어요', text: '보스를 잡은 시각을 다시 골라 주세요.' },
  cooldown_over: { title: '쿨타임이 이미 지난 시각이에요', text: '지금 입장할 수 있는 보스라 기록하지 않아도 돼요.' },
  nickname: { title: '닉네임이 너무 길어요', text: `닉네임은 ${MAX_NICKNAME_LENGTH}자까지 쓸 수 있어요.` },
  characters: { title: '캐릭터를 더 추가할 수 없어요', text: `캐릭터는 ${MAX_CHARACTERS}개까지 추가할 수 있어요.` },
  clearedAt: { title: '저장할 수 없는 시각이에요', text: '미래 시각이거나 쿨타임이 이미 지난 시각이에요.' },
};

// 무엇을 저장하려던 것인지. 안내를 볼 때는 다른 캐릭터나 탭을 보고 있을 수 있어서 함께 적는다.
export const target = {
  record: ({ nickname }, boss) => `'${nickname}'의 ${boss.name} 기록`,
  newCharacter: (nickname) => `'${nickname}' 캐릭터 추가`,
  nickname: (before, after) => `'${before}'의 닉네임을 '${after}'로 바꾸기`,
  deletion: ({ nickname }) => `'${nickname}' 캐릭터 지우기`,
};

// code: 서버가 준 거절 이유. field: 입력값이 잘못됐을 때 어느 값인지. what: target의 글자
export function rejectedNotice({ code, field }, what) {
  const notice = (code === 'invalid_input' ? wrongInput[field] : REJECTED[code]) ?? UNKNOWN_REASON;
  return { kind: code, ...notice, detail: `저장하지 않음: ${what}` };
}

export const updateRequiredNotice = { kind: 'update_required', title: '사이트가 새로워졌어요', text: '새로고침하면 계속 쓸 수 있어요. 기록은 그대로 있어요.' };

// 묻는 창을 열어 둔 사이에 수정할 수 없게 됐을 때
export const notEditableNotice = { kind: 'not_editable', title: '저장하지 못했어요', text: '지금은 타이머를 수정할 수 없어요. 잠시 뒤 다시 해 주세요.' };

// 보고 있던 캐릭터가 최신 내용에 없을 때. shown: 이제 보여줄 캐릭터. 없으면 null
export function selectedGoneNotice(gone, shown) {
  return {
    kind: 'selected_gone',
    title: REJECTED.character_gone.title,
    text: `보고 있던 '${gone.nickname}' 캐릭터를 다른 곳에서 지웠어요.${shown ? ` 이제 '${shown.nickname}' 캐릭터가 보여요.` : ''}`,
  };
}

// 저장됐는지 확인하지 못했을 때. hasLatest: 최신 기록을 불러왔는지. 타이머를 처음 만들 때는 불러올 기록이 없다.
export function unconfirmedNotice(hasLatest, what) {
  return {
    kind: hasLatest ? 'unconfirmed' : 'unconfirmed_first',
    title: '저장됐는지 확인하지 못했어요',
    text: hasLatest ? '최신 기록을 불러왔어요. 빠졌다면 다시 눌러 주세요.' : '다시 눌러 주세요.',
    detail: `확인 필요: ${what}`,
    // 보스 카드에 한 줄로 보여줄 때
    line: hasLatest
      ? '저장됐는지 확인하지 못해 최신 기록을 불러왔어요. 빠졌다면 다시 눌러 주세요.'
      : '저장됐는지 확인하지 못했어요. 다시 눌러 주세요.',
  };
}

export const newCharacterQuestion = {
  kind: 'add_character',
  title: '캐릭터 추가',
  text: `캐릭터의 닉네임을 정해 주세요. ${MAX_NICKNAME_LENGTH}자까지 쓸 수 있어요.`,
  yes: '추가',
};

export function deleteQuestion({ nickname, records }) {
  const count = Object.keys(records).length;
  return {
    kind: 'delete_character',
    title: `'${nickname}' 캐릭터를 지울까요?`,
    text: `${count > 0 ? `보스 기록 ${count}개도 함께 지워져요. ` : ''}되돌릴 수 없어요.`,
    yes: '지우기',
  };
}

export const timeQuestion = (bossName) => ({ kind: 'record_at', title: bossName, text: '보스를 잡은 시각을 골라 주세요.', yes: '저장' });

export const startNewQuestion = {
  kind: 'start_new',
  title: '새 타이머로 시작할까요?',
  text: '예전 타이머는 이 브라우저에서 다시 열 수 없게 돼요. 되돌릴 수 없어요.',
  yes: '새로 시작하기',
};

// 타이머 위에 보여준다. 수정할 수 없는 이유이거나, 캐릭터가 아직 없을 때의 안내다.
export function statusNotice({ mode, hasContent, loadedAt, characters }, now) {
  switch (mode) {
    case 'ready':
      return characters.length === 0
        ? { title: '캐릭터를 추가해 주세요', text: '캐릭터를 추가하면 보스를 잡은 시각을 기록할 수 있어요.' }
        : null;
    case 'offline':
      return {
        title: '서버에 연결할 수 없어요',
        text: hasContent
          ? `${formatDay(loadedAt, now)}에 불러온 기록이에요. 지금은 볼 수만 있어요.`
          : '이 브라우저에 보여줄 기록이 없어요. 잠시 뒤 다시 시도해 주세요.',
        button: RETRY,
      };
    case 'import_failed':
      return { title: '지금까지의 기록을 옮기지 못했어요', text: '기록은 이 브라우저에 그대로 있어요. 잠시 뒤 다시 시도해 주세요.', button: RETRY };
    case 'no_permission':
      return { title: '타이머를 열 수 없어요', text: '이 브라우저에서 쓰던 타이머를 서버에서 찾지 못했어요.', button: { action: 'start_new', label: '새로 시작하기' } };
    default:
      return null;
  }
}

function formatDay(time, now) {
  const date = new Date(time);
  const two = (number) => String(number).padStart(2, '0');
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return date.toDateString() === new Date(now).toDateString() ? `오늘 ${clock}` : `${two(date.getMonth() + 1)}/${two(date.getDate())} ${clock}`;
}

// 유저에게 알리는 문구.

import { DEFAULT_TIME_LABEL, MAX_CHARACTERS, MAX_INQUIRY_LENGTH, MAX_NICKNAME_LENGTH, countToDelete, entrySlotsOf } from './timer-rules.js';

// 브라우저에 필요한 값을 적지 못했을 때. 이 사이트의 데이터를 지우면 비로그인 타이머를 되찾을 수 없어서 함께 알린다.
const STORAGE_FULL = {
  title: '브라우저의 저장 공간이 부족해요',
  text: '기기의 저장 공간을 비운 뒤 다시 해 주세요. 이 사이트의 데이터를 지우면 로그인하지 않고 쓰던 기록을 되찾을 수 없으니 주의해 주세요.',
};

// 저장하지 못한 이유 (요구사항 3.1). 서버가 준 code와 같은 이름이다.
const REJECTED = {
  character_gone: { title: '이미 지워진 캐릭터예요', text: '다른 기기에서 지운 캐릭터라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  boss_gone: { title: '목록에서 빠진 보스예요', text: '지금은 기록할 수 없는 보스라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  item_gone: { title: '목록에서 빠진 아이템이에요', text: '지금은 기록할 수 없는 아이템이라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  event_gone: { title: '목록에서 빠진 이벤트예요', text: '지금은 가릴 수 없는 이벤트라 저장하지 않았어요. 최신 내용을 불러올게요.' },
  no_permission: { title: '수정할 수 없는 타이머예요', text: '이 브라우저에 수정 권한이 없어 저장하지 않았어요. 최신 내용을 불러올게요.' },
  too_many_requests: { title: '잠시 뒤 다시 눌러 주세요', text: '짧은 시간에 너무 많이 눌러서 저장하지 않았어요.' },
  login_expired: { title: '로그인이 풀렸어요', text: '저장하지 않았어요. 다시 로그인해 주세요.' },
  storage_full: STORAGE_FULL,
};
// 안내에 넣는 버튼. action은 main.js에서 할 일과 연결한다.
const RETRY = { action: 'retry', label: '다시 시도' };
const START_NEW = { action: 'start_new', label: '새로 시작하기' };
const LOG_IN = { action: 'log_in', label: '로그인' };
const LOG_OUT = { action: 'log_out', label: '로그아웃' };
const MERGE = { action: 'merge', label: '합치기' };
const CHOOSE_MERGE = { action: 'choose_merge', label: '다시 고르기' };
const OPEN_LIST = { action: 'open_list', label: '📋 타이머 목록' };
const UNKNOWN_REASON = { title: '저장하지 못했어요', text: '최신 내용을 불러올게요.' };

export const storageFullNotice = { kind: 'storage_full', ...STORAGE_FULL };

export const wrongInput = {
  future: { title: '미래 시각은 넣을 수 없어요', text: '시각을 다시 골라 주세요.' },
  cooldown_over: { title: '쿨타임이 이미 지난 시각이에요', text: '지금 입장할 수 있는 보스라 기록하지 않아도 돼요.' },
  nickname: { title: '닉네임이 너무 길어요', text: `닉네임은 ${MAX_NICKNAME_LENGTH}자까지 쓸 수 있어요.` },
  characters: { title: '캐릭터를 더 추가할 수 없어요', text: `캐릭터는 ${MAX_CHARACTERS}개까지 추가할 수 있어요.` },
  clearedAt: { title: '저장할 수 없는 시각이에요', text: '미래 시각이거나 쿨타임이 이미 지난 시각이에요.' },
  // 패치로 입장 기록 수가 줄었다 (B-10).
  entryNo: { title: '기록할 수 없는 입장이에요', text: '보스 목록이 바뀌었어요. 최신 내용을 불러올게요.' },
  // 기간제 아이템 (docs/기간제-아이템)
  expired: { title: '기간이 이미 끝났을 시각이에요', text: '그 시각에 썼다면 이미 끝났어요. 시각을 다시 골라 주세요.' },
  usedAt: { title: '저장할 수 없는 시각이에요', text: '미래 시각이거나 기간이 이미 끝났을 시각이에요.' },
  name: { title: '이름이 너무 길어요', text: `이름은 ${MAX_NICKNAME_LENGTH}자까지 쓸 수 있어요.` },
  slotNo: { title: '기록할 수 없는 자리예요', text: '아이템 목록이 바뀌었어요. 최신 내용을 불러올게요.' },
  itemId: { title: '이름을 붙일 수 없는 아이템이에요', text: '아이템 목록이 바뀌었어요. 최신 내용을 불러올게요.' },
};

// 무엇을 저장하려던 것인지. 안내를 볼 때는 다른 캐릭터나 탭을 보고 있을 수 있어서 함께 적는다.
export const target = {
  // 입장마다 따로 도는 보스는 몇 번째 입장인지도 적는다 (B-6). entryNo가 null이면 모두 초기화다.
  record: ({ nickname }, boss, entryNo) => `'${nickname}'의 ${boss.name} ${entrySlotsOf(boss) > 1 && entryNo !== null ? `${ordinal(entryNo)} 입장 ` : ''}기록`,
  newCharacter: (nickname) => `'${nickname}' 캐릭터 추가`,
  nickname: (before, after) => `'${before}'의 닉네임을 '${after}'로 바꾸기`,
  deletion: ({ nickname }) => `'${nickname}' 캐릭터 지우기`,
  // 예: '달빛궁수'의 혼테일 가리기 (docs/보스-카드-가리기 H-8). part: 보스, 아이템 칸(docs/기간제-아이템 I-15), 이벤트(docs/할-일 D-8)
  hidden: ({ nickname }, part, hidden) => `'${nickname}'의 ${part.name} ${hidden ? '가리기' : '다시 보이기'}`,
  // 기간제 아이템 (I-19). slot: 자리의 이름. 예: 펫 2번. option이 null이면 기록 지우기다.
  itemUse: ({ nickname }, slot, option) => `'${nickname}'의 ${slot} ${option ? `${option.name} 기록` : '기록 지우기'}`,
  itemName: ({ nickname }, slot) => `'${nickname}'의 ${slot} 이름 변경`,
};

// 가린 항목 안내 (docs/보스-카드-가리기 H-4, docs/기간제-아이템 I-17, I-18)
export const hiddenCountText = (count) => `가린 항목 ${count}개`;
// 방금 가린 것을 되돌리는 알림 (H-20)
export const hiddenNoticeText = (name) => `${name} 가렸어요`;
export const nothingShownText = '어라... 아무 것도 안보이네요';

// code: 서버가 준 거절 이유. field: 입력값이 잘못됐을 때 어느 값인지. what: target의 글자
export function rejectedNotice({ code, field }, what) {
  const notice = (code === 'invalid_input' ? wrongInput[field] : REJECTED[code]) ?? UNKNOWN_REASON;
  return { kind: code, ...notice, detail: `저장하지 않음: ${what}` };
}

export const updateRequiredNotice = { kind: 'update_required', title: '사이트가 새로워졌어요', text: '새로고침하면 계속 쓸 수 있어요. 기록은 그대로 있어요.' };

// 묻는 창을 열어 둔 사이에 수정할 수 없게 됐을 때
// 창에 답하는 사이에 다른 탭에서 로그인하거나 로그아웃했을 때
export const ownerChangedNotice = { kind: 'owner_changed', title: '처리하지 않았어요', text: '다른 탭에서 로그인이나 로그아웃을 해서 타이머가 바뀌었어요. 지금 보이는 타이머를 확인해 주세요.' };

export const notEditableNotice = { kind: 'not_editable', title: '저장하지 못했어요', text: '지금은 타이머를 수정할 수 없어요. 잠시 뒤 다시 해 주세요.' };

// 아직 저장하지 않은 첫 캐릭터에 기록하려고 시각을 고르는 사이에, 다른 탭이나 기기에서 캐릭터를 만들었을 때
export const firstMadeNotice = { kind: 'first_made', title: '저장하지 않았어요', text: '다른 탭이나 기기에서 먼저 캐릭터를 만들었어요. 지금 보이는 캐릭터를 확인하고 다시 기록해 주세요.' };

// 보고 있던 캐릭터가 최신 내용에 없을 때. shown: 이제 보여줄 캐릭터. 공유받은 타이머에는 없을 수 있다.
export function selectedGoneNotice(gone, shown) {
  return {
    kind: 'selected_gone',
    title: REJECTED.character_gone.title,
    text: `보고 있던 '${gone.nickname}' 캐릭터가 지워졌어요.${shown ? ` 이제 '${shown.nickname}' 캐릭터가 보여요.` : ''}`,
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

export function deleteQuestion({ nickname, records, extraRecords = {} }) {
  const count = Object.keys(records).length + Object.values(extraRecords).reduce((sum, entries) => sum + Object.keys(entries).length, 0);
  return {
    kind: 'delete_character',
    title: `'${nickname}' 캐릭터를 지울까요?`,
    text: `${count > 0 ? `보스 기록 ${count}개도 함께 지워져요. ` : ''}되돌릴 수 없어요.`,
    yes: '지우기',
  };
}

// 시각 이름에 맞춰 묻는다. 예: 입장 시각을 골라 주세요.
export const timeQuestion = (boss) => ({ kind: 'record_at', title: boss.name, text: `${boss.timeLabel ?? DEFAULT_TIME_LABEL}을 골라 주세요.`, yes: '저장' });

// 과거 시간 입력에서 고르는 입장. 예: 첫 번째 입장
export const entryChoice = (entryNo) => `${ordinal(entryNo)} 입장`;

// 아이템 칸 자리의 과거 시간 입력 (I-4). 무엇을 썼는지도 고른다.
export const itemTimeQuestion = (slot) => ({ kind: 'item_at', title: slot, text: '쓴 것과 사용 시각을 골라 주세요.', yes: '저장' });

const ORDINALS = ['첫', '두', '세', '네', '다섯'];
const ordinal = (number) => (ORDINALS[number - 1] ? `${ORDINALS[number - 1]} 번째` : `${number}번째`);

export const startNewQuestion = {
  kind: 'start_new',
  title: '새 타이머로 시작할까요?',
  text: '예전 타이머는 이 브라우저에서 다시 열 수 없게 돼요. 되돌릴 수 없어요.',
  yes: '새로 시작하기',
};

// 계정의 내용이 보이는 창의 kind. 로그인하거나 로그아웃하면 닫는다 (T-11).
export const ACCOUNT_MODALS = ['profile', 'share', 'reset_share', 'timer_list', 'leave_timer'];

// ── 로그인 ──

export const loginIntro = { kind: 'login', title: '로그인', text: '디스코드 계정으로 바로 쓸 수 있어요.', privacy: '이메일이나 서버 목록은 받지 않아요.' };
// 로그인하지 않고 공유를 눌렀을 때 (G-14)
export const loginForShare = { ...loginIntro, kind: 'login_for_share', title: '로그인이 필요해요', text: '디스코드로 로그인하면 바로 공유할 수 있어요.' };
export const LOGIN_BENEFITS = [
  { icon: '📱', title: '폰과 PC에서 같은 타이머를 써요', text: '어느 기기든 로그인하면 내 타이머가 나와요.' },
  { icon: '🔗', title: '공대원에게 타이머를 보여줘요', text: '링크를 받은 사람은 볼 수만 있어요.' },
  { icon: '🍁', title: '처음 로그인하면 지금 타이머를 그대로 쓸 수 있어요', text: '계정에 이미 기록이 있으면 합칠지 물어봐요.' },
];

const TRY_LATER = { title: '잠시 뒤 다시 눌러 주세요', text: '짧은 시간에 너무 많이 눌렀어요.' };
const LOGIN_FAILED = {
  cancelled: { title: '로그인을 취소했어요', text: '로그인하지 않아도 계속 쓸 수 있어요.' },
  unconfirmed: { title: '로그인됐는지 확인하지 못했어요', text: '다시 로그인해 주세요.' },
  too_many_requests: TRY_LATER,
  storage_full: STORAGE_FULL,
  discord_unavailable: { title: '지금은 디스코드 로그인을 쓸 수 없어요', text: '몇 분 뒤에 다시 시도해 주세요.' },
};
// reason: 'cancelled', 'unconfirmed' 또는 서버가 준 거절 이유
export const loginFailedNotice = (reason) => ({ kind: reason, ...(LOGIN_FAILED[reason] ?? { title: '로그인하지 못했어요', text: '다시 시도해 주세요.' }) });

// 로그인하기 전에 이 브라우저의 예전 기록을 서버로 옮기지 못했을 때 (5.3)
export const importFirstNotice = { kind: 'import_first', title: '지금까지의 기록을 옮기지 못했어요', text: '기록은 이 브라우저에 그대로 있어요. 기록을 옮긴 뒤에 로그인할 수 있으니 잠시 뒤 다시 시도해 주세요.' };

export const movingNotice = (hasGuestTimer) => ({ title: hasGuestTimer ? '타이머를 계정으로 옮기고 있어요' : '로그인하고 있어요', text: '끝나면 바로 타이머가 열려요.' });

// 이 브라우저와 계정에 모두 캐릭터가 있을 때 (5.3)
export function mergeQuestion({ guest, account, toDelete }) {
  const drop = { label: '합치지 않기', note: '이 브라우저의 기록이 지워져요. 되돌릴 수 없어요.' };
  const counts = `계정에 ${account}개, 이 브라우저에 ${guest}개`;
  if (toDelete > 0) {
    return {
      kind: 'merge_too_many',
      count: toDelete,
      title: '캐릭터가 너무 많아서 합칠 수 없어요',
      text: `${counts}가 있어요. ${toDelete}개를 지우면 합칠 수 있어요.`,
      later: { label: '캐릭터 지우러 가기' },
      drop,
    };
  }
  return {
    kind: 'merge',
    title: '기록을 합칠까요?',
    text: `캐릭터가 ${counts} 있어요.`,
    merge: { label: '합치기', note: '양쪽의 기록이 모두 남아요. 같은 캐릭터가 두 개 보이면 하나를 지워 주세요.' },
    drop,
  };
}

// 합치기나 탈퇴처럼 계정을 바꾸는 요청이 실패했을 때
const ACCOUNT_FAILED = {
  login_expired: { title: '로그인이 풀렸어요', text: '다시 로그인한 뒤에 해 주세요.' },
  character_gone: { title: REJECTED.character_gone.title, text: '다른 기기에서 지운 캐릭터라 공유하지 않았어요. 최신 내용을 불러올게요.' },
  too_many_requests: TRY_LATER,
  storage_full: STORAGE_FULL,
};
export const accountFailedNotice = ({ code }) => ({
  kind: code ?? 'unconfirmed',
  ...(ACCOUNT_FAILED[code] ?? { title: '처리됐는지 확인하지 못했어요', text: '잠시 뒤 다시 해 주세요.' }),
});

// 탈퇴의 답을 받지 못했고 로그인도 풀려 있을 때
export const deletionUnsureNotice = { kind: 'deletion_unsure', title: '탈퇴됐는지 확인하지 못했어요', text: '다시 로그인했을 때 기록이 없으면 탈퇴된 거예요.' };

export const profileNotice = {
  kind: 'profile',
  title: '프로필',
  label: '디스코드 계정',
  logOutEverywhere: { label: '모든 기기에서 로그아웃', note: '이 기기도 다시 로그인해야 해요. 기록은 그대로 남아요.' },
  deleteAccount: { label: '탈퇴', note: '타이머와 기록, 공유가 모두 지워져요. 되돌릴 수 없어요.' },
};

export const logOutEverywhereQuestion = {
  kind: 'log_out_everywhere',
  title: '모든 기기에서 로그아웃할까요?',
  text: '폰과 PC 모두 로그인이 풀려요. 기록은 계정에 그대로 남아요.',
  yes: '모든 기기에서 로그아웃',
};

export const deleteAccountQuestion = {
  kind: 'delete_account',
  title: '탈퇴할까요?',
  text: '계정의 캐릭터와 보스 기록, 공유가 모두 지워져요. 되돌릴 수 없어요.',
  yes: '탈퇴하기',
};

// ── 공유 ──

export const shareNotice = {
  kind: 'share',
  title: '🔗 타이머 공유',
  text: '초대 링크를 받은 사람은 볼 수만 있어요. 고른 캐릭터만 보여요.',
  characterLabel: '공유할 캐릭터',
  linkLabel: '초대 링크',
};

// 새로 만들기와 초기화의 차이를 버튼 옆에 적는다 (S-5). count: 이미 들어온 사람 수
export const shareNotes = (count) => ({
  newInvite: `예전 링크만 막혀요. ${count > 0 ? `이미 들어온 ${count}명은 계속 볼 수 있어요.` : '아직 들어온 사람은 없어요.'}`,
  reset: count > 0 ? `예전 링크도 막히고, 이미 들어온 ${count}명도 더 이상 볼 수 없어요.` : '예전 링크가 막히고, 들어온 사람이 있으면 그 사람도 볼 수 없어요.',
});

export const resetShareQuestion = (count) => ({
  kind: 'reset_share',
  count,
  title: `${count}명이 더 이상 볼 수 없게 돼요`,
  text: '예전 링크도 모두 막혀요. 다시 보여주려면 새 초대 링크를 보내야 해요.',
  yes: '공유 초기화',
});

// 초대 링크가 바뀌었는지 알 수 없어서 공유 모달을 닫고 알린다.
export const shareUnsureNotice = { kind: 'share_unsure', title: '처리됐는지 확인하지 못했어요', text: '잠시 뒤 공유를 다시 열어 확인해 주세요.' };

export const sharedNotice = '볼 수만 있어요';

export const listNotice = {
  kind: 'timer_list',
  title: '📋 타이머 목록',
  text: '',
  shared: '공유받은 타이머',
  empty: '공유받은 타이머가 없어요',
  howToAdd: '초대 링크로 들어가면 여기에 나와요.',
  guest: '로그인해 두면 이 목록이 사라지지 않아요.',
};

export const listFailedNotice = { kind: 'list_failed', title: '서버에 연결할 수 없어요', text: '타이머 목록을 확인하지 못했어요. 잠시 뒤 다시 해 주세요.' };

export const leaveQuestion = ({ name }) => ({
  kind: 'leave_timer',
  title: '목록에서 지울까요?',
  text: `'${name}' 타이머를 더 이상 볼 수 없어요. 다시 보려면 초대 링크가 필요해요.`,
  yes: '지우기',
});

// 합치기를 미뤄 두고 캐릭터를 지우는 동안 보여준다 (5.3).
function postponedMergeNotice(guestCount, toDelete) {
  return toDelete > 0
    ? { count: toDelete, title: '아직 기록을 합치지 않았어요', text: `${toDelete}개를 더 지우면 이 브라우저의 캐릭터 ${guestCount}개를 합칠 수 있어요.`, buttons: [CHOOSE_MERGE] }
    : { title: '이제 기록을 합칠 수 있어요', text: `이 브라우저의 캐릭터 ${guestCount}개를 계정에 더해요.`, buttons: [MERGE, CHOOSE_MERGE] };
}

// 타이머 위에 보여준다. 수정할 수 없는 이유이거나, 다음에 할 일의 안내다.
export function statusNotice({ mode, page, loggedIn, hasContent, loadedAt, savedCount, postponedMerge }, now) {
  switch (mode) {
    case 'view_only':
      return savedCount > 0 ? null : { title: '지금은 캐릭터가 없어요', text: '공유한 사람이 캐릭터를 추가하면 여기에 보여요.' };
    case 'not_shared':
      return {
        title: '이 타이머를 볼 권한이 없어요',
        todo: '공유한 사람에게 초대 링크를 다시 받아 주세요.',
        ...(loggedIn
          ? { text: '다른 계정으로 로그인했거나, 공유가 초기화됐거나 캐릭터가 지워졌을 수 있어요.', buttons: [OPEN_LIST] }
          : {
            text: '전에는 보였다면 이런 이유일 수 있어요.',
            reasons: ['처음 들어왔을 때와 다른 브라우저나 앱으로 열었어요', '브라우저의 저장 데이터가 지워졌어요', '공유한 사람이 공유를 초기화했거나 캐릭터를 지웠어요'],
            note: '로그인해 두면 앞의 두 가지 이유로는 사라지지 않아요.',
            buttons: [LOG_IN, OPEN_LIST],
          }),
      };
    case 'invite_invalid':
      return {
        title: '더 이상 쓸 수 없는 초대 링크예요',
        todo: '공유한 사람에게 새 초대 링크를 받아 주세요.',
        text: '전에 들어온 적이 있다면 타이머 목록에서 열 수 있어요.',
        buttons: [OPEN_LIST],
      };
    case 'ready':
      return postponedMerge === null ? null : postponedMergeNotice(postponedMerge, countToDelete(savedCount, postponedMerge));
    case 'offline':
      return {
        title: '서버에 연결할 수 없어요',
        text: hasContent
          ? `${formatDay(loadedAt, now)}에 불러온 기록이에요. 지금은 볼 수만 있어요.`
          : '이 브라우저에 보여줄 기록이 없어요. 잠시 뒤 다시 시도해 주세요.',
        buttons: [RETRY],
      };
    case 'too_many_requests':
      return { title: '잠시 뒤 다시 시도해 주세요', text: '짧은 시간에 요청이 너무 많아서 열지 못했어요.', buttons: [RETRY] };
    case 'storage_full':
      return { ...STORAGE_FULL, title: '브라우저의 저장 공간이 부족해서 타이머를 열지 못했어요', buttons: [RETRY] };
    case 'storage_blocked':
      return {
        title: '브라우저가 이 사이트의 저장을 막고 있어요',
        text: '타이머를 쓰려면 브라우저 설정에서 이 사이트의 쿠키(사이트 데이터)를 허용한 뒤 새로고침해 주세요. 타이머를 보여주고 로그인을 유지하는 데만 쓰고, 광고에는 쓰지 않아요.',
      };
    case 'import_failed':
      return { title: '지금까지의 기록을 옮기지 못했어요', text: '기록은 이 브라우저에 그대로 있어요. 잠시 뒤 다시 시도해 주세요.', buttons: [RETRY] };
    case 'no_permission':
      return {
        title: '타이머를 열 수 없어요',
        text: '이 브라우저에서 쓰던 타이머를 서버에서 찾지 못했어요. 로그인한 적이 있으면 다시 로그인해 주세요. 이어서 쓸 수 있어요.',
        buttons: [START_NEW, LOG_IN],
      };
    case 'login_expired':
      return { title: '로그인이 풀렸어요', text: page.kind === 'mine' ? '다시 로그인하면 내 타이머가 나와요.' : '다시 로그인하면 이어서 볼 수 있어요.', buttons: [LOG_IN, LOG_OUT] };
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

// 문의 창 (docs/문의/screen-design.md)
export const inquiryNotice = {
  title: '문의하기',
  logIn: '디스코드로 로그인하면 문의할 수 있어요.',
  logInButton: '디스코드로 로그인',
  warning: '개인정보를 작성하지 않게 주의해주세요.',
  public: '보낸 내용은 누구나 볼 수 있게 GitHub에 올라가요.',
  placeholder: '궁금한 점이나 불편한 점을 적어 주세요',
  send: '보내기',
  sending: '보내는 중',
  sentTitle: '문의를 보냈어요',
  sentText: '답변은 GitHub의 문의 글에 달려요.',
  openIssue: 'GitHub에서 보기 ↗',
  writeAgain: '새 문의 쓰기',
};

const INQUIRY_TRY_LATER = '지금은 보낼 수 없어요. 잠시 뒤 다시 보내 주세요.';
const INQUIRY_FAILED = {
  too_many_inquiries: '오늘은 더 보낼 수 없어요. 내일 다시 보내 주세요. (오늘은 서버가 문의를 더 받을 수 없어요)',
  inquiry_unavailable: INQUIRY_TRY_LATER,
  too_many_requests: INQUIRY_TRY_LATER,
  invalid_input: `너무 길어요. ${MAX_INQUIRY_LENGTH}자 이하로 써 주세요.`,
};
// 보내지 못한 이유. code가 없으면 보냈는지 확인하지 못한 것이다 (inquiry_pending도 같다).
export const inquiryFailedNotice = ({ code }) => ({
  kind: code ?? 'unconfirmed',
  text: INQUIRY_FAILED[code] ?? '보냈는지 확인하지 못했어요. 잠시 뒤 다시 보내기를 누르면 같은 문의가 두 번 올라가지 않아요.',
});

// 시작점. 시계, 저장 공간, 서버 요청을 각 파일에 넣어 주고 타이머를 연다.

import { createBrowserStorage, findStorage } from './browser-storage.js';
import { makeLoginAddress, takeLoginReturn } from './discord-login.js';
import { pagePath, readPageAddress } from './page-address.js';
import { createRequestIds } from './request-ids.js';
import { createSaveQueue } from './save-queue.js';
import { createScreenState } from './screen-state.js';
import { createBossCards } from './screens/boss-cards.js';
import { createCharacterTabs } from './screens/character-tabs.js';
import { createContentTabs } from './screens/content-tabs.js';
import { createEventCards } from './screens/event-cards.js';
import { createHiddenInfo } from './screens/hidden-info.js';
import { createHiddenNotice } from './screens/hidden-notice.js';
import { createItemCards } from './screens/item-cards.js';
import { createInquiryWidget } from './screens/inquiry.js';
import { createLoginModals } from './screens/login.js';
import { createModal } from './screens/modal.js';
import { createProfileMenu } from './screens/profile-menu.js';
import { createShareBar, createShareModals } from './screens/share.js';
import { createTimerStatus } from './screens/timer-status.js';
import { createServerApi } from './server-api.js';
import { createUserActions } from './user-actions.js';

const now = () => Date.now();
const newId = () => crypto.randomUUID();
const browserStorage = findStorage(window);
const storage = createBrowserStorage(browserStorage, newId);
const state = createScreenState();
const modal = createModal({ document });
const loginModals = createLoginModals({ document, modal });
const shareModals = createShareModals({ document, modal });
const { site, page } = readPageAddress(window.location.href);
const readSetting = (name) => document.querySelector(`meta[name="${name}"]`).content;

const profileMenu = createProfileMenu({
  document,
  modal,
  onLogIn: () => actions.logIn(),
  onOpenProfile: () => actions.openProfile(),
  onLogOut: () => actions.logOut(),
});
const shareBar = createShareBar({
  document,
  onShare: () => actions.openShare(),
  onOpenList: () => actions.openTimerList(),
});
const inquiryWidget = createInquiryWidget({
  document,
  onLogIn: () => actions.logIn(),
  onSend: (text) => actions.sendInquiry(text),
});
const timerStatus = createTimerStatus({
  document,
  now,
  actions: {
    retry: () => actions.reconnect(),
    start_new: () => actions.startNewTimer(),
    log_in: () => actions.logIn(),
    log_out: () => actions.logOut(),
    merge: () => actions.merge(),
    choose_merge: () => actions.chooseMerge(),
    open_list: () => actions.openTimerList(),
  },
});
const characterTabs = createCharacterTabs({
  document,
  onSelect: (id) => actions.selectCharacter(id),
  onAdd: () => actions.addCharacter(),
  onRename: () => actions.changeNickname(),
  onDelete: () => actions.deleteCharacter(),
});
const contentTabs = createContentTabs({ document, onSelect: (tab) => actions.selectTab(tab) });
// 종류마다 그림 파일이 있는 폴더의 주소
const imageFolders = { boss: `${site}img/bosses/`, item: `${site}img/items/`, event: `${site}img/todos/` };
const bossCards = createBossCards({
  document,
  now,
  imageFolder: imageFolders.boss,
  onRecordNow: (boss, entryNo) => actions.recordNow(boss, entryNo),
  onRecordAt: (boss) => actions.recordAt(boss),
  onReset: (boss, entryNo) => actions.resetRecord(boss, entryNo),
  onToggleHiding: () => actions.toggleHiding(),
  onToggleHidden: (boss) => actions.toggleHidden('boss', boss),
  onHide: (boss) => actions.hide('boss', boss),
});
const itemCards = createItemCards({
  document,
  now,
  imageFolder: imageFolders.item,
  onUse: (item, slotNo, option) => actions.useItemNow(item, slotNo, option),
  onUseAt: (item, slotNo) => actions.useItemAt(item, slotNo),
  onReset: (item, slotNo) => actions.resetItem(item, slotNo),
  onRename: (item, slotNo) => actions.renameItemSlot(item, slotNo),
  onToggleHidden: (item) => actions.toggleHidden('item', item),
  onHide: (item) => actions.hide('item', item),
});
const eventCards = createEventCards({
  document,
  now,
  imageFolder: imageFolders.event,
  onToggleHidden: (event) => actions.toggleHidden('event', event),
  onHide: (event) => actions.hide('event', event),
  onDue: () => drawScreens(),
});
const hiddenInfo = createHiddenInfo({
  document,
  now,
  imageFolders,
  eyesImage: `${site}img/eyes.svg`,
  onShowAgain: (kind, part) => actions.showAgain(kind, part),
});
const hiddenNotice = createHiddenNotice({
  document,
  now,
  onUndo: () => actions.undoHidden(),
  onExpire: (justHidden) => actions.forgetHidden(justHidden),
});

function drawScreens() {
  shareBar.show(state);
  profileMenu.show(state);
  timerStatus.show(state);
  characterTabs.show(state);
  contentTabs.show(state);
  bossCards.show(state);
  itemCards.show(state);
  eventCards.show(state);
  hiddenInfo.show(state);
  hiddenNotice.show(state);
  inquiryWidget.show(state);
}

const actions = createUserActions({
  state,
  storage,
  api: createServerApi({
    address: readSetting('api-url'),
    fetch: (address, options) => window.fetch(address, options),
    storage,
  }),
  queue: createSaveQueue(),
  modal,
  askLogin: loginModals.askLogin,
  askMerge: loginModals.askMerge,
  askProfile: profileMenu.askProfile,
  askTimer: shareModals.askTimer,
  openShareModal: shareModals.openShare,
  drawScreens,
  keepHiddenFocus: hiddenInfo.keepFocus,
  now,
  newId,
  askNickname: (nickname) => window.prompt('변경할 캐릭터 닉네임을 입력하세요:', nickname),
  askItemName: (slot, name) => window.prompt(`${slot}의 이름을 입력하세요. 비우면 번호로 보여요:`, name),
  isTabVisible: () => document.visibilityState === 'visible',
  reloadPage: () => window.location.reload(),
  copyText: async (text) => navigator.clipboard.writeText(text),
  openPage: (next) => window.open(site + pagePath(next), '_self'),
  // 페이지를 다시 열지 않고 주소만 바꾼다.
  showAddress: (shown) => window.history.replaceState(null, '', site + pagePath(shown)),
  inquiryWidget,
  requestIds: createRequestIds({
    openDatabase: (...database) => window.indexedDB.open(...database),
    storage,
    lock: (run) => (navigator.locks ? navigator.locks.request('bossTimer.requestIds', run) : run()),
    newId,
  }),
  readPage: (path) => readPageAddress(site + path).page,
  // 돌아올 주소는 사이트의 첫 주소다. 디스코드와 서버(SITE_URL)에 등록한 주소와 같아야 한다.
  goToDiscord: (loginState) => window.open(
    makeLoginAddress({ clientId: readSetting('discord-client-id'), siteAddress: site, state: loginState }),
    '_self',
  ),
});

function start() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') actions.returnToTab();
  });
  // 다른 탭이나 창에서 저장 공간을 바꿨을 때
  window.addEventListener('storage', () => actions.followOwner());
  window.addEventListener('online', () => actions.reconnect());
  // 초대 링크에도 code가 있다. 디스코드는 언제나 사이트의 첫 주소로 돌아온다.
  actions.open(page, page.kind === 'mine' ? takeLoginReturn(window) : null);
}

if (browserStorage) {
  start();
} else {
  // 수정 키를 둘 곳이 없어 아무것도 할 수 없다. 이유만 보여준다.
  state.mode = 'storage_blocked';
  timerStatus.show(state);
}

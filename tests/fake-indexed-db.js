// 가짜 IndexedDB. jsdom에는 없다. js/request-ids.js가 쓰는 기능만 흉내 낸다.
// saved: 브라우저에 적혀 있는 값(Map). 탭끼리 같은 것을 넣으면 값을 함께 쓴다.

export const createBrowserDatabase = () => ({ saved: new Map(), last: Promise.resolve() });

// 오류를 내는 IndexedDB. 어느 단계에서 실패하는지 고른다. 브라우저마다 다르다.
export const brokenDatabases = {
  open_throws: () => { throw makeError('SecurityError'); },
  open_fails() {
    const opening = { error: makeError('InvalidStateError') };
    queueMicrotask(() => opening.onerror());
    return opening;
  },
  transaction_throws() {
    const opening = { result: { close() {}, transaction() { throw makeError('NotFoundError'); } } };
    queueMicrotask(() => opening.onsuccess());
    return opening;
  },
  transaction_aborts() {
    const opening = { result: { close() {}, transaction: () => {
      const transaction = { error: null, objectStore: () => ({ get: () => ({}) }) };
      queueMicrotask(() => transaction.onabort());
      return transaction;
    } } };
    queueMicrotask(() => opening.onsuccess());
    return opening;
  },
};
const makeError = (name) => Object.assign(new Error('고장'), { name });

export function openFakeDatabase(browser, isFull) {
  const opening = {};
  queueMicrotask(() => {
    opening.result = { createObjectStore() {}, close() {}, transaction: () => startTransaction(browser, isFull) };
    opening.onupgradeneeded?.();
    opening.onsuccess();
  });
  return opening;
}

// 먼저 시작한 작업이 끝난 뒤에 다음 작업을 처리한다.
function startTransaction(browser, isFull) {
  const steps = [];
  const transaction = {
    error: null,
    objectStore: () => ({
      get(name) {
        const found = {};
        steps.push((changed) => {
          found.result = changed.get(name) ?? browser.saved.get(name);
          found.onsuccess();
        });
        return found;
      },
      put(value, name) {
        steps.push((changed) => {
          if (isFull()) transaction.error = makeError('QuotaExceededError');
          else changed.set(name, value);
        });
      },
    }),
  };
  browser.last = browser.last.then(() => {
    const changed = new Map();
    while (steps.length > 0 && !transaction.error) steps.shift()(changed);
    if (transaction.error) return transaction.onabort();
    for (const [name, value] of changed) browser.saved.set(name, value);
    transaction.oncomplete();
  });
  return transaction;
}

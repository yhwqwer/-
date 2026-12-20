// 가짜 IndexedDB. jsdom에는 없다. js/request-ids.js가 쓰는 기능만 흉내 낸다.
// saved: 브라우저에 적혀 있는 값(Map). 탭끼리 같은 것을 넣으면 값을 함께 쓴다.

export const createBrowserDatabase = () => ({ saved: new Map(), last: Promise.resolve() });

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
          if (isFull()) transaction.error = Object.assign(new Error('가득 참'), { name: 'QuotaExceededError' });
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

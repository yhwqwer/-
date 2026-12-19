// 캐릭터 탭과 "선택 슬롯" 글자.

export function createCharacterTabs({ document, onSelect }) {
  const container = document.getElementById('char-tabs');
  const label = document.getElementById('current-char-label');
  const tabs = new Map(); // 캐릭터 id → 탭

  function createTab(character) {
    const tab = document.createElement('div');
    tab.className = 'char-tab';
    tab.id = `tab-${character.id}`;
    tab.addEventListener('click', () => onSelect(character));
    tabs.set(character.id, tab);
    container.append(tab);
    return tab;
  }

  return {
    show({ characters, selected }) {
      for (const character of characters) {
        const tab = tabs.get(character.id) ?? createTab(character);
        tab.classList.toggle('active', character === selected);
        tab.textContent = character.nickname;
        tab.title = `${character.number}번 슬롯: ${character.nickname}`;
      }
      label.textContent = `선택 슬롯: ${selected.number}번 (${selected.nickname})`;
    },
  };
}

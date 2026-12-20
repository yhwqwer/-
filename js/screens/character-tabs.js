// 캐릭터 탭, "선택 슬롯" 글자, 캐릭터를 바꾸는 버튼.

import { makeButton, makeElement } from './safe-element.js';

export function createCharacterTabs({ document, onSelect, onAdd, onRename, onDelete }) {
  const controls = document.getElementById('controls');
  const container = document.getElementById('char-tabs');
  const editBox = document.getElementById('nick-edit-box');
  const label = document.getElementById('current-char-label');
  const actions = document.getElementById('char-actions');
  const renameButton = document.getElementById('change-nickname');
  const deleteButton = document.getElementById('delete-character');
  const addButton = makeButton(document, 'char-tab char-add', '', onAdd);
  renameButton.addEventListener('click', onRename);
  deleteButton.addEventListener('click', onDelete);

  function makeTab({ id, nickname }, number, active) {
    const tab = makeElement(document, 'div', `char-tab${active ? ' active' : ''}`, nickname);
    tab.title = `${number}번 슬롯: ${nickname}`;
    tab.addEventListener('click', () => onSelect(id));
    return tab;
  }

  return {
    show({ mode, hasContent, characters, selected, adding, savingFirst }) {
      controls.hidden = !hasContent;
      const readOnly = mode !== 'ready' && mode !== 'loading';
      editBox.hidden = !selected;
      actions.hidden = readOnly;
      for (const button of [addButton, renameButton, deleteButton]) button.disabled = mode !== 'ready' || savingFirst;
      if (adding) addButton.disabled = true;
      if (selected?.unsaved) deleteButton.disabled = true; // 서버에 없어서 지울 것이 없다
      addButton.textContent = adding ? '⏳ 추가 중...' : '＋ 캐릭터 추가';

      const tabs = characters.map((character, i) => makeTab(character, i + 1, character.id === selected.id));
      container.replaceChildren(...tabs, ...(readOnly ? [] : [addButton]));
      if (selected) label.textContent = `선택 슬롯: ${selected.number}번 (${selected.nickname})`;
    },
  };
}

// 캐릭터마다 있는 보스 타이머 탭과 할 일 탭 (docs/할-일 D-1). 공유받은 타이머에는 탭이 없다 (D-25).

export function createContentTabs({ document, onSelect }) {
  const container = document.getElementById('content-tabs');
  const buttons = [...container.querySelectorAll('[data-tab]')];
  const contents = { boss: document.getElementById('boss-tab'), todo: document.getElementById('todo-tab') };
  for (const button of buttons) button.addEventListener('click', () => onSelect(button.dataset.tab));

  return {
    show({ page, selected, showsTodo }) {
      container.hidden = page.kind !== 'mine' || !selected;
      for (const button of buttons) button.setAttribute('aria-pressed', String((button.dataset.tab === 'todo') === showsTodo));
      contents.boss.hidden = showsTodo;
      contents.todo.hidden = !showsTodo;
    },
  };
}

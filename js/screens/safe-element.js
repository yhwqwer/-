// 화면 요소를 만든다. children에 넣은 글자는 HTML로 해석되지 않고 글자로만 보인다 (C-1).

export function makeElement(document, tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

export function makeButton(document, className, label, onClick) {
  const button = makeElement(document, 'button', className, label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

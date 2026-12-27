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

// 새 창으로 여는 링크. url은 부르는 쪽에서 먼저 검사한다 (C-1). javascript: 주소는 누르면 스크립트가 실행된다.
export function makeLink(document, className, url, ...children) {
  const link = makeElement(document, 'a', className, ...children);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

// 그림 이름은 서버가 주는 값이다. 주소를 바꾸는 글자가 없는 이름만 쓴다 (docs/보스-기록-개선 B-14, C-1).
const IMAGE_NAME = /^[a-z0-9-]{1,40}$/;
export const isImageName = (name) => typeof name === 'string' && IMAGE_NAME.test(name);

// 쓸 수 없는 이름이면 빈 배열을 준다. 그림을 불러오지 못하면 지운다.
// folder: 그림 파일이 있는 폴더의 주소
export function makeImage(document, folder, name) {
  if (!isImageName(name)) return [];
  const image = document.createElement('img');
  image.alt = '';
  image.loading = 'lazy';
  image.addEventListener('error', () => image.remove(), { once: true });
  image.src = `${folder}${name}.png`;
  return [image];
}

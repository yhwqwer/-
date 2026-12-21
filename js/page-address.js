// 주소를 보고 어떤 화면을 열지 정한다 (docs/타이머-공유-및-저장/api.md 5장).
//   (없음)               { kind: 'mine' }              내 타이머
//   invite/?code=초대 값   { kind: 'invite', code }      초대 링크
//   timer/?id=타이머 주소   { kind: 'shared', address }   공유받은 타이머
// 값의 모양이 틀리면 null을 넣는다. 잘린 링크일 수 있다.

const SHARE_CODE = /^[A-Za-z0-9]{22}$/;
const readCode = (value) => (SHARE_CODE.test(value ?? '') ? value : null);

// site: 사이트의 첫 주소. 예: https://yhwqwer.github.io/-/
export function readPageAddress(href) {
  const { pathname, searchParams } = new URL(href);
  const folder = pathname.match(/\/(invite|timer)\/(?:index\.html)?$/)?.[1];
  const site = new URL(folder ? '../' : './', href).href;
  if (folder === 'invite') return { site, page: { kind: 'invite', code: readCode(searchParams.get('code')) } };
  if (folder === 'timer') return { site, page: { kind: 'shared', address: readCode(searchParams.get('id')) } };
  return { site, page: { kind: 'mine' } };
}

// 사이트의 첫 주소 뒤에 붙는 부분
export function pagePath({ kind, code, address }) {
  if (kind === 'invite') return `invite/?code=${code ?? ''}`;
  if (kind === 'shared') return `timer/?id=${address ?? ''}`;
  return '';
}

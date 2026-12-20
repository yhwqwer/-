// 디스코드로 보내는 주소를 만들고, 디스코드에서 돌아온 주소를 읽는다 (5.2).
// 공식 문서: https://docs.discord.com/developers/topics/oauth2#authorization-code-grant

// state: 이 브라우저가 시작한 로그인인지 돌아왔을 때 확인할 무작위 값
export function makeLoginAddress({ clientId, siteAddress, state }) {
  const address = new URL('https://discord.com/oauth2/authorize');
  address.search = new URLSearchParams({ response_type: 'code', client_id: clientId, scope: 'identify', state, redirect_uri: siteAddress });
  return address.href;
}

// 디스코드에서 돌아온 것이 아니면 null이다. 읽은 값은 주소에서 바로 지운다.
export function takeLoginReturn({ location, history }) {
  const values = new URLSearchParams(location.search);
  if (!values.has('code') && !values.has('error')) return null;
  history.replaceState(null, '', location.pathname);
  return { state: values.get('state'), code: values.get('code'), cancelled: values.get('error') === 'access_denied' };
}

// 초대 링크와 타이머 주소에 넣는 무작위 값. 채팅 앱이 링크의 끝을 자르지 않도록 영문자와 숫자만 쓴다.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const LENGTH = 22; // 약 131비트. 128비트 이상이어야 한다 (7장).

export function makeShareCode() {
  let code = '';
  while (code.length < LENGTH) {
    // 62로 나눈 나머지를 그냥 쓰면 앞쪽 글자가 더 자주 나온다. 62의 배수(248)를 넘는 값은 버린다.
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH))) {
      if (byte < 248 && code.length < LENGTH) code += LETTERS[byte % LETTERS.length];
    }
  }
  return code;
}

const SHAPE = new RegExp(`^[A-Za-z0-9]{${LENGTH}}$`);

export const isShareCode = (value: unknown): value is string => typeof value === 'string' && SHAPE.test(value);

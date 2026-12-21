// 요청 내용의 크기와 형식을 검사한다.

import { Rejection } from './rejection';

const KB = 1024;
export const NORMAL_SIZE = 10 * KB;
export const IMPORT_SIZE = 20 * KB;

export type Body = Record<string, unknown>;

export async function readBody(request: Request, maxSize = NORMAL_SIZE): Promise<Body> {
  return parseBody(await readText(request, maxSize));
}

// 보내지 않아도 되는 값만 받는 API에 쓴다. 예전 사이트는 이런 요청을 내용 없이 보낸다.
export async function readOptionalBody(request: Request): Promise<Body> {
  const text = await readText(request, NORMAL_SIZE);
  return text === '' ? {} : parseBody(text);
}

function parseBody(text: string): Body {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Rejection('invalid_input', { field: 'body' });
  }
  if (!isObject(body)) throw new Rejection('invalid_input', { field: 'body' });
  return body;
}

export function isObject(value: unknown): value is Body {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4.test(value);
}

// 너무 크면 끝까지 받지 않고 멈춘다.
async function readText(request: Request, maxSize: number) {
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxSize) throw new Rejection('invalid_input', { field: 'body' });
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

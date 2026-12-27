// 보스 이름 끝의 이모지. 예: "파풀라투스 ⏰", "니벨룽겐 🛡️"
const NAME_EMOJI = /^(.*?)\s*(\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]*)$/u;

export function splitName(name) {
  const [, text, emoji] = name.match(NAME_EMOJI) ?? [];
  return text ? { text, emoji } : { text: name, emoji: '' };
}

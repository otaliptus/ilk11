const CHARACTER_MAP: Record<string, string> = {
  ı: "i",
  İ: "I",
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
}

const ASCII_SIMPLE = /^[A-Za-z0-9 ]+$/
const ASCII_ONLY = /^[\x00-\x7F]*$/

export function foldName(input: string): string {
  if (ASCII_SIMPLE.test(input)) {
    const upper = input.toUpperCase()
    return upper.includes("  ") || upper.startsWith(" ") || upper.endsWith(" ")
      ? upper.replace(/\s+/g, " ").trim()
      : upper
  }
  if (ASCII_ONLY.test(input)) {
    return input
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  }
  return input
    .replace(/[ıİßæÆøØłŁđĐ]/g, (character) => CHARACTER_MAP[character])
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function searchKey(input: string): string {
  return foldName(input).replace(/ /g, "")
}

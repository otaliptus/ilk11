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

export function foldName(input: string): string {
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

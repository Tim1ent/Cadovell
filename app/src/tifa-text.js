// Some English transcripts contain lookalike Cyrillic letters inside Latin words.
// Only fold mixed tokens, never standalone words in another script.
const latinEquivalent = {а:'a',е:'e',о:'o',р:'p',с:'c',х:'x',і:'i',А:'A',Е:'E',О:'O',Р:'P',С:'C',Х:'X',І:'I'};
export function tifaInputText(text) {
  return text.replace(/\p{L}+/gu, token => /[A-Za-z]/.test(token)
    ? token.replace(/[аеорсхіАЕОРСХІ]/gu, letter => latinEquivalent[letter])
    : token);
}

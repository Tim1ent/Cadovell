import { tifaInputText } from './tifa-text.js';
import { detectAll } from 'tinyld';
import { appendLyricWord } from './lyrics.js';

const tifaLetters = /^[A-Za-z\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+$/u;
export const ALIGNMENT_LANGUAGES = new Set(['zh','en','ja','ko','es','fr','de','pt','ru','ar','hi','th']);

function textHint(text) {
  const [{lang,accuracy}={},runnerUp] = detectAll(text.slice(0, 4096));
  // Short choruses and names often have several plausible Latin languages.
  return accuracy >= .15 && accuracy >= (runnerUp?.accuracy || 0) * 1.35 ? lang : null;
}

export function referenceLanguageHint(words) {
  const text = words.reduce((text,word)=>word.breakBefore&&text?text+'\n'+word.text:appendLyricWord(text,word),'').normalize('NFC');
  if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  return textHint(text);
}

export function canUseTifa(words, hint = referenceLanguageHint(words || [])) {
  if (!words?.length || words.some(w => !Number.isFinite(w.time))) return false;
  const letters=words.map(w=>tifaInputText(w.text)).join('').normalize('NFKC').replace(/[^\p{L}]/gu,'');
  if (!tifaLetters.test(letters)) return false;
  return !hint || ['en','zh','ja'].includes(hint);
}

// Whisper exposes its actual language tokens in the model config. Filter the
// acoustic language vote by the script in this reference window when possible.
const scriptTests = new Map();
function scriptTest(script) {
  if (!scriptTests.has(script)) {
    const scripts = {Hans:['Han'], Hant:['Han'], Jpan:['Han','Hiragana','Katakana'], Kore:['Hangul','Han']}[script] || [script];
    try { scriptTests.set(script, new RegExp(scripts.map(s => '\\p{Script=' + s + '}').join('|'), 'u')); }
    catch { scriptTests.set(script, /$a/); }
  }
  return scriptTests.get(script);
}

export function whisperLanguageCandidates(words, langToId) {
  const letters = new Map();
  for(const letter of words.map(w=>w.text).join('').normalize('NFC').match(/\p{L}/gu)||[]){
    letters.set(letter,(letters.get(letter)||0)+1);
  }
  const counts=new Map();
  const candidates = Object.entries(langToId).map(([token, id]) => {
    const code = token.slice(2, -2);
    const script = new Intl.Locale(code).maximize().script;
    if(!counts.has(script)){
      let count=0;
      const test=scriptTest(script);
      for(const [letter,n] of letters)if(test.test(letter))count+=n;
      counts.set(script,count);
    }
    return {code, id, matches:counts.get(script)};
  });
  const best = Math.max(0, ...candidates.map(x => x.matches));
  return candidates.filter(x => !best || x.matches >= best * .5);
}

export function chooseWhisperLanguage(words, config, songHint) {
  const candidates = whisperLanguageCandidates(words, config.lang_to_id);
  const localHint = referenceLanguageHint(words);
  const allowed = candidates.filter(x=>ALIGNMENT_LANGUAGES.has(x.code));
  const available = code => allowed.some(x=>x.code===code);
  const code = available(localHint)?localHint:available(songHint)?songHint:allowed.length===1?allowed[0].code:null;
  return {code, candidates:allowed};
}

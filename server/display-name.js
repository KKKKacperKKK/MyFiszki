import { validationError } from './errors.js';

// Keep short or ambiguous words as whole matches. The longer forms can also
// appear inside a username, for example when someone adds a prefix or suffix.
const blockedWords = new Set([
  'chuj', 'chuja', 'chuje', 'chujem', 'chujek', 'huj', 'huja', 'huje',
  'dupa', 'dupy', 'dupek', 'dupku', 'dupkowi', 'dupkow', 'dupki',
  'gowno', 'gowna', 'gownem', 'gowniarz', 'gowniara',
  'jeba', 'jebac', 'jebal', 'jebie', 'jebany', 'jebana', 'jebane', 'jebak',
  'kurw', 'kurwa', 'kurwy', 'kurwe', 'kurwo', 'kurwi', 'kurew',
  'pizda', 'pizdy', 'pizdo', 'pizdzie', 'cipka', 'cipa', 'cipo', 'cipy',
  'fuck', 'fucker', 'fuckers', 'fucking', 'fuk', 'shit', 'shitty',
  'bitch', 'bitches', 'cunt', 'cunts', 'asshole', 'dickhead', 'dick',
]);

const blockedFragments = [
  'chujow', 'hujow', 'gowniar', 'kurwiszon', 'kurwisko', 'skurwysyn',
  'pierdol', 'pojeb', 'zajeb', 'wyjeb', 'jeban', 'odjeb',
  'motherfuck', 'bullshit', 'shithead', 'asshole', 'dickhead',
];

const letterByDigit = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };

function blocked(name) {
  const normal = name
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replaceAll('ł', 'l');
  const simplified = normal.replace(/[013457]/g, digit => letterByDigit[digit]);
  // Keep the unmodified form too so that a trailing number cannot hide a word.
  return [normal, simplified].some(text => {
    const words = text.split(/[^\p{L}]+/u).filter(Boolean);
    const compact = words.join('');
    return words.some(word => blockedWords.has(word)) || blockedWords.has(compact) ||
      blockedFragments.some(fragment => compact.includes(fragment));
  });
}

export function validateDisplayName(value) {
  const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{1,23}$/u.test(name)) {
    throw validationError({ name: 'Podaj pseudonim (2–24 znaki, bez adresu e-mail).' });
  }
  if (blocked(name)) {
    throw validationError({ name: 'Pseudonim zawiera wulgaryzm. Wybierz inną nazwę.' });
  }
  return name;
}

/** Abusive words and phrases rejected without calling the model. Matched on whole words. */
const BLOCKED_WORDS = new Set([
  'fuck',
  'fck',
  'fuk',
  'fucker',
  'fucking',
  'motherfucker',
  'shit',
  'bitch',
  'bastard',
  'asshole',
  'cunt',
  'slut',
  'whore',
  'retard',
  'nigger',
  'nigga',
  'faggot',
  'chutiya',
  'madarchod',
  'bhenchod',
  'behenchod',
  'gandu',
  'harami',
  'randi',
]);

const BLOCKED_PHRASES = ['kill yourself', 'kys', 'i will kill you', 'ill kill you'];

const LOOKALIKES: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

/** Lowercases, removes accents, undoes common character swaps (f*ck, sh1t) and repeated letters. */
function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LOOKALIKES[c]!)
    .replace(/(\p{L})\1{2,}/gu, '$1')
    .replace(/[*#%^&_+.-]/g, '');
}

/** True when the text contains a word or phrase from the local blocklist. */
export function containsBlockedTerm(text: string): boolean {
  const words = normalise(text)
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  if (words.some((w) => BLOCKED_WORDS.has(w))) return true;
  const spaced = ` ${words.join(' ')} `;
  return BLOCKED_PHRASES.some((p) => spaced.includes(` ${p} `));
}

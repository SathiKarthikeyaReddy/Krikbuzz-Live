const NUMBER = /\d+(?:\.\d+)?/g;
/**
 * Spelled-out numbers would slip past the digit check ("one" is left out: it is a common pronoun).
 * A small number word is checked like a digit, so "a six" is fine for a ball that went for 6.
 */
const SMALL_NUMBER_WORDS = [
  'zero',
  '',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const SMALL_NUMBER_WORD = new RegExp(
  `\\b(?:${SMALL_NUMBER_WORDS.filter(Boolean).join('|')})\\b`,
  'gi',
);
/** Words that build bigger numbers ("twenty three", "a hundred") are never accepted. */
const BIG_NUMBER_WORD =
  /\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen)\b/i;

function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map(Number);
}

function spelledNumbersIn(text: string): number[] {
  return (text.match(SMALL_NUMBER_WORD) ?? []).map((w) =>
    SMALL_NUMBER_WORDS.indexOf(w.toLowerCase()),
  );
}

/** Every number that appears anywhere in `facts`, as a number or inside a string such as "3.4". */
export function collectNumbers(facts: unknown, found = new Set<number>()): Set<number> {
  if (typeof facts === 'number') found.add(facts);
  else if (typeof facts === 'string') numbersIn(facts).forEach((n) => found.add(n));
  else if (Array.isArray(facts)) facts.forEach((f) => collectNumbers(f, found));
  else if (facts && typeof facts === 'object')
    Object.values(facts).forEach((f) => collectNumbers(f, found));
  return found;
}

/**
 * True when every number in `text`, in digits or as a word up to nineteen, is present in `facts`
 * and no bigger number is spelled out. This is how the app keeps model output from inventing
 * statistics.
 */
export function isGrounded(text: string, facts: unknown): boolean {
  if (BIG_NUMBER_WORD.test(text)) return false;
  const known = collectNumbers(facts);
  return [...numbersIn(text), ...spelledNumbersIn(text)].every((n) => known.has(n));
}

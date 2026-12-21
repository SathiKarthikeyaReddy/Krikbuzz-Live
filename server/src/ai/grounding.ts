const NUMBER = /\d+(?:\.\d+)?/g;
/** Spelled-out numbers would slip past the digit check ("one" is left out: it is a common pronoun). */
const NUMBER_WORD =
  /\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen)\b/i;

function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map(Number);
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
 * True when every number in `text` is present in `facts` and no number is spelled out in words.
 * This is how the app keeps model output from inventing statistics.
 */
export function isGrounded(text: string, facts: unknown): boolean {
  if (NUMBER_WORD.test(text)) return false;
  const known = collectNumbers(facts);
  return numbersIn(text).every((n) => known.has(n));
}

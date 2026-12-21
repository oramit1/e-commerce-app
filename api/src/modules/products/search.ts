/** Backslash is the ESCAPE character in our ILIKE, so it must be escaped first-class too (P1). */
const LIKE_SPECIAL_CHARACTERS = /[\\%_]/g;

/** Makes `%`, `_` and `\` in user input match literally inside `ILIKE ... ESCAPE '\'`. */
export function escapeLikePattern(term: string): string {
  return term.replace(LIKE_SPECIAL_CHARACTERS, (char) => `\\${char}`);
}

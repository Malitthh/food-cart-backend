export const PASSWORD_LENGTH = Object.freeze({ min: 12, max: 128 });

const FIRST_GUESSES = ['password', 'qwerty', '123456', 'letmein', 'buttercup', 'iloveyou', 'welcome'];
const FEWEST_DIFFERENT_SIGNS = 6;

/**
 * Why somebody else could guess this password, or null. Length does most of the work, so there are no rules
 * about capitals and signs: they lead to "Password1!".
 * @param {string} password @param {{ name: string, email: string }} owner
 */
export function whyWeak(password, { name, email }) {
  const typed = password.toLowerCase();
  if (new Set(typed).size < FEWEST_DIFFERENT_SIGNS) return 'Use more different letters';
  if (FIRST_GUESSES.some((guess) => typed.includes(guess))) return 'This is one of the first guesses';
  const own = [email.split('@')[0], ...name.toLowerCase().split(/\s+/)].filter((word) => word.length >= 4);
  return own.some((word) => typed.includes(word)) ? 'Do not use your own name or email' : null;
}

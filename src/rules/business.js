const WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

/**
 * An Australian Business Number has a check number inside, so a typing mistake shows at once.
 * The rule: https://abr.business.gov.au/Help/AbnFormat
 */
export function isAbn(abn) {
  if (!/^\d{11}$/.test(abn)) return false;
  const digits = [...abn].map(Number);
  digits[0] -= 1;
  return digits.reduce((sum, digit, index) => sum + digit * WEIGHTS[index], 0) % 89 === 0;
}

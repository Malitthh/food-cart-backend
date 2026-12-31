import { randomInt } from 'node:crypto';

// Without I, L, O, U, 0 and 1, which look or sound like another sign on the phone.
const SIGNS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const part = () => Array.from({ length: 4 }, () => SIGNS[randomInt(SIGNS.length)]).join('');

/** Such as FC-7K3F-9QXD. Numbers that count up would tell every customer how many orders we get. */
export const newCode = (kind) => `${kind}-${part()}-${part()}`;

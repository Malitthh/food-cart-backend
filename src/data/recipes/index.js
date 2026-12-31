import { breakfast } from './breakfast.js';
import { dinner } from './dinner.js';
import { lunch } from './lunch.js';

// Our own recipes. Amounts are for one person and a normal portion, peeled and ready for the pan, in g or ml.
// The steps name no amounts, because those change with the number of people.
export const RECIPES = Object.freeze([...breakfast, ...lunch, ...dinner]);

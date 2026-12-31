import * as goods from './goods.js';
import * as orders from './orders.js';
import * as people from './people.js';

/** Every collection of the shop, by the name that services use. */
export const models = Object.freeze({ ...people, ...goods, ...orders });

import * as applications from './applications.js';
import * as notices from './notices.js';
import * as goods from './goods.js';
import * as orders from './orders.js';
import * as people from './people.js';
import * as photos from './photos.js';
import * as ratings from './ratings.js';

/** Every collection of the shop, by the name that services use. */
export const models = Object.freeze({
  ...people,
  ...goods,
  ...orders,
  ...photos,
  ...applications,
  ...notices,
  ...ratings,
});

import { ROLES } from '../../src/access.js';
import { SOLD_FOODS } from '../../src/rules/foods.js';
import { addressInput, productInput } from './data.js';
import * as is from './kinds.js';

/** Row number → an id. All are different, and nothing was ever saved under them. */
export const idOf = (index) => String(index + 1).padStart(24, 'a');
export const lineOf = (index) => ({ productId: idOf(index), quantity: 1 });
export const mealOf = () => ({ recipeId: 'banana-pancakes', people: 2, portion: 'normal' });

const dishOf = (index) => `dish-${String.fromCharCode(97 + index)}`;
export const savedMenu = () => ({ name: 'Sunday', recipeIds: [dishOf(0)], people: 4, portion: 'normal' });

export const NEW_FARM = { city: 'New Farm', postalCode: '4005', pin: { lat: -27.467, lng: 153.05 } };
export const { city: town, ...place } = NEW_FARM;
export const TODAY = '2026-05-01';

// Groups of fields that several endpoints share.
export const PIN = { 'pin.lat': is.degrees(90), 'pin.lng': is.degrees(180) };
export const SUBURB = { city: is.text(2, 60), postalCode: is.postcode, ...PIN };
export const ADDRESS = {
  name: is.text(3, 60),
  phone: is.phone,
  line1: is.text(3, 100),
  line2: is.text(0, 100),
  ...SUBURB,
};
export const CATEGORY = is.choice(
  ...['fruit', 'vegetables', 'berries', 'fish', 'meat', 'dairy-eggs', 'grains-flour', 'spices', 'honey-nuts'],
);
export const PRODUCT = {
  name: is.text(3, 60),
  description: is.longText(10, 500),
  category: CATEGORY,
  unit: is.text(1, 20),
  farmCents: is.money(50, 100_000),
  'bulk.from': is.whole(5, 500),
  'bulk.farmCents': is.money(50, 100_000),
  lowStockAt: is.whole(0, 2_000),
  image: is.image,
  food: is.choice(...SOLD_FOODS),
  packAmount: is.whole(1, 50_000),
};
export const VEHICLE = {
  warehouseId: is.id,
  plate: is.text(4, 12),
  make: is.text(2, 40),
  model: is.text(1, 40),
  type: is.choice('bike', 'van', 'lorry'),
};
export const BUILDING = { name: is.text(3, 60), line1: is.text(3, 100), phone: is.phone };
export const PAGES = { '?page': is.inQuery(100_000), '?pageSize': is.inQuery(48) };
export const SEARCH = { '?q': is.text(0, 100), ...PAGES };
export const STOCK = { ...SEARCH, '?warehouseId': is.id, '?state': is.choice('low', 'empty') };
export const PRODUCT_STATUS = is.choice('draft', 'approved', 'rejected', 'offered', 'declined');
export const TRANSFERS = {
  ...PAGES,
  '?warehouseId': is.id,
  '?status': is.choice('planned', 'on-the-way', 'received', 'cancelled'),
  '?kind': is.choice('farm', 'warehouse'),
};
export const RUNS = {
  ...PAGES,
  '?day': is.day,
  '?status': is.choice('planned', 'driving', 'done'),
  '?warehouseId': is.id,
};
export const LINES = {
  items: is.list(1, 50, lineOf, 'once'),
  'items[].productId': is.id,
  'items[].quantity': is.whole(1, 500),
};
export const ON_THE_ROAD = { ...LINES, 'items[].quantity': is.whole(1, 2_000) };
export const MEALS = {
  'meals[].recipeId': is.recipe,
  'meals[].people': is.whole(1, 20),
  'meals[].portion': is.choice('small', 'normal', 'large'),
};
export const SAVED_MENU = {
  name: is.text(1, 40),
  recipeIds: is.list(1, 12, dishOf, 'once'),
  'recipeIds[]': is.recipe,
  people: MEALS['meals[].people'],
  portion: MEALS['meals[].portion'],
};
export const VERSION = is.whole(1, 1_000_000);
export const REASON = is.longText(3, 200);
export const ROLE = is.choice(...ROLES);
export const inside = (parent, fields) =>
  Object.fromEntries(Object.entries(fields).map(([name, kind]) => [`${parent}.${name}`, kind]));

export const product = () =>
  productInput({ bulk: { from: 10, farmCents: 200 }, food: 'banana', packAmount: 1000 });
export const address = () => addressInput({ pin: NEW_FARM.pin });
export const items = [lineOf(0)];

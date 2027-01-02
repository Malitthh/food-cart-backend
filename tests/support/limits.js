import { UNKNOWN_ID, businessInput, farmInput, uniqueEmail } from './data.js';
import * as is from './kinds.js';
import {
  idOf,
  mealOf,
  savedMenu,
  SAVED_MENU,
  NEW_FARM,
  town,
  place,
  TODAY,
  PIN,
  SUBURB,
  ADDRESS,
  CATEGORY,
  PRODUCT,
  PAGES,
  SEARCH,
  STOCK,
  PRODUCT_STATUS,
  TRANSFERS,
  LINES,
  ON_THE_ROAD,
  MEALS,
  VERSION,
  REASON,
  inside,
  product,
  address,
  items,
} from './limit-groups.js';
import { JOINING_LIMITS } from './joining-limits.js';
import { WORK_LIMITS } from './work-limits.js';

/**
 * What each endpoint accepts, written by hand from the rules of the shop and not read from the code.
 * `as` signs in, and `fresh` does so for every try, where a few wrong tries lock a person out.
 * @type {Record<string, { as?: string, fresh?: boolean, body?: () => object, query?: object, fields: object }>}
 */
export const LIMITS = {
  ...JOINING_LIMITS,
  ...WORK_LIMITS,
  'post /auth/signup': {
    body: () => ({ name: 'Emma Clarke', email: uniqueEmail(), password: 'four quiet green owls' }),
    fields: {
      name: is.text(3, 60),
      email: is.email,
      password: is.newPassword,
      as: is.choice('customer', 'restaurant', 'farmer', 'store', 'driver'),
    },
  },
  'post /auth/login': {
    body: () => ({ email: uniqueEmail(), password: 'four quiet green owls' }),
    fields: { email: is.email, password: is.password(1, 200) },
  },
  'patch /me': {
    as: 'customer',
    body: () => ({ name: 'Emma Clarke', address: address() }),
    fields: { name: is.text(3, 60), phone: is.phoneOrEmpty, ...inside('address', ADDRESS) },
  },
  'post /me/password': {
    as: 'customer',
    fresh: true,
    body: () => ({ current: 'wrong', next: 'four quiet green owls' }),
    fields: { current: is.password(1, 200), next: is.newPassword },
  },
  'post /me/close': {
    as: 'customer',
    fresh: true,
    body: () => ({ password: 'wrong' }),
    fields: { password: is.password(1, 200) },
  },
  'put /me/plus': { as: 'customer', body: () => ({ active: true }), fields: { active: is.yesOrNo } },
  'get /places': { query: { q: 'New' }, fields: { '?q': is.text(2, 60) } },
  'get /warehouses/nearest': {
    query: { city: town, postalCode: '4005' },
    fields: { '?city': is.text(2, 60), '?postalCode': is.postcode },
  },
  'put /farm': {
    as: 'farmer',
    body: () => farmInput({ ...place, favouriteIds: [idOf(0)] }),
    fields: {
      name: is.text(3, 60),
      story: is.longText(20, 800),
      headline: is.text(0, 80),
      favouriteIds: is.list(0, 4, idOf, 'once'),
      'favouriteIds[]': is.id,
      town: is.text(2, 60),
      postalCode: is.postcode,
      ...PIN,
    },
  },
  'put /farm/photos/order': {
    as: 'farmer',
    body: () => ({ ids: [idOf(0)] }),
    fields: { ids: is.list(1, 12, idOf, 'once'), 'ids[]': is.id },
  },
  'patch /farm/photos/{id}': {
    as: 'farmer',
    body: () => ({ caption: 'The orchard' }),
    fields: { caption: is.text(0, 120) },
  },
  'put /business': {
    as: 'restaurant',
    body: businessInput,
    fields: { name: is.text(3, 60), abn: is.abn },
  },
  'get /products': {
    fields: {
      ...SEARCH,
      '?category': CATEGORY,
      '?farm': is.id,
      '?at': is.id,
      '?inStock': is.flag,
      '?sort': is.choice('name', 'price', '-price', 'popular'),
    },
  },
  'get /products/{id}': { fields: { '?at': is.id } },
  'get /products/{id}/reviews': { fields: PAGES },
  'post /products/{id}/reviews': {
    as: 'customer',
    body: () => ({ stars: 5, text: 'Sweet and fresh.' }),
    fields: { stars: is.whole(1, 5), text: is.longText(0, 500) },
  },
  'get /farm/products': { as: 'farmer', fields: { ...SEARCH, '?status': PRODUCT_STATUS } },
  'post /farm/products': { as: 'farmer', body: product, fields: PRODUCT },
  'patch /farm/products/{id}': { as: 'farmer', body: product, fields: PRODUCT },
  'post /farm/products/{id}/accept': {
    as: 'farmer',
    body: () => ({ version: 1 }),
    fields: { version: VERSION, farmCents: is.money(50, 100_000) },
  },
  'post /farm/products/{id}/decline': {
    as: 'farmer',
    body: () => ({ version: 1, reason: 'Not this year' }),
    fields: { version: VERSION, reason: REASON },
  },
  'get /farm/stock': { as: 'farmer', fields: STOCK },
  'get /farm/deliveries': { as: 'farmer', fields: TRANSFERS },
  'post /farm/deliveries': {
    as: 'farmer',
    body: () => ({ warehouseId: UNKNOWN_ID, day: TODAY, items }),
    fields: { warehouseId: is.id, day: is.day, ...ON_THE_ROAD },
  },
  'get /delivery/slots': { query: { warehouseId: UNKNOWN_ID }, fields: { '?warehouseId': is.id } },
  'post /orders/quote': {
    body: () => ({ items, to: NEW_FARM }),
    fields: { ...LINES, ...inside('to', SUBURB) },
  },
  'get /orders': { as: 'customer', fields: PAGES },
  'post /orders': {
    as: 'customer',
    body: () => ({
      items,
      address: address(),
      delivery: { day: TODAY, window: '14-17' },
      way: { kind: 'near', warehouseId: UNKNOWN_ID, fromId: null },
      meals: [mealOf()],
    }),
    fields: {
      ...LINES,
      ...inside('address', ADDRESS),
      'delivery.day': is.day,
      'delivery.window': is.choice('08-11', '11-14', '14-17', '17-20'),
      'way.kind': is.choice('near', 'next', 'transfer'),
      'way.warehouseId': is.id,
      'way.fromId': is.id,
      expectedCents: is.money(0, 1_000_000_000),
      reference: is.text(0, 40),
      meals: is.list(0, 12, mealOf),
      ...MEALS,
    },
  },
  'get /recipes': {
    fields: { '?meal': is.choice('breakfast', 'lunch', 'dinner'), '?vegetarian': is.flag },
  },
  'get /recipes/{name}': {
    fields: {
      '?people': is.inQuery(20),
      '?portion': is.choice('small', 'normal', 'large'),
    },
  },
  'post /me/menus': { as: 'customer', body: savedMenu, fields: SAVED_MENU },
  'put /me/menus/{id}': { as: 'customer', body: savedMenu, fields: SAVED_MENU },
  'post /menus/basket': {
    body: () => ({ meals: [mealOf()] }),
    fields: { meals: is.list(1, 12, mealOf), ...MEALS, at: is.id },
  },
};

import { readFileSync } from 'node:fs';
import { addDays, dayOf, startOf } from '../rules/days.js';
import { CATEGORIES } from '../rules/products.js';
import { createServices } from '../services/index.js';
import { askForMore } from './asking.js';
import { createHistory } from './history.js';
import { createJoining } from './joining.js';
import { createNeighbours } from './neighbours.js';
import { addOffers } from './offers.js';
import { APPLICANTS, DRIVERS, FARMERS, STORES } from './partners.js';
import { addPhotos, alreadyClean } from './photos.js';
import { ADMIN, AT_THE_DOOR, BUYERS, DEMO_PASSWORD, NEIGHBOUR, OPINIONS } from './people.js';

export { DEMO_ACCOUNTS, DEMO_PASSWORD } from './people.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY_OF_NEWS = 24 * HOUR;
const LOW_STOCK_AT = 10;
const HISTORY_DAYS = 28;
const WEEK = 7;

// One after the other, because the demo must come out the same way every time.
async function inTurn(list, work) {
  const results = [];
  for (const [index, item] of list.entries()) results.push(await work(item, index));
  return results;
}

/** Everybody who is here already. The admin comes first, because the admin says yes to the others. */
async function createPeople(services, { store, now }) {
  const { accounts, farms, warehouses, vehicles, memberships, savedMenus } = services;
  const joining = createJoining({ ...services, store, now });
  const admin = await accounts.createUser({ ...ADMIN, password: DEMO_PASSWORD });
  const stores = await inTurn(STORES, async ({ account, store: details, vehicles: own = [] }) => {
    const everything = { ...details, sells: CATEGORIES, coldRoom: true };
    const owner = await joining.welcome(admin, { as: 'store', account, details: everything });
    const cars = await inTurn(own, (car) =>
      vehicles.create(owner, { ...car, warehouseId: owner.warehouseId }),
    );
    return { ...(await warehouses.get(owner.warehouseId)), owner, vehicles: cars };
  });
  const drivers = await inTurn(DRIVERS, async ({ at, account, base, vehicle, valid }) => {
    const user = await joining.welcome(admin, {
      as: 'driver',
      account,
      details: { ...base, ...vehicle },
      valid,
    });
    return { ...user, at, vehicle: (await store.vehicles.findOne({ driverId: user._id })) ?? user };
  });
  const farmers = await inTurn(FARMERS, async ({ key, sells, account, farm, favourites }) => {
    const { name, story, town, postalCode } = farm;
    const details = { name, story, town, postalCode, sells };
    const user = await joining.welcome(admin, { as: 'farmer', account, details });
    await farms.save(user, farm);
    return { key, user, farm, favourites };
  });
  async function addBuyer({ account, door, business, plus, menus = [] }) {
    const { line1, city: town, postalCode } = door;
    const details = { name: business, line1, town, postalCode };
    const user = business
      ? await joining.welcome(admin, { as: 'restaurant', account, details })
      : await accounts.createUser({ ...account, role: 'customer', password: DEMO_PASSWORD });
    if (plus) await memberships.save(user, true);
    await inTurn(menus, (menu) => savedMenus.save(user, menu));
    const address = { name: user.name, phone: user.phone, ...door };
    const { warehouse } = await warehouses.nearest(door);
    return { ...(await accounts.updateProfile(user, { address })), at: warehouse.name };
  }
  const buyers = await inTurn(BUYERS, addBuyer);
  const neighbour = await addBuyer(NEIGHBOUR);
  return { admin, stores, drivers, farmers, buyers, neighbour, joining };
}

/** `farmCents` is what the farmer gets, and `stock` what lies in each warehouse, in the order of STORES. */
const PRODUCTS = JSON.parse(readFileSync(new URL('./products.json', import.meta.url), 'utf8'));

function createProducts(products, farmers) {
  return inTurn(
    PRODUCTS,
    async ({ farm, status = 'approved', rejectionReason, bulk = null, stock, ...input }) => {
      const { user } = farmers.find(({ key }) => key === farm);
      const { _id } = await products.create(user, { ...input, bulk, lowStockAt: LOW_STOCK_AT });
      if (status === 'approved') await products.approve(_id);
      if (status === 'rejected') await products.reject(_id, rejectionReason);
      return { ...(await products.getAny(_id)), wanted: stock };
    },
  );
}

/** A farm chooses from what it sells, so this comes after the products. */
const chooseFavourites = (farms, farmers, made) =>
  inTurn(farmers, ({ user, farm, favourites }) => {
    const idOf = (wanted) => String(made.find(({ name }) => name === wanted)._id);
    return farms.save(user, { ...farm, favouriteIds: favourites.map(idOf) });
  });

/** Old food leaves the shelves. What stays is what products.json says. */
const countShelves = (store, shelves, cast, made) =>
  inTurn(made, ({ _id, wanted }) =>
    inTurn(cast.stores, async ({ _id: warehouseId, owner }, index) => {
      const { quantity } = await store.shelves.findOne({ productId: _id, warehouseId });
      const change = wanted[index] - quantity;
      const reason = change < 0 ? 'Counted, and old food taken out' : 'Counted';
      if (change !== 0) await shelves.correct(owner, _id, { warehouseId, change, reason });
    }),
  );

/** Four weeks of messages would hide what happened today. */
async function forgetOldNews(store, now) {
  while (await store.notices.remove({ at: { $lt: new Date(now.getTime() - DAY_OF_NEWS) } }));
}

/** Every second product that a buyer got has an opinion. */
async function writeReviews({ store, reviews, setClock, buyers }) {
  const received = new Map();
  for (const order of await store.orders.find({ status: 'delivered' }, { sort: { createdAt: 1 } })) {
    const at = order.history.at(-1).at;
    for (const { productId } of order.items)
      received.set(`${order.customer.id} ${productId}`, { order, productId, at });
  }
  const chosen = [...received.values()].filter((_, index) => index % 2 === 0);
  await inTurn(chosen, async ({ order, productId, at }, index) => {
    const buyer = buyers.find(({ _id }) => String(_id) === String(order.customer.id));
    setClock(new Date(at.getTime() + HOUR / 2));
    await reviews.write(buyer, String(productId), OPINIONS[index % OPINIONS.length]);
  });
}

/** Most buyers say something about the store and the driver too. */
async function writeRatings({ store, ratings, setClock, buyers }) {
  const done = await store.orders.find(
    { status: 'delivered', runId: { $ne: null } },
    { sort: { createdAt: 1 } },
  );
  const rated = done.filter((_, index) => index % 4 !== 3);
  await inTurn(rated, async (order, index) => {
    const buyer = buyers.find(({ _id }) => String(_id) === String(order.customer.id));
    setClock(new Date(order.history.at(-1).at.getTime() + HOUR));
    for (const [about, [stars, text]] of Object.entries(AT_THE_DOOR[index % AT_THE_DOOR.length])) {
      await ratings.write(buyer, String(order._id), { about, stars, text });
    }
  });
}

/**
 * Fills an empty store with people, farms, products and four weeks of business.
 * @param {{ store: import('../store/types.js').Store, passwords: { hash: Function }, now: Date,
 *   documentKey?: Buffer }} parts the key that the server opens the papers with
 */
export async function seedDemo({ store, passwords, now, documentKey }) {
  let time = new Date(startOf(addDays(dayOf(now), -HISTORY_DAYS - 7)).getTime() + 9 * HOUR);
  const setClock = (moment) => {
    time = moment;
  };
  // Everybody has the same demo password, so the slow work is done once.
  const passwordHash = await passwords.hash(DEMO_PASSWORD);
  const samePassword = { ...passwords, hash: async () => passwordHash };
  const parts = { store, clock: () => time, passwords: samePassword, pictures: alreadyClean, documentKey };
  const services = createServices(parts);

  const cast = await createPeople(services, { store, now });
  const made = await createProducts(services.products, cast.farmers);
  await chooseFavourites(services.farms, cast.farmers, made);
  await addPhotos({ photos: services.photos, farmers: cast.farmers });
  const forSale = made.filter(({ status }) => status === 'approved');

  const history = createHistory({ services, setClock, cast, products: forSale });
  await history.fillShelves(addDays(dayOf(now), -HISTORY_DAYS - 7));
  const neighbours = createNeighbours({ services, setClock, cast, products: forSale });
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const day = addDays(dayOf(now), -back);
    await history.pastDay(day);
    if (back % WEEK === 2) await neighbours.pastWeek(day);
  }
  await history.fullEvening(now);
  await history.today(now);
  await history.comingDays(now);
  await neighbours.today(now);

  await countShelves(store, services.shelves, cast, forSale);
  await history.goodsOnTheMove(now);
  await askForMore(services, { cast, setClock, now });
  const readers = { store, setClock, buyers: [...cast.buyers, cast.neighbour], ...services };
  await writeReviews(readers);
  await writeRatings(readers);
  await addOffers({ offers: services.offers, cast, setClock, now });
  for (const { ago, ...person } of APPLICANTS) {
    setClock(new Date(now.getTime() - ago * MINUTE));
    await cast.joining.begin(cast.admin, person);
  }
  // One vehicle is in the workshop, so its store sees that state too.
  const [coast] = cast.stores.filter(({ vehicles: [car] }) => car?.type === 'bike');
  await services.vehicles.edit(coast.owner, coast.vehicles[0]._id, { status: 'off-road' });
  await forgetOldNews(store, now);
}

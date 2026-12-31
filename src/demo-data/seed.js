import { readFileSync } from 'node:fs';
import { addDays, dayOf, startOf } from '../rules/days.js';
import { createServices } from '../services/index.js';
import { createHistory } from './history.js';
import { addOffers } from './offers.js';
import { addPhotos, alreadyClean } from './photos.js';
import { BUYERS, DEMO_PASSWORD, FARMERS, OPINIONS, VEHICLES, WAREHOUSES, WORKERS } from './people.js';

export { DEMO_ACCOUNTS, DEMO_PASSWORD } from './people.js';

const HOUR = 60 * 60 * 1000;
const LOW_STOCK_AT = 10;
const HISTORY_DAYS = 28;

// One after the other, because the demo must come out the same way every time.
async function inTurn(list, work) {
  const results = [];
  for (const [index, item] of list.entries()) results.push(await work(item, index));
  return results;
}

async function createPeople({ accounts, farms, warehouses, vehicles, memberships, savedMenus }) {
  const join = (account, role) => accounts.createUser({ ...account, role, password: DEMO_PASSWORD });
  const buildings = await inTurn(WAREHOUSES, (warehouse) => warehouses.create(warehouse));
  const workers = await inTurn(WORKERS, async ({ role, at, ...account }) => ({
    ...(await join(account, role)),
    at,
  }));
  const farmers = await inTurn(FARMERS, async ({ key, account, farm, favourites }) => {
    const user = await join(account, 'farmer');
    await farms.save(user, farm);
    return { key, user, farm, favourites };
  });
  const buyers = await inTurn(BUYERS, async ({ account, door, business, plus, menus = [] }) => {
    const user = await join(account, business ? 'restaurant' : 'customer');
    if (business) await accounts.saveBusiness(user, business);
    if (plus) await memberships.save(user, true);
    await inTurn(menus, (menu) => savedMenus.save(user, menu));
    const address = { name: user.name, phone: user.phone, ...door };
    const { warehouse } = await warehouses.nearest(door);
    return { ...(await accounts.updateProfile(user, { address })), at: warehouse.name };
  });
  const cars = await inTurn(VEHICLES, async ({ at, ...vehicle }) => {
    const { _id } = buildings.find(({ name }) => name === at);
    return { ...(await vehicles.create({ ...vehicle, warehouseId: _id })), at };
  });
  const having = (role) => workers.filter((worker) => worker.role === role);
  const [admin] = having('admin');
  const [employee] = having('employee');
  return {
    admin,
    employee,
    drivers: having('driver'),
    farmers,
    buyers,
    vehicles: cars,
    warehouses: buildings,
  };
}

/** `farmCents` is what the farmer gets, and `stock` what lies in each warehouse, in the order of WAREHOUSES. */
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
    inTurn(cast.warehouses, async ({ _id: warehouseId }, index) => {
      const { quantity } = await store.shelves.findOne({ productId: _id, warehouseId });
      const change = wanted[index] - quantity;
      const reason = change < 0 ? 'Counted, and old food taken out' : 'Counted';
      if (change !== 0) await shelves.correct(cast.employee, _id, { warehouseId, change, reason });
    }),
  );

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

/**
 * Fills an empty store with people, farms, products and four weeks of business.
 * @param {{ store: import('../store/types.js').Store, passwords: { hash: Function }, now: Date }} parts
 */
export async function seedDemo({ store, passwords, now }) {
  let time = new Date(startOf(addDays(dayOf(now), -HISTORY_DAYS - 7)).getTime() + 9 * HOUR);
  const setClock = (moment) => {
    time = moment;
  };
  // Everybody has the same demo password, so the slow work is done once.
  const passwordHash = await passwords.hash(DEMO_PASSWORD);
  const samePassword = { ...passwords, hash: async () => passwordHash };
  const parts = { store, clock: () => time, passwords: samePassword, pictures: alreadyClean };
  const services = createServices(parts);

  const cast = await createPeople(services);
  const made = await createProducts(services.products, cast.farmers);
  await chooseFavourites(services.farms, cast.farmers, made);
  await addPhotos({ photos: services.photos, farmers: cast.farmers });
  const forSale = made.filter(({ status }) => status === 'approved');

  const history = createHistory({ services, setClock, cast, products: forSale });
  await history.fillShelves(addDays(dayOf(now), -HISTORY_DAYS - 7));
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) await history.pastDay(addDays(dayOf(now), -back));
  await history.fullEvening(now);
  await history.today(now);
  await history.comingDays(now);

  await countShelves(store, services.shelves, cast, forSale);
  await history.goodsOnTheMove(now);
  await writeReviews({ store, setClock, buyers: cast.buyers, ...services });
  await addOffers({ offers: services.offers, cast, setClock, now });
  // One vehicle is in the workshop, so the office sees that state too.
  await services.vehicles.edit(cast.vehicles.at(-1)._id, { status: 'off-road' });
}

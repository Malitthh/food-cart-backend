import { RECIPES } from '../data/recipes/index.js';
import { addDays, dayOf, startOf } from '../rules/days.js';
import { WINDOWS, isOpen, startsAt, timesToChoose } from '../rules/delivery.js';
import { PLACES_PER_WINDOW } from '../rules/space.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const ORDERS_PER_WEEKDAY = [6, 4, 4, 5, 7, 8, 7];
const CANCEL_EVERY = 11;
/** Homes only. A restaurant has its own menu. */
const COOKS_EVERY = 4;
const CITY = 'Riverside Fresh';
const COAST = 'Coastline Fresh';
const MONDAY = 1;
const BEFORE_WINDOW = 60;
/** What a farm brings each week to one warehouse, for each of its products. */
const WEEKLY = Object.freeze({ [CITY]: 260, other: 60 });
const [THURSDAY, FRIDAY] = [4, 5];
/** A customer can choose a day this far away, and people do. Farmers plan further. */
const BOOKED_DAYS = Object.freeze([2, 3]);
const FARMER_VISITS = 2;
/** Minutes that the newest orders have waited for the store. The first one waits too long, so an admin hears of it. */
const UNANSWERED = Object.freeze([95, 24, 16, 7]);

const after = (moment, minutes) => new Date(moment.getTime() + minutes * MINUTE);
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** People take the first time they can get. */
const firstOpen = (moment) => timesToChoose(moment).find((time) => isOpen(time, moment));

/**
 * Lives through some weeks of the shop: every order, run and payout goes through the same services as a real one.
 * So the demo can never show something that the rules do not allow.
 *
 * @param {object} parts
 * @param {ReturnType<typeof import('../services/index.js').createServices>} parts.services
 * @param {(moment: Date) => void} parts.setClock
 * @param {{ admin: any, stores: any[], drivers: any[], farmers: any[], buyers: any[], neighbour: any }} parts.cast
 * @param {any[]} parts.products
 */
export function createHistory({ services, setClock, cast, products }) {
  const { menus, orders, runs, payouts, transfers } = services;
  const inBrisbane = cast.buyers.filter(({ at }) => at === CITY);
  /** They have a van of their own. Who walks or cycles takes single jobs instead. */
  const vansAt = (name) => cast.drivers.filter(({ at, ride }) => at === name && ride === 'van');
  const ownerOf = ({ name }) => cast.stores.find((one) => one.name === name).owner;
  const homes = inBrisbane.filter(({ business }) => !business);
  let count = 0;
  let shared = null;

  function chooseItems(buyer, index) {
    const lines = Array.from({ length: 2 + (index % 4) }, (_, line) => {
      const product = products[(index * 5 + line * 7) % products.length];
      const few = 1 + ((index + line) % 3);
      const many = 12 + ((index + line) % 4) * 10;
      return [String(product._id), buyer.business ? many : few];
    });
    return [...new Map(lines)].map(([productId, quantity]) => ({ productId, quantity }));
  }

  /** Somebody picks a dish, and the menu picks the packs. */
  async function cook(buyer, index) {
    const { id: recipeId } = RECIPES[(index / COOKS_EVERY) % RECIPES.length];
    const meals = [{ recipeId, people: 2 + (index % 3), portion: 'normal' }];
    const { items } = await menus.basket(buyer, { meals, at: null });
    return {
      meals,
      items: items.map(({ product, quantity }) => ({ productId: String(product._id), quantity })),
    };
  }

  function addressOf({ address: { name, phone, line1, line2, city, postalCode } }) {
    return { name, phone, line1, line2, city, postalCode };
  }

  async function order(moment, { delivery = firstOpen(moment), buyers = cast.buyers } = {}) {
    setClock(moment);
    const buyer = buyers[count % buyers.length];
    count += 1;
    const reference = buyer.business ? `CP-${1000 + count}` : '';
    const cooks = !buyer.business && count % COOKS_EVERY === 0;
    const chosen = cooks ? await cook(buyer, count) : { items: chooseItems(buyer, count), meals: [] };
    const request = { ...chosen, address: addressOf(buyer), delivery, reference };
    const { order: placed } = await orders.checkout(buyer, request, `demo-order-${count}`);
    return { placed, buyer };
  }

  async function accept(placed, moment) {
    setClock(moment);
    await orders.changeStatus(ownerOf(placed.warehouse), placed._id, { status: 'processing' });
  }

  const plan = (placed, driver, vehicle = driver.vehicle) =>
    runs.plan(ownerOf(placed[0].warehouse), {
      ...placed[0].delivery,
      driverId: driver._id,
      vehicleId: vehicle._id,
      orderIds: placed.map(({ _id }) => _id),
    });

  /** Finishes the stops for which there is a time. @param {Date[]} times */
  async function drive(run, driver, start, times) {
    setClock(start);
    await runs.start(driver, run._id);
    for (const [stop, moment] of times.entries()) {
      setClock(moment);
      await runs.finishStop(driver, run._id, { stop });
    }
  }

  /** Load before the window opens, knock on doors inside it. */
  const normalTimes = ({ stops }, start) =>
    stops.map((_stop, index) => after(start, index === 0 ? 25 : BEFORE_WINDOW + 5 + index * 15));

  async function bring({ user, warehouse, day, quantity }) {
    const own = products.filter((product) => String(product.farmId) === String(user._id));
    if (own.length === 0) return null;
    const items = own.map(({ _id }) => ({ productId: String(_id), quantity }));
    return transfers.announce(user, { warehouseId: String(warehouse._id), day, items });
  }

  /** Every farm brings its goods, and somebody at the door counts them. */
  async function fillShelves(day) {
    for (const { user } of cast.farmers) {
      for (const warehouse of cast.stores) {
        setClock(after(startOf(day), 4 * 60));
        const quantity = WEEKLY[warehouse.name] ?? WEEKLY.other;
        const transfer = await bring({ user, warehouse, day, quantity });
        if (!transfer) continue;
        setClock(after(startOf(day), 6 * 60));
        const items = transfer.items.map(({ productId }) => ({ productId: String(productId), quantity }));
        await transfers.receive(warehouse.owner, String(transfer._id), { items });
      }
    }
  }

  /** Once a week the store in the city sends some stock to one of the others. It is on the road for a night. */
  async function shareStock(day) {
    const [from, ...others] = cast.stores;
    const to = others[Math.floor(Date.parse(day) / (7 * 24 * HOUR)) % others.length];
    const items = [0, 1, 2].map((index) => ({ productId: String(products[index * 9]._id), quantity: 8 }));
    setClock(after(startOf(day), 13 * 60));
    const ids = { fromId: String(from._id), toId: String(to._id) };
    const { _id } = await transfers.plan(from.owner, { ...ids, items });
    await transfers.send(from.owner, String(_id));
    return { id: String(_id), items, to };
  }

  async function receiveShare(day, { id, items, to }) {
    setClock(after(startOf(day), 7 * 60));
    await transfers.receive(to.owner, id, { items });
  }

  async function payEverybody(day) {
    setClock(after(startOf(day), 5 * 60));
    for (const { payee, payCents } of await payouts.list())
      await payouts.record(cast.admin, payee.id, { kind: payee.kind, expectedCents: payCents });
  }

  /** One finished day: people order, stores accept, drivers bring the food. */
  async function pastDay(day) {
    if (weekday(day) === MONDAY) {
      await payEverybody(day);
      await fillShelves(day);
    }
    if (weekday(day) === FRIDAY && shared) await receiveShare(day, shared);
    if (weekday(day) === THURSDAY) shared = await shareStock(day);
    const accepted = [];
    const total = ORDERS_PER_WEEKDAY[weekday(day)];
    for (let turn = 0; turn < total; turn += 1) {
      const moment = after(startOf(day), 6 * 60 + 30 + Math.floor((turn * 9 * 60) / total));
      const { placed, buyer } = await order(moment);
      if (count % CANCEL_EVERY === 0) {
        setClock(after(moment, 10));
        await orders.cancelOwn(buyer, placed._id);
      } else {
        await accept(placed, after(moment, 15));
        accepted.push(placed);
      }
    }
    const loads = Map.groupBy(accepted, (one) => `${one.delivery.window} ${one.warehouse.name}`);
    for (const key of [...loads.keys()].sort()) {
      const own = loads.get(key);
      const [{ delivery, warehouse }] = own;
      const drivers = vansAt(warehouse.name);
      const driver = drivers[WINDOWS.indexOf(delivery.window) % drivers.length];
      const start = after(startsAt(delivery), -BEFORE_WINDOW);
      setClock(after(start, -5));
      const run = await plan(own, driver);
      await drive(run, driver, start, normalTimes(run, start));
    }
  }

  /** What a visitor finds today: a van on the road, a run for tomorrow, and orders that wait for somebody. */
  async function today(now) {
    const day = dayOf(now);
    const yesterdayEvening = after(startOf(day), -4 * 60);
    const begun = WINDOWS.findLast((name) => startsAt({ day, window: name }) <= now);
    const window = begun ?? WINDOWS[0];
    const [driver] = vansAt(CITY);
    const [{ vehicles }] = cast.stores;

    const onTheRoad = [];
    for (let index = 0; index < 3; index += 1) {
      const moment = after(yesterdayEvening, index * 20);
      const { placed } = await order(moment, { delivery: { day, window }, buyers: inBrisbane });
      await accept(placed, after(moment, 15));
      onTheRoad.push(placed);
    }
    const run = await plan(onTheRoad, driver, vehicles[0]);
    // Two homes are left. Nothing may lie in the future, and a run cannot start on the day before.
    const opens = startsAt({ day, window }).getTime();
    const start = new Date(Math.max(startOf(day).getTime(), Math.min(opens - HOUR, now.getTime() - HOUR)));
    const loaded = new Date((start.getTime() + Math.min(opens, now.getTime())) / 2);
    const knocked = new Date((opens + Math.min(now.getTime(), opens + 3 * HOUR - MINUTE)) / 2);
    const times = begun ? [loaded, ...run.stops.slice(1, -2).map(() => knocked)] : [loaded];
    await drive(run, driver, start, times);

    const tomorrow = { day: addDays(day, 1), window: '08-11' };
    const planned = [];
    for (let index = 0; index < 8; index += 1) {
      const early = index < 4;
      const moment = after(now, early ? -30 * (9 - index) : -UNANSWERED[index - 4]);
      const { placed } = await order(moment, early ? { delivery: tomorrow, buyers: inBrisbane } : {});
      if (early) await accept(placed, after(moment, 5));
      if (index < 2) planned.push(placed);
    }
    setClock(now);
    await plan(planned, driver);
  }

  /** Planned runs, orders that still wait for one, and farmers who told us when they come. */
  async function comingDays(now) {
    const day = dayOf(now);
    const drivers = vansAt(CITY);
    for (const [index, ahead] of BOOKED_DAYS.entries()) {
      for (const [turn, window] of ['08-11', '14-17'].entries()) {
        const delivery = { day: addDays(day, ahead), window };
        const placed = [];
        for (let done = 0; done < 3; done += 1) {
          const moment = after(now, -28 + 6 * (index * 2 + turn) + done);
          placed.push((await order(moment, { delivery, buyers: inBrisbane })).placed);
          if (done < 2) await accept(placed[done], after(moment, 1));
        }
        if (turn === 0) await plan(placed.slice(0, 2), drivers[index % drivers.length]);
      }
    }
    setClock(now);
    for (const [index, { user }] of cast.farmers.entries()) {
      for (let visit = 0; visit < FARMER_VISITS; visit += 1) {
        const warehouse = cast.stores[(index + visit) % cast.stores.length];
        await bring({ user, warehouse, day: addDays(day, 2 + index + visit * 6), quantity: 40 });
      }
    }
  }

  /** The Gold Coast has no strawberries. A customer there waits one night for them, and a farmer is on the way. */
  async function goodsOnTheMove(now) {
    setClock(after(now, -4));
    const buyer = cast.buyers.find((one) => one.at === COAST);
    const items = ['Farm Strawberry', 'Full Cream Milk'].map((name) => ({
      productId: String(products.find((product) => product.name === name)._id),
      quantity: 2,
    }));
    const { city, postalCode } = buyer.address;
    const { ways } = await orders.quote(buyer, { items, to: { city, postalCode } });
    const chosen = ways.find(({ kind }) => kind === 'transfer');
    const [{ day, windows }] = chosen.days;
    await orders.checkout(
      buyer,
      {
        items,
        meals: [],
        address: addressOf(buyer),
        delivery: { day, window: windows.at(-1).window },
        way: { kind: 'transfer', warehouseId: chosen.warehouse.id, fromId: chosen.from.id },
        reference: '',
      },
      'demo-transfer',
    );
    const warehouse = cast.stores.find(({ name }) => name === COAST);
    await bring({ user: cast.farmers[1].user, warehouse, day: addDays(dayOf(now), 1), quantity: 40 });
    setClock(now);
  }

  /** Everybody wants one evening. So a visitor sees a full delivery time, and the store can plan a full lorry. */
  async function fullEvening(now) {
    const delivery = { day: addDays(dayOf(now), 2), window: '17-20' };
    for (let index = 0; index < PLACES_PER_WINDOW; index += 1) {
      const day = addDays(dayOf(now), index % 2 === 0 ? -2 : -1);
      const moment = after(startOf(day), 9 * 60 + index * 25);
      const { placed } = await order(moment, { delivery, buyers: homes });
      await accept(placed, after(moment, 15));
    }
  }

  return { fillShelves, pastDay, today, comingDays, fullEvening, goodsOnTheMove };
}

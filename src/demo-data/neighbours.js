import { addDays, dayOf, startOf } from '../rules/days.js';
import { startsAt } from '../rules/delivery.js';

const MINUTE = 60 * 1000;
const WALKER = 'mia@foodcart.example';
const AFTERNOON = '14-17';
/** A few things each time, never more than one person can carry. */
const BAGS = Object.freeze([
  ['Full Cream Milk', 'Cavendish Banana', 'Sourdough Bread'],
  ['Full Cream Milk', 'Cherry Vine Tomato', 'Free Range Eggs'],
  ['Full Cream Milk', 'Sourdough Bread', 'Pink Lady Apple'],
]);

const after = (moment, minutes) => new Date(moment.getTime() + minutes * MINUTE);

/** Somebody who cannot carry her shopping any more, and a neighbour without a car who earns a little with it. */
export function createNeighbours({ services, setClock, cast, products }) {
  const { jobs, orders, runs } = services;
  const { neighbour } = cast;
  const walker = cast.drivers.find(({ email }) => email === WALKER);
  const [{ owner }] = cast.stores;
  let count = 0;

  async function order(moment, delivery) {
    setClock(moment);
    const items = BAGS[count % BAGS.length].flatMap((name) => {
      const product = products.find((one) => one.name === name);
      return product ? [{ productId: String(product._id), quantity: 1 }] : [];
    });
    count += 1;
    const { name, phone, line1, line2, city, postalCode } = neighbour.address;
    const address = { name, phone, line1, line2, city, postalCode };
    const request = { items, meals: [], address, delivery, reference: '' };
    const { order: placed } = await orders.checkout(neighbour, request, `demo-neighbour-${count}`);
    setClock(after(moment, 6));
    await orders.changeStatus(owner, placed._id, { status: 'processing' });
    return placed;
  }

  return {
    /** One finished order: she orders in the morning, and Mia walks over with it in the afternoon. */
    async pastWeek(day) {
      const opens = startsAt({ day, window: AFTERNOON });
      const placed = await order(after(startOf(day), 8 * 60), { day, window: AFTERNOON });
      setClock(after(opens, -120));
      const run = await jobs.take(walker, placed._id);
      setClock(after(opens, -15));
      await runs.start(walker, run._id);
      for (const [stop] of run.stops.entries()) {
        setClock(after(opens, -10 + stop * 22));
        await runs.finishStop(walker, run._id, { stop });
      }
    },

    /** An open job, so a visitor sees what somebody on foot is offered. */
    async today(now) {
      await order(after(now, -12), { day: addDays(dayOf(now), 1), window: AFTERNOON });
      setClock(now);
    },
  };
}

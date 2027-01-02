import { randomBytes } from 'node:crypto';
import { conflict, invalidField } from '../errors.js';
import { findPlace } from '../rules/places.js';

const NOBODY = 'Closed account';
const BUYERS = Object.freeze(['customer', 'restaurant']);
const DONE = Object.freeze(['delivered', 'cancelled']);

/**
 * The right to be forgotten. What was sold and for how much must stay, because the books need it.
 * Who bought it, and where that person lives, goes.
 */
export function createClosingService({ store, passwords, photos, applications, notices }) {
  /** The suburb stays, with its middle instead of the door. */
  function withoutDoor({ city, postalCode }) {
    const { lat, lng } = findPlace(city, postalCode);
    return { name: NOBODY, phone: '-', line1: '-', line2: '', city, postalCode, lat, lng };
  }

  async function forgetOrder(tx, order, email) {
    const history = order.history.map((step) =>
      BUYERS.includes(step.by.role) ? { ...step, by: { ...step.by, name: NOBODY } } : step,
    );
    const customer = { ...order.customer, name: NOBODY, email };
    const address = withoutDoor(order.address);
    await tx.orders.update({ _id: order._id }, { $set: { customer, address, history, reference: '' } });
    if (!order.runId) return;
    const run = await tx.runs.findOne({ _id: order.runId });
    const isTheirs = (stop) =>
      stop.kind === 'home' && stop.orders.some(({ id }) => String(id) === String(order._id));
    const stops = run.stops.map((stop) => (isTheirs(stop) ? { ...stop, ...address } : stop));
    await tx.runs.update({ _id: run._id }, { $set: { stops } });
  }

  return {
    async close(user, { password }) {
      if (!(await passwords.verify(password, user.passwordHash))) {
        throw invalidField('password', 'This is not your password');
      }
      const passwordHash = await passwords.hash(randomBytes(32).toString('base64url'));
      const email = `closed-${user._id}@freshbee.invalid`;
      await store.transaction(async (tx) => {
        const orders = await tx.orders.find({ 'customer.id': user._id });
        if (orders.some(({ status }) => !DONE.includes(status))) {
          throw conflict('Something is still on its way to you. Close the account when it has arrived.');
        }
        for (const order of orders) await forgetOrder(tx, order, email);
        for (const { _id } of await tx.reviews.find({ customerId: user._id })) {
          await tx.reviews.update({ _id }, { $set: { author: 'A customer' } });
        }
        // An admin can make a farmer a customer. The photos of that farm are still here then.
        await photos.removeAll(tx, user._id);
        await applications.removeAll(tx, user._id);
        await notices.removeAll(tx, user._id);
        const gone = {
          name: NOBODY,
          email,
          passwordHash,
          phone: '',
          address: null,
          business: null,
          favourites: [],
          menus: [],
          active: false,
          base: null,
        };
        await tx.users.update({ _id: user._id }, { $set: gone, $inc: { sessionVersion: 1 } });
      });
    },
  };
}

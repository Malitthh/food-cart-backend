import { AppError, invalidField } from '../errors.js';
import { ORDERS_PER_WINDOW, isOnTheList, isOpen, slotId, timesToChoose } from '../rules/delivery.js';
import { isDuplicate } from '../store/types.js';

/** Places in the delivery times. A place is taken and given back in the same transaction as the order. */
export function createDeliveryService({ store, clock }) {
  async function ensureSlot(_id) {
    if (await store.deliverySlots.findOne({ _id })) return;
    await store.deliverySlots.insert({ _id, taken: 0 }).catch((error) => {
      if (!isDuplicate(error)) throw error;
    });
  }

  return {
    async list() {
      const now = clock();
      const times = timesToChoose(now);
      const slots = await store.deliverySlots.find({ _id: { $in: times.map(slotId) } });
      const taken = new Map(slots.map((slot) => [slot._id, slot.taken]));
      const days = Map.groupBy(times, (time) => time.day);
      return [...days].map(([day, own]) => ({
        day,
        windows: own.map((time) => {
          const left = ORDERS_PER_WINDOW - (taken.get(slotId(time)) ?? 0);
          return { window: time.window, left, open: left > 0 && isOpen(time, now) };
        }),
      }));
    },

    /** Before the transaction: refuses a wrong time, and makes the row that buyers will compete for. */
    async prepare(time) {
      const now = clock();
      if (!isOnTheList(time, now) || !isOpen(time, now)) {
        throw invalidField('delivery', 'Choose a delivery time that is still open');
      }
      await ensureSlot(slotId(time));
    },

    async take(tx, time) {
      const free = { _id: slotId(time), taken: { $lt: ORDERS_PER_WINDOW } };
      if (await tx.deliverySlots.update(free, { $inc: { taken: 1 } })) return;
      throw new AppError('SLOT_FULL', 'This delivery time is full. Please choose another one.');
    },

    giveBack: (tx, time) => tx.deliverySlots.update({ _id: slotId(time) }, { $inc: { taken: -1 } }),
  };
}

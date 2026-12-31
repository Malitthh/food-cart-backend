import { AppError, invalidField } from '../errors.js';
import { isOnTheList, isOpen, slotId, timesToChoose } from '../rules/delivery.js';
import { PLACES_PER_WINDOW } from '../rules/space.js';
import { isDuplicate } from '../store/types.js';

// Enough to say "only 2 left". More would tell everybody how full our day is.
const FEW = 3;

/** Places in the delivery times. A place is taken and given back in the same transaction as the order. */
export function createDeliveryService({ store, clock }) {
  async function ensureSlot(_id) {
    if (await store.deliverySlots.findOne({ _id })) return;
    await store.deliverySlots.insert({ _id, taken: 0 }).catch((error) => {
      if (!isDuplicate(error)) throw error;
    });
  }

  return {
    /**
     * @param {{ warehouse: { id: string }, km: number, transferKm: number | null }} way
     * @param {number} places how much room the basket needs
     */
    async list(way, places = 1) {
      const now = clock();
      const times = timesToChoose(now, way);
      const idOf = (time) => slotId(way.warehouse.id, time);
      const slots = await store.deliverySlots.find({ _id: { $in: times.map(idOf) } });
      const taken = new Map(slots.map((slot) => [slot._id, slot.taken]));
      const days = Map.groupBy(times, (time) => time.day);
      return [...days].map(([day, own]) => ({
        day,
        windows: own.map((time) => {
          const left = PLACES_PER_WINDOW - (taken.get(idOf(time)) ?? 0);
          return {
            window: time.window,
            left: Math.min(left, FEW),
            open: left >= places && isOpen(time, now, way),
          };
        }),
      }));
    },

    /** Before the transaction: refuses a wrong time, and makes the row that buyers will compete for. */
    async prepare(time, way) {
      const now = clock();
      if (!isOnTheList(time, now, way) || !isOpen(time, now, way)) {
        throw invalidField('delivery', 'Choose a delivery time that is still open');
      }
      await ensureSlot(slotId(way.warehouse.id, time));
    },

    async take(tx, warehouseId, time, places) {
      const free = { _id: slotId(warehouseId, time), taken: { $lte: PLACES_PER_WINDOW - places } };
      if (await tx.deliverySlots.update(free, { $inc: { taken: places } })) return;
      throw new AppError(
        'SLOT_FULL',
        'This delivery time has no room for the order. Please choose another one.',
      );
    },

    giveBack: (tx, { warehouse, delivery, places }) =>
      tx.deliverySlots.update({ _id: slotId(warehouse.id, delivery) }, { $inc: { taken: -places } }),
  };
}

import { idAndName, placeView } from './views.js';

/** Every entry has these, so one page can draw them all. */
const common = ({ kind, day, window = null, _id, number = null, status = null }) => ({
  kind,
  day,
  window,
  id: _id ? String(_id) : null,
  number,
  status,
});

/** Who gets it, where and for how much is on the page of the thing itself, which asks who is reading. */
const VIEWS = Object.freeze({
  run: (run) => ({
    warehouse: placeView(run.warehouse),
    driver: idAndName(run.driver),
    plate: run.vehicle.plate,
    homes: run.stops.filter(({ kind }) => kind === 'home').length,
    km: run.km,
  }),
  order: ({ totalCents }) => ({ totalCents }),
  orders: ({ byStatus, withoutRun }) => ({ byStatus, withoutRun }),
  transfer: ({ from, to, items }) => ({
    from: { kind: from.kind, ...placeView(from) },
    warehouse: placeView(to),
    products: items.length,
  }),
  payout: ({ farm, cents }) => ({ farm: idAndName(farm), cents }),
});

export const calendarView = ({ from, to, entries }) => ({
  from,
  to,
  entries: entries.map((entry) => ({ ...common(entry), ...VIEWS[entry.kind](entry) })),
});

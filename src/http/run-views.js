import { idAndName, placeView } from './views.js';

export const driverView = (user) => ({ id: String(user._id), name: user.name });

const stopView = (stop) => ({
  kind: stop.kind,
  name: stop.name,
  phone: stop.phone,
  line1: stop.line1,
  line2: stop.line2,
  city: stop.city,
  postalCode: stop.postalCode,
  lat: stop.lat,
  lng: stop.lng,
  orders: stop.orders.map(({ id, number, items }) => ({
    id: String(id),
    number,
    items: items.map(({ name, unit, quantity }) => ({ name, unit, quantity })),
  })),
  cashCents: stop.cashCents ?? null,
  doneAt: stop.doneAt && stop.doneAt.toISOString(),
});

/** The driver sees what to collect at a door, but no prices and no emails. */
export const runView = (run) => ({
  id: String(run._id),
  number: run.number,
  day: run.day,
  window: run.window,
  warehouse: placeView(run.warehouse),
  driver: idAndName(run.driver),
  vehicle: { id: String(run.vehicle.id), plate: run.vehicle.plate, type: run.vehicle.type },
  status: run.status,
  km: run.km,
  stops: run.stops.map(stopView),
  createdAt: run.createdAt.toISOString(),
});

const HIDDEN = { name: null, phone: null, line1: null, line2: null, lat: null, lng: null };

/** A driver needs an address on the way there. When the run is over, the doors are gone from the phone. */
export const driverRunView = (run) => {
  const view = runView(run);
  if (run.status !== 'done') return view;
  return { ...view, stops: view.stops.map((stop) => (stop.kind === 'home' ? { ...stop, ...HIDDEN } : stop)) };
};

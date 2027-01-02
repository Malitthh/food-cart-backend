import { planHomes, roadKm } from '../rules/route.js';

const toItem = ({ name, unit, quantity }) => ({ name, unit, quantity });
const toLoad = ({ _id, number, items }) => ({ id: _id, number, items: items.map(toItem) });

/** Where the driver loads everything. */
const warehouseStop = (orders, { name, phone, line1, town, postalCode, lat, lng }) => ({
  kind: 'warehouse',
  name,
  phone,
  line1,
  city: town,
  postalCode,
  lat,
  lng,
  orders: orders.map(toLoad),
});

/** One stop for each door, also when the same door ordered twice. */
function homeStops(orders) {
  const doors = Map.groupBy(orders, ({ address }) => JSON.stringify(address));
  return [...doors.values()].map((own) => ({
    kind: 'home',
    ...own[0].address,
    // Homes pay at the door, so the driver must know how much.
    cashCents: own.reduce((sum, { totalCents }) => sum + totalCents, 0),
    orders: own.map(toLoad),
  }));
}

/** The whole way of a run: first the store, then every door in a good order. */
export function wayOf(warehouse, orders) {
  const stops = [warehouseStop(orders, warehouse), ...planHomes(warehouse, homeStops(orders))];
  return {
    stops,
    km: roadKm(stops),
    payCents: orders.reduce((sum, { driverCents }) => sum + driverCents, 0),
  };
}

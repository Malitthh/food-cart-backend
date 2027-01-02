import { needsPlate } from '../rules/space.js';

const placeOf = ({ town, postalCode, lat, lng }) => ({ town, postalCode, lat, lng });

/** What an approval makes: the thing that this person brings to Freshbee, and what the account keeps of it. */
export const OPENING = Object.freeze({
  async restaurant(_tx, { name }, { abn, name: business, phone, line1, town, postalCode, lat, lng }) {
    const address = { name, phone, line1, line2: '', city: town, postalCode, lat, lng };
    return { business: { name: business, abn }, address };
  },
  async farmer(tx, { _id }, { name, story, ...details }) {
    await tx.farms.insert({ _id, name, story, ...placeOf(details) });
    return {};
  },
  async store(tx, _user, { name, phone, line1, ...details }) {
    const row = { name, phone, line1, ...placeOf(details), active: true };
    return { warehouseId: (await tx.warehouses.insert(row))._id };
  },
  async driver(tx, { _id }, { ride, plate, make, model, ...details }) {
    if (needsPlate(ride)) {
      const own = { driverId: _id, warehouseId: null, type: ride, plate, make, model };
      await tx.vehicles.insert({ ...own, status: 'free' });
    }
    return { ride, base: placeOf(details) };
  },
});

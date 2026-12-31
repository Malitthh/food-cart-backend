import { UNKNOWN_ID, uniqueEmail, vehicleInput, warehouseInput } from './data.js';
import * as is from './kinds.js';
import {
  idOf,
  place,
  TODAY,
  PIN,
  PRODUCT,
  VEHICLE,
  BUILDING,
  PAGES,
  SEARCH,
  STOCK,
  PRODUCT_STATUS,
  TRANSFERS,
  RUNS,
  LINES,
  ON_THE_ROAD,
  REASON,
  ROLE,
  product,
  items,
} from './limit-groups.js';

/** What our own people send. See limits.js for how to read it. */
export const WORK_LIMITS = {
  'get /staff/products': { as: 'employee', fields: { ...SEARCH, '?status': PRODUCT_STATUS } },
  'post /staff/products': {
    as: 'employee',
    body: () => ({ farmId: UNKNOWN_ID, ...product() }),
    fields: { farmId: is.id, ...PRODUCT },
  },
  'patch /staff/products/{id}': { as: 'employee', body: product, fields: PRODUCT },
  'post /staff/products/{id}/reject': {
    as: 'employee',
    body: () => ({ reason: 'Too dark' }),
    fields: { reason: REASON },
  },
  'post /staff/products/{id}/stock': {
    as: 'employee',
    body: () => ({ warehouseId: UNKNOWN_ID, change: 1, reason: 'Counted' }),
    fields: {
      warehouseId: is.id,
      change: is.whole(
        -2_000,
        2_000,
        'Enter a whole number from -2,000 to 2,000. Enter a bigger change in steps',
      ),
      reason: REASON,
    },
  },
  'get /staff/photos': {
    as: 'employee',
    fields: { ...PAGES, '?status': is.choice('draft', 'approved', 'rejected') },
  },
  'post /staff/photos/{id}/reject': {
    as: 'employee',
    body: () => ({ reason: 'Too dark' }),
    fields: { reason: REASON },
  },
  'get /staff/stock': { as: 'employee', fields: STOCK },
  'get /staff/transfers': { as: 'employee', fields: TRANSFERS },
  'post /staff/transfers': {
    as: 'employee',
    body: () => ({ fromId: idOf(0), toId: idOf(1), items }),
    fields: { fromId: is.id, toId: is.id, ...ON_THE_ROAD },
  },
  'post /staff/transfers/{id}/receive': {
    as: 'employee',
    body: () => ({ items }),
    fields: { ...LINES, 'items[].quantity': is.whole(0, 100_000) },
  },
  'get /staff/orders': {
    as: 'employee',
    fields: {
      ...SEARCH,
      '?status': is.choice('pending', 'processing', 'shipped', 'delivered', 'cancelled'),
      '?day': is.day,
      '?warehouseId': is.id,
      '?waiting': is.flag,
    },
  },
  'post /staff/orders/{id}/status': {
    as: 'employee',
    body: () => ({ status: 'processing' }),
    fields: { status: is.choice('processing', 'cancelled') },
  },
  'get /staff/summary': { as: 'employee', fields: { '?warehouseId': is.id } },
  'get /staff/runs': { as: 'employee', fields: RUNS },
  'post /staff/runs': {
    as: 'employee',
    body: () => ({
      day: TODAY,
      window: '14-17',
      driverId: UNKNOWN_ID,
      vehicleId: UNKNOWN_ID,
      orderIds: [idOf(0)],
    }),
    fields: {
      day: is.day,
      window: is.choice('08-11', '11-14', '14-17', '17-20'),
      driverId: is.id,
      vehicleId: is.id,
      orderIds: is.list(1, 16, idOf, 'once'),
      'orderIds[]': is.id,
    },
  },
  'get /driver/runs': { as: 'driver', fields: RUNS },
  'post /driver/runs/{id}/stops': {
    as: 'driver',
    body: () => ({ stop: 0 }),
    fields: { stop: is.whole(0, 16) },
  },
  'get /staff/vehicles': {
    as: 'employee',
    fields: { ...PAGES, '?status': is.choice('free', 'on-delivery', 'off-road'), '?warehouseId': is.id },
  },
  'post /staff/vehicles': {
    as: 'employee',
    body: () => vehicleInput({ warehouseId: UNKNOWN_ID }),
    fields: VEHICLE,
  },
  'patch /staff/vehicles/{id}': {
    as: 'employee',
    body: vehicleInput,
    fields: { ...VEHICLE, status: is.choice('free', 'off-road') },
  },
  'get /admin/users': { as: 'admin', fields: { ...SEARCH, '?role': ROLE } },
  'post /admin/users': {
    as: 'admin',
    body: () => ({
      name: 'Emma Clarke',
      email: uniqueEmail(),
      password: 'four quiet green owls',
      role: 'driver',
    }),
    fields: {
      name: is.text(3, 60),
      email: is.email,
      password: is.newPassword,
      role: ROLE,
      phone: is.phoneOrEmpty,
    },
  },
  'patch /admin/users/{id}': {
    as: 'admin',
    body: () => ({ name: 'Emma Clarke' }),
    fields: { name: is.text(3, 60), phone: is.phoneOrEmpty, role: ROLE, active: is.yesOrNo },
  },
  'post /admin/warehouses': {
    as: 'admin',
    body: () => warehouseInput(place),
    fields: { ...BUILDING, town: is.text(2, 60), postalCode: is.postcode, ...PIN },
  },
  'patch /admin/warehouses/{id}': {
    as: 'admin',
    body: () => ({ name: 'Brisbane' }),
    fields: { ...BUILDING, active: is.yesOrNo },
  },
  'post /admin/payouts/{id}': {
    as: 'admin',
    body: () => ({ expectedCents: 100 }),
    fields: { expectedCents: is.money(1, 10_000_000_000) },
  },
  'get /admin/reports/sales': { as: 'admin', fields: { '?from': is.day, '?to': is.day } },
  'get /calendar': { as: 'employee', fields: { '?from': is.day, '?to': is.day, '?warehouseId': is.id } },
};

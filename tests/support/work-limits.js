import { UNKNOWN_ID, uniqueEmail, vehicleInput } from './data.js';
import * as is from './kinds.js';
import {
  idOf,
  TODAY,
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
  'get /staff/products': { as: 'admin', fields: { ...SEARCH, '?status': PRODUCT_STATUS } },
  'post /staff/products': {
    as: 'admin',
    body: () => ({ farmId: UNKNOWN_ID, ...product() }),
    fields: { farmId: is.id, ...PRODUCT },
  },
  'patch /staff/products/{id}': { as: 'admin', body: product, fields: PRODUCT },
  'post /staff/products/{id}/reject': {
    as: 'admin',
    body: () => ({ reason: 'Too dark' }),
    fields: { reason: REASON },
  },
  'post /staff/products/{id}/stock': {
    as: 'store',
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
  'post /staff/products/{id}/ask': {
    as: 'store',
    body: () => ({ warehouseId: UNKNOWN_ID }),
    fields: { warehouseId: is.id },
  },
  'get /staff/photos': {
    as: 'admin',
    fields: { ...PAGES, '?status': is.choice('draft', 'approved', 'rejected') },
  },
  'post /staff/photos/{id}/reject': {
    as: 'admin',
    body: () => ({ reason: 'Too dark' }),
    fields: { reason: REASON },
  },
  'get /staff/stock': { as: 'store', fields: STOCK },
  'get /staff/transfers': { as: 'store', fields: TRANSFERS },
  'post /staff/transfers': {
    as: 'store',
    body: () => ({ fromId: idOf(0), toId: idOf(1), items }),
    fields: { fromId: is.id, toId: is.id, ...ON_THE_ROAD },
  },
  'post /staff/transfers/{id}/receive': {
    as: 'store',
    body: () => ({ items }),
    fields: { ...LINES, 'items[].quantity': is.whole(0, 100_000) },
  },
  'get /staff/orders': {
    as: 'store',
    fields: {
      ...SEARCH,
      '?status': is.choice('pending', 'processing', 'shipped', 'delivered', 'cancelled'),
      '?day': is.day,
      '?warehouseId': is.id,
      '?waiting': is.flag,
    },
  },
  'post /staff/orders/{id}/status': {
    as: 'store',
    body: () => ({ status: 'processing' }),
    fields: { status: is.choice('processing', 'cancelled') },
  },
  'get /staff/summary': { as: 'store', fields: { '?warehouseId': is.id } },
  'get /staff/runs': { as: 'store', fields: RUNS },
  'post /staff/runs': {
    as: 'store',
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
    as: 'store',
    fields: { ...PAGES, '?status': is.choice('free', 'on-delivery', 'off-road'), '?warehouseId': is.id },
  },
  'post /staff/vehicles': {
    as: 'store',
    body: () => vehicleInput({ warehouseId: UNKNOWN_ID }),
    fields: VEHICLE,
  },
  'patch /staff/vehicles/{id}': {
    as: 'store',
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
      role: 'customer',
    }),
    fields: {
      name: is.text(3, 60),
      email: is.email,
      password: is.newPassword,
      role: is.choice('customer', 'admin'),
      phone: is.phoneOrEmpty,
    },
  },
  'patch /admin/users/{id}': {
    as: 'admin',
    body: () => ({ name: 'Emma Clarke' }),
    fields: {
      name: is.text(3, 60),
      phone: is.phoneOrEmpty,
      role: is.choice('customer', 'admin'),
      active: is.yesOrNo,
    },
  },
  'patch /admin/warehouses/{id}': {
    as: 'admin',
    body: () => ({ name: 'Brisbane' }),
    fields: { ...BUILDING, active: is.yesOrNo },
  },
  'post /admin/payouts/{id}': {
    as: 'admin',
    body: () => ({ kind: 'farm', expectedCents: 100 }),
    fields: { kind: is.choice('farm', 'store', 'driver'), expectedCents: is.money(1, 10_000_000_000) },
  },
  'get /admin/reports/sales': { as: 'admin', fields: { '?from': is.day, '?to': is.day } },
  'get /calendar': { as: 'store', fields: { '?from': is.day, '?to': is.day, '?warehouseId': is.id } },
};

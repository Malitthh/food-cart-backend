import { PUBLIC } from '../access.js';
import { farmPageView, farmView, ownFarmView } from '../http/farm-views.js';
import { earningsView } from '../http/views.js';
import { searchPlaces } from '../rules/places.js';
import * as input from '../schemas/input.js';

const forEverybody = ({ farms }) => [
  {
    method: 'get',
    path: '/places',
    access: PUBLIC,
    query: input.placesQuery,
    handle: async ({ query }) => searchPlaces(query.q),
  },
  {
    method: 'get',
    path: '/farms',
    access: PUBLIC,
    view: (found) => found.map(farmView),
    handle: () => farms.listShop(),
  },
  {
    method: 'get',
    path: '/farms/:id',
    access: PUBLIC,
    view: farmPageView,
    handle: ({ id }) => farms.getFromShop(id),
  },
];

const farmer = ({ farms, payouts }) => [
  {
    method: 'get',
    path: '/farm',
    access: 'farm:own',
    // A new farmer has no farm yet. That is an answer, not a mistake.
    view: (farm) => farm && ownFarmView(farm),
    handle: ({ user }) => farms.getOwn(user),
  },
  {
    method: 'put',
    path: '/farm',
    access: 'farm:own',
    body: input.farm,
    view: ownFarmView,
    handle: ({ user, body }) => farms.save(user, body),
  },
  {
    method: 'get',
    path: '/farm/earnings',
    access: 'farm:own',
    view: earningsView,
    handle: ({ user }) => payouts.ownEarnings(user),
  },
];

const restaurant = ({ accounts }) => [
  { method: 'get', path: '/business', access: 'business:own', handle: async ({ user }) => user.business },
  {
    method: 'put',
    path: '/business',
    access: 'business:own',
    body: input.business,
    handle: ({ user, body }) => accounts.saveBusiness(user, body),
  },
];

export const farmRoutes = (services) => [
  ...forEverybody(services),
  ...farmer(services),
  ...restaurant(services),
];

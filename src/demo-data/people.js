export const DEMO_PASSWORD = 'Practice-123';
export const DEMO_ACCOUNTS = Object.freeze({
  admin: 'admin@foodcart.example',
  store: 'store@foodcart.example',
  driver: 'driver@foodcart.example',
  farmer: 'farmer@foodcart.example',
  restaurant: 'restaurant@foodcart.example',
  customer: 'customer@foodcart.example',
});

export const ADMIN = { name: 'Olivia Bennett', email: DEMO_ACCOUNTS.admin, role: 'admin' };
/** The example number that the Australian Business Register uses to explain its check digits. */
export const SAMPLE_ABN = '51824753556';

// These phone numbers are reserved for fiction in Australia, so nobody gets a call.
export const BUYERS = [
  {
    account: { name: 'Emma Clarke', email: DEMO_ACCOUNTS.customer, phone: '0491 570 006' },
    door: { line1: '24 Example Street', line2: 'Unit 3', city: 'New Farm', postalCode: '4005' },
    menus: [
      { name: 'Slow Sunday', recipeIds: ['french-toast', 'roast-drumsticks'], people: 4, portion: 'normal' },
      {
        ...{ name: 'Light day', people: 2, portion: 'normal' },
        recipeIds: ['yoghurt-bowl', 'tomato-feta-salad', 'baked-salmon'],
      },
    ],
  },
  {
    account: { name: 'Jack Turner', email: 'jack@foodcart.example', phone: '0491 570 156' },
    plus: true,
    door: { line1: '118 Example Street', line2: '', city: 'West End', postalCode: '4101' },
  },
  {
    account: { name: 'Grace Mitchell', email: 'grace@foodcart.example', phone: '0491 570 157' },
    door: { line1: '7 Example Terrace', line2: '', city: 'Paddington', postalCode: '4064' },
  },
  {
    account: { name: 'Lucy Harper', email: DEMO_ACCOUNTS.restaurant, phone: '0491 573 087' },
    door: { line1: '52 Example Lane', line2: 'Kitchen door', city: 'Fortitude Valley', postalCode: '4006' },
    business: 'The Copper Pan',
    menus: [
      { name: 'Staff lunch', recipeIds: ['lentil-soup', 'cheese-toastie'], people: 8, portion: 'large' },
      { name: 'Friday special', recipeIds: ['lamb-cutlets'], people: 20, portion: 'normal' },
    ],
  },
  {
    account: { name: 'Sophie Grant', email: 'goldcoast@foodcart.example', phone: '0491 577 426' },
    door: { line1: '15 Example Parade', line2: '', city: 'Broadbeach', postalCode: '4218' },
  },
  {
    account: { name: 'Harry Dawson', email: 'harry@foodcart.example', phone: '0491 577 644' },
    door: { line1: '33 Example Esplanade', line2: '', city: 'Mooloolaba', postalCode: '4557' },
  },
  {
    account: { name: 'Alice Barnes', email: 'alice@foodcart.example', phone: '0491 578 888' },
    door: { line1: '9 Example Street', line2: '', city: 'East Toowoomba', postalCode: '4350' },
  },
];

/** She is 78 and orders a few things each week. Somebody from around the corner carries them up. */
export const NEIGHBOUR = {
  account: { name: 'Margaret Ellis', email: 'margaret@foodcart.example', phone: '0491 570 314' },
  door: {
    line1: '3 Example Court',
    line2: 'Apartment 12, fourth floor',
    city: 'New Farm',
    postalCode: '4005',
  },
};

/** For the store and the driver of a delivery. Two people were not happy, so the admin sees that too. */
export const AT_THE_DOOR = [
  { store: [5, 'Everything was there, and cold.'], driver: [5, 'Friendly, and right on time.'] },
  { store: [5, ''], driver: [4, ''] },
  { store: [4, 'Well packed.'], driver: [5, 'Carried it up to the fourth floor. Thank you!'] },
  { store: [5, 'They called before they swapped anything.'], driver: [5, ''] },
  { store: [4, ''], driver: [3, 'Late, but nice about it.'] },
  { store: [5, 'Good choice of fruit.'], driver: [5, 'Waited while I found my keys.'] },
  { store: [2, 'One bag was missing. I got it the next day.'], driver: [5, ''] },
  { store: [5, ''], driver: [5, 'Very careful with the eggs.'] },
  { store: [3, 'The lettuce was not the best.'], driver: [2, 'Left the bags in the sun.'] },
];

// They fit every product, because the seed deals them out in turn.
export const OPINIONS = [
  { stars: 5, text: 'Fresh, and well packed.' },
  { stars: 4, text: 'Good quality. A little smaller than I expected.' },
  { stars: 5, text: '' },
  { stars: 5, text: 'We buy this every week.' },
  { stars: 3, text: 'Fine, but the last one was better.' },
  { stars: 4, text: 'Arrived in good shape, and on time.' },
  { stars: 5, text: 'Better than from the supermarket.' },
];

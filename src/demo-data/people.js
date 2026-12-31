export const DEMO_PASSWORD = 'Practice-123';
export const DEMO_ACCOUNTS = Object.freeze({
  admin: 'admin@foodcart.example',
  employee: 'employee@foodcart.example',
  driver: 'driver@foodcart.example',
  farmer: 'farmer@foodcart.example',
  restaurant: 'restaurant@foodcart.example',
  customer: 'customer@foodcart.example',
});

// These phone numbers are reserved for fiction in Australia, so nobody gets a call.
export const WORKERS = [
  { name: 'Olivia Bennett', email: DEMO_ACCOUNTS.admin, role: 'admin' },
  { name: 'Liam Walker', email: DEMO_ACCOUNTS.employee, role: 'employee', phone: '0491 570 159' },
  { name: 'Noah Parker', email: DEMO_ACCOUNTS.driver, role: 'driver', phone: '0491 570 110', at: 'Brisbane' },
  {
    name: 'Chloe Hughes',
    email: 'chloe@foodcart.example',
    role: 'driver',
    phone: '0491 570 313',
    at: 'Brisbane',
  },
  {
    name: 'Ethan Ward',
    email: 'ethan@foodcart.example',
    role: 'driver',
    phone: '0491 573 770',
    at: 'Gold Coast',
  },
  {
    name: 'Amelia Stone',
    email: 'amelia@foodcart.example',
    role: 'driver',
    phone: '0491 574 118',
    at: 'Sunshine Coast',
  },
  {
    name: 'Oscar Reid',
    email: 'oscar@foodcart.example',
    role: 'driver',
    phone: '0491 574 632',
    at: 'Toowoomba',
  },
];

/** In the order of `stock` in products.json. */
export const WAREHOUSES = [
  { name: 'Brisbane', line1: '10 Example Road', phone: '0491 575 254', town: 'Rocklea', postalCode: '4106' },
  {
    name: 'Gold Coast',
    line1: '4 Example Drive',
    phone: '0491 575 789',
    town: 'Molendinar',
    postalCode: '4214',
  },
  {
    name: 'Sunshine Coast',
    line1: '21 Example Way',
    phone: '0491 576 398',
    town: 'Kunda Park',
    postalCode: '4556',
  },
  {
    name: 'Toowoomba',
    line1: '3 Example Court',
    phone: '0491 576 801',
    town: 'Wilsonton',
    postalCode: '4350',
  },
];

/** `key` ties a product to its farm, and names the folder of its photos. */
export const FARMERS = [
  {
    key: 'vegetables',
    favourites: ['Cherry Vine Tomato', 'Sweet Corn', 'Butter Lettuce', 'Red Kuri Pumpkin'],
    account: { name: 'Ruby Anderson', email: DEMO_ACCOUNTS.farmer, phone: '0491 570 158' },
    farm: {
      name: 'Hillside Farm',
      headline: 'Picked at sunrise, in your kitchen the next day',
      story:
        'Three generations in the Lockyer Valley. We pick in the morning, and the soil does most of the work.',
      town: 'Gatton',
      postalCode: '4343',
    },
  },
  {
    key: 'orchard',
    favourites: ['Pink Lady Apple', 'Farm Strawberry', 'Kensington Pride Mango', 'Yellow Peach'],
    account: { name: 'Tom Fraser', email: 'orchard@foodcart.example', phone: '0491 570 737' },
    farm: {
      name: 'Rangeview Orchard',
      headline: 'Fruit that had time to get sweet',
      story:
        'Apples, other fruit and berries from the mountain. Cool nights make them sweet, so we never hurry a tree.',
      town: 'Tamborine Mountain',
      postalCode: '4272',
    },
  },
  {
    key: 'dairy',
    favourites: ['Full Cream Milk', 'Free Range Eggs', 'Marbled Cheddar'],
    account: { name: 'Isla Campbell', email: 'dairy@foodcart.example', phone: '0491 571 266' },
    farm: {
      name: 'Meadow Lane Dairy',
      headline: 'Milk from cows that know their names',
      story: 'Sixty cows and four hundred hens on green hills. The milk is on the road a day after milking.',
      town: 'Maleny',
      postalCode: '4552',
    },
  },
  {
    key: 'grain',
    favourites: ['Sourdough Bread', 'Wholemeal Flour', 'Rolled Oats'],
    account: { name: 'George Palmer', email: 'mill@foodcart.example', phone: '0491 571 491' },
    farm: {
      name: 'Old Mill Grains',
      headline: 'Our own wheat, from the field to the loaf',
      story:
        'We harvest our own wheat, make flour from it and bake with it. The oven is lit at three in the morning.',
      town: 'Beaudesert',
      postalCode: '4285',
    },
  },
  {
    key: 'seafood',
    favourites: ['Whole Sea Bream', 'Peeled Prawns'],
    account: { name: 'Ella Morgan', email: 'seafood@foodcart.example', phone: '0491 571 804' },
    farm: {
      name: 'Sandy Point Seafood',
      headline: 'One boat, one night, one catch',
      story: 'A small family boat on the bay. We sell what the sea gave us that night, and nothing older.',
      town: 'Redland Bay',
      postalCode: '4165',
    },
  },
  {
    key: 'pasture',
    favourites: ['Rib Eye Steak', 'Lamb Cutlets', 'Chicken Breast'],
    account: { name: 'Henry Cooper', email: 'pasture@foodcart.example', phone: '0491 572 549' },
    farm: {
      name: 'Red Gum Pastures',
      headline: 'Animals that live outside all year',
      story: 'Cattle, lambs and chickens that live outside all year. We cut and pack on the farm.',
      town: 'Laidley',
      postalCode: '4341',
    },
  },
];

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
    // The example number that the Australian Business Register uses to explain its check digits.
    business: { name: 'The Copper Pan', abn: '51824753556' },
    menus: [
      { name: 'Staff lunch', recipeIds: ['lentil-soup', 'cheese-toastie'], people: 8, portion: 'large' },
      { name: 'Friday special', recipeIds: ['lamb-cutlets'], people: 20, portion: 'normal' },
    ],
  },
  {
    account: { name: 'Sophie Grant', email: 'goldcoast@foodcart.example', phone: '0491 577 426' },
    door: { line1: '15 Example Parade', line2: '', city: 'Burleigh Heads', postalCode: '4220' },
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

export const VEHICLES = [
  { plate: 'HD-01', make: 'Toyota', model: 'HiAce', type: 'van', at: 'Brisbane' },
  { plate: 'HD-02', make: 'Isuzu', model: 'NPR', type: 'lorry', at: 'Brisbane' },
  { plate: 'HD-03', make: 'Ford', model: 'Transit', type: 'van', at: 'Brisbane' },
  { plate: 'HD-04', make: 'Hyundai', model: 'Staria Load', type: 'van', at: 'Gold Coast' },
  { plate: 'HD-05', make: 'Renault', model: 'Kangoo', type: 'van', at: 'Sunshine Coast' },
  { plate: 'HD-06', make: 'LDV', model: 'G10', type: 'van', at: 'Toowoomba' },
  { plate: 'HD-07', make: 'Honda', model: 'CB125F', type: 'bike', at: 'Gold Coast' },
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

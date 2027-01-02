import { DEMO_ACCOUNTS } from './people.js';

// Everybody here joined with an application: their details, their papers, and a yes from the admin.

/** In the order of `stock` in products.json. `vehicles` belong to the store, and its drivers bring their own. */
export const STORES = [
  {
    account: { name: 'Liam Walker', email: DEMO_ACCOUNTS.store, phone: '0491 575 254' },
    store: {
      ...{ name: 'Riverside Fresh', line1: '10 Example Road', town: 'New Farm', postalCode: '4005' },
      pin: { lat: -27.4689, lng: 153.0474 },
    },
    vehicles: [{ plate: 'HD-02', make: 'Isuzu', model: 'NPR', type: 'lorry' }],
  },
  {
    account: { name: 'Hannah Brooks', email: 'coastline@foodcart.example', phone: '0491 575 789' },
    store: { name: 'Coastline Fresh', line1: '4 Example Drive', town: 'Molendinar', postalCode: '4214' },
    vehicles: [{ plate: 'HD-07', make: 'Honda', model: 'CB125F', type: 'bike' }],
  },
  {
    account: { name: 'Finn Gallagher', email: 'pantry@foodcart.example', phone: '0491 576 398' },
    store: { name: 'Sunny Pantry', line1: '21 Example Way', town: 'Kunda Park', postalCode: '4556' },
  },
  {
    account: { name: 'Maya Collins', email: 'larder@foodcart.example', phone: '0491 576 801' },
    store: { name: 'Range Larder', line1: '3 Example Court', town: 'Wilsonton', postalCode: '4350' },
  },
];

/** `at` is the store that they mostly drive for. `valid` says in how many days a paper runs out. */
export const DRIVERS = [
  {
    at: 'Riverside Fresh',
    account: { name: 'Noah Parker', email: DEMO_ACCOUNTS.driver, phone: '0491 570 110' },
    base: { town: 'Coorparoo', postalCode: '4151' },
    vehicle: { ride: 'van', plate: 'HD-01', make: 'Toyota', model: 'HiAce' },
  },
  {
    at: 'Riverside Fresh',
    account: { name: 'Chloe Hughes', email: 'chloe@foodcart.example', phone: '0491 570 313' },
    base: { town: 'Annerley', postalCode: '4103' },
    vehicle: { ride: 'van', plate: 'HD-03', make: 'Ford', model: 'Transit' },
  },
  {
    at: 'Coastline Fresh',
    account: { name: 'Ethan Ward', email: 'ethan@foodcart.example', phone: '0491 573 770' },
    base: { town: 'Nerang', postalCode: '4211' },
    vehicle: { ride: 'van', plate: 'HD-04', make: 'Hyundai', model: 'Staria Load' },
  },
  {
    at: 'Sunny Pantry',
    account: { name: 'Amelia Stone', email: 'amelia@foodcart.example', phone: '0491 574 118' },
    base: { town: 'Buderim', postalCode: '4556' },
    vehicle: { ride: 'van', plate: 'HD-05', make: 'Renault', model: 'Kangoo' },
  },
  {
    at: 'Range Larder',
    account: { name: 'Oscar Reid', email: 'oscar@foodcart.example', phone: '0491 574 632' },
    base: { town: 'Newtown', postalCode: '4350' },
    vehicle: { ride: 'van', plate: 'HD-06', make: 'LDV', model: 'G10' },
    valid: { registration: 12 },
  },
  {
    at: 'Riverside Fresh',
    account: { name: 'Mia Foster', email: 'mia@foodcart.example', phone: '0491 574 633' },
    base: { town: 'New Farm', postalCode: '4005', pin: { lat: -27.4671, lng: 153.0461 } },
    vehicle: { ride: 'foot' },
  },
  {
    at: 'Riverside Fresh',
    account: { name: 'Leo Bishop', email: 'leo@foodcart.example', phone: '0491 574 634' },
    base: { town: 'Teneriffe', postalCode: '4005' },
    vehicle: { ride: 'bicycle' },
  },
];

/** `key` ties a product to its farm, and names the folder of its photos. */
export const FARMERS = [
  {
    key: 'vegetables',
    sells: ['vegetables'],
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
    sells: ['fruit', 'berries'],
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
    sells: ['dairy-eggs'],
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
    sells: ['grains-flour', 'spices'],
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
    key: 'bees',
    sells: ['honey-nuts'],
    favourites: ['Raw Honey', 'Queensland Macadamias', 'Raw Almonds'],
    account: { name: 'Olivia Hart', email: 'bees@foodcart.example', phone: '0491 577 426' },
    farm: {
      name: 'Clover Ridge Bees',
      headline: 'Honey from the hives, nuts from the trees beside them',
      story:
        'Our bees live between macadamia and gum trees. Nuts and syrup that do not grow here come from people we know.',
      town: 'Glass House Mountains',
      postalCode: '4518',
    },
  },
  {
    key: 'seafood',
    sells: ['fish'],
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
    sells: ['meat'],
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

const HOUR = 60;
const DAY = 24 * HOUR;
/** People who want to join today. `ago` counts in minutes, and `until` says how far they have come. */
export const APPLICANTS = [
  {
    as: 'store',
    ago: 2 * DAY,
    until: 'returned',
    reason: 'We cannot read the date on your licence. Please take the picture again, in daylight.',
    account: { name: 'Nathan Cole', email: 'bayside@foodcart.example', phone: '0491 570 315' },
    details: {
      ...{ name: 'Bayside Pantry', line1: '40 Example Parade', town: 'Wynnum', postalCode: '4178' },
      ...{ sells: ['fruit', 'vegetables', 'grains-flour'], coldRoom: false },
    },
  },
  {
    as: 'driver',
    ago: DAY + 2 * HOUR,
    until: 'sent',
    account: { name: 'Ava Sullivan', email: 'ava@foodcart.example', phone: '0491 570 316' },
    details: { ride: 'foot', town: 'West End', postalCode: '4101' },
  },
  {
    as: 'farmer',
    ago: 5 * HOUR,
    until: 'sent',
    account: { name: 'Daniel Price', email: 'berries@foodcart.example', phone: '0491 570 317' },
    details: {
      ...{ name: 'Creekside Berries', town: 'Caboolture', postalCode: '4510', sells: ['berries'] },
      story: 'Two hectares of strawberries and blueberries. My grandmother planted the first row in 1974.',
    },
  },
  {
    as: 'restaurant',
    ago: 3 * HOUR,
    until: 'draft',
    account: { name: 'Zoe Marshall', email: 'zoe@foodcart.example', phone: '0491 570 318' },
    details: {
      name: 'The Blue Door Kitchen',
      line1: '8 Example Street',
      town: 'Paddington',
      postalCode: '4064',
    },
  },
];

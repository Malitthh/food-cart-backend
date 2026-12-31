import { randomUUID } from 'node:crypto';

export const PASSWORD = 'Practice-123';
/** Has the shape of an id, but nothing was ever saved under it. */
export const UNKNOWN_ID = 'f'.repeat(24);

export const uniqueEmail = (who = 'person') => `${who}-${randomUUID()}@foodcart.example`;

export const addressInput = (changes = {}) => ({
  name: 'Emma Clarke',
  phone: '0491 570 006',
  line1: '24 Example Street',
  line2: '',
  city: 'New Farm',
  postalCode: '4005',
  ...changes,
});

export const productInput = (changes = {}) => ({
  name: 'Cavendish Banana',
  description: 'Sweet and sour, picked this morning.',
  category: 'fruit',
  unit: '1 kg',
  farmCents: 3_00,
  lowStockAt: 5,
  image: 'banana',
  ...changes,
});

/** In the suburb of the customers, so the distance is 0 km unless a test wants another one. */
export const warehouseInput = (changes = {}) => ({
  name: 'Brisbane',
  line1: '10 Example Road',
  phone: '0491 575 254',
  town: 'New Farm',
  postalCode: '4005',
  ...changes,
});

export const farmInput = (changes = {}) => ({
  name: 'Hillside Farm',
  story: 'Three generations, one valley, and no hurry.',
  town: 'New Farm',
  postalCode: '4005',
  ...changes,
});

/** The number is the public example of the Australian Business Register. */
export const businessInput = (changes = {}) => ({
  name: 'The Copper Pan',
  abn: '51 824 753 556',
  ...changes,
});

export const vehicleInput = (changes = {}) => ({
  plate: `T-${randomUUID().slice(0, 8)}`.toUpperCase(),
  make: 'Suzuki',
  model: 'Every',
  type: 'van',
  ...changes,
});

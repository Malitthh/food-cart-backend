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
  priceCents: 3_90,
  costCents: 2_40,
  stock: 20,
  lowStockAt: 5,
  image: 'banana',
  ...changes,
});

export const vehicleInput = (changes = {}) => ({
  plate: `T-${randomUUID().slice(0, 8)}`.toUpperCase(),
  make: 'Suzuki',
  model: 'Every',
  type: 'van',
  ...changes,
});

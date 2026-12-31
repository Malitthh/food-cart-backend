import { addDays, dayOf, startOf } from '../rules/days.js';
import { totalsFor } from '../rules/money.js';
import { PRODUCTS, describe } from './products.js';

export const DEMO_PASSWORD = 'Practice-123';
export const DEMO_ACCOUNTS = Object.freeze({
  admin: 'admin@foodcart.example',
  employee: 'employee@foodcart.example',
  supplier: 'supplier@foodcart.example',
  customer: 'customer@foodcart.example',
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const LOW_STOCK_AT = 10;
const HISTORY_DAYS = 28;
const ORDERS_PER_WEEKDAY = [3, 2, 2, 3, 4, 5, 4];
const CANCEL_EVERY = 11;

// These phone numbers are reserved for fiction in Australia, so nobody gets a call.
const PEOPLE = [
  { name: 'Olivia Bennett', email: DEMO_ACCOUNTS.admin, role: 'admin', phone: '' },
  { name: 'Liam Walker', email: DEMO_ACCOUNTS.employee, role: 'employee', phone: '0491 570 159' },
  { name: 'Hillside Farm', email: DEMO_ACCOUNTS.supplier, role: 'supplier', phone: '0491 570 158' },
  {
    name: 'Meadow Lane Dairy',
    email: 'dairy@foodcart.example',
    role: 'supplier',
    phone: '',
  },
  { name: 'Emma Clarke', email: DEMO_ACCOUNTS.customer, role: 'customer', phone: '0491 570 006' },
  { name: 'Jack Turner', email: 'jack@foodcart.example', role: 'customer', phone: '0491 570 156' },
  { name: 'Grace Mitchell', email: 'grace@foodcart.example', role: 'customer', phone: '0491 570 157' },
];

const ADDRESSES = [
  { line1: '24 Moray Street', line2: 'Unit 3', city: 'New Farm', postalCode: '4005' },
  { line1: '118 Boundary Street', line2: '', city: 'West End', postalCode: '4101' },
  { line1: '7 Given Terrace', line2: '', city: 'Paddington', postalCode: '4064' },
];

const VEHICLES = [
  { plate: '417 BKT', make: 'Honda', model: 'CB125F', type: 'bike', status: 'free' },
  { plate: '582 VAN', make: 'Toyota', model: 'HiAce', type: 'van', status: 'on-delivery' },
  { plate: '306 CRT', make: 'Ford', model: 'Transit', type: 'van', status: 'on-delivery' },
  { plate: '951 LRY', make: 'Isuzu', model: 'NPR', type: 'lorry', status: 'free' },
  { plate: '228 SCT', make: 'Yamaha', model: 'NMAX', type: 'bike', status: 'off-road' },
];

const inSteps = async (list, work) => {
  const results = [];
  for (const [index, item] of list.entries()) results.push(await work(item, index));
  return results;
};

/** When each order was made and how far it is now. The plan is fixed, so the reports look the same every day. */
function planOrders(now) {
  const today = dayOf(now);
  const plan = [];
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const day = addDays(today, -back);
    const count = ORDERS_PER_WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()];
    for (let slot = 0; slot < count; slot += 1) {
      const createdAt = new Date(startOf(day).getTime() + (8 + slot * 2) * HOUR + slot * 7 * MINUTE);
      plan.push({
        createdAt,
        status: plan.length % CANCEL_EVERY === CANCEL_EVERY - 1 ? 'cancelled' : 'delivered',
      });
    }
  }
  const recent = ['shipped', 'shipped', 'processing', 'processing', 'pending', 'pending', 'pending'];
  recent.forEach((status, index) => {
    plan.push({ createdAt: new Date(now.getTime() - (recent.length - index) * 50 * MINUTE), status });
  });
  return plan;
}

const STEPS = Object.freeze({
  pending: ['pending'],
  processing: ['pending', 'processing'],
  shipped: ['pending', 'processing', 'shipped'],
  delivered: ['pending', 'processing', 'shipped', 'delivered'],
  cancelled: ['pending', 'cancelled'],
});

function chooseLines(products, index) {
  const count = 2 + (index % 4);
  const chosen = Array.from(
    { length: count },
    (_, line) => products[(index * 5 + line * 7) % products.length],
  );
  return [...new Set(chosen)].map((product, line) => {
    const quantity = 1 + ((index + line) % 3);
    return {
      productId: product._id,
      name: product.name,
      unit: product.unit,
      image: product.image,
      category: product.category,
      priceCents: product.priceCents,
      costCents: product.costCents,
      quantity,
      lineCents: product.priceCents * quantity,
    };
  });
}

/**
 * Fills an empty store with people, products and four weeks of orders.
 * @param {{ store: import('../store/types.js').Store, passwords: { hash: Function }, now: Date }} parts
 */
export async function seedDemo({ store, passwords, now }) {
  const createdAt = new Date(startOf(addDays(dayOf(now), -HISTORY_DAYS - 7)).getTime() + 9 * HOUR);
  const passwordHash = await passwords.hash(DEMO_PASSWORD);

  const people = await inSteps(PEOPLE, (person) => {
    const customer = PEOPLE.filter(({ role }) => role === 'customer').indexOf(person);
    const address = customer < 0 ? null : { name: person.name, phone: person.phone, ...ADDRESSES[customer] };
    return store.users.insert({
      ...person,
      address,
      passwordHash,
      active: true,
      sessionVersion: 1,
      createdAt,
    });
  });
  const having = (role) => people.filter((person) => person.role === role);
  const [farm, dairy] = having('supplier');
  const [employee] = having('employee');
  const customers = having('customer');

  const drafts = PRODUCTS.map((product) => ({
    name: product.name,
    description: describe(product),
    category: product.category,
    unit: product.unit,
    priceCents: product.price,
    costCents: product.cost,
    stock: product.stock,
    lowStockAt: LOW_STOCK_AT,
    image: product.image,
    status: product.status ?? 'approved',
    rejectionReason: product.rejectionReason ?? '',
    supplierId: ['dairy-eggs', 'rice-grains'].includes(product.category) ? dairy._id : farm._id,
    sold: 0,
    createdAt,
  }));
  const products = await inSteps(drafts, (product) => store.products.insert(product));
  const forSale = products.filter((product) => product.status === 'approved');

  const vehicles = await inSteps(VEHICLES, (vehicle) => store.vehicles.insert(vehicle));
  const busy = vehicles.filter((vehicle) => vehicle.status === 'on-delivery');
  const sold = new Map();

  const orders = await inSteps(planOrders(now), (planned, index) => {
    const customer = customers[index % customers.length];
    const items = chooseLines(forSale, index);
    if (planned.status !== 'cancelled') {
      for (const { productId, quantity } of items) sold.set(productId, (sold.get(productId) ?? 0) + quantity);
    }
    const steps = STEPS[planned.status];
    const vehicle = steps.includes('shipped') ? busy[index % busy.length] : null;
    return store.orders.insert({
      number: `FC-${String(index + 1).padStart(6, '0')}`,
      customer: { id: customer._id, name: customer.name, email: customer.email },
      items,
      ...totalsFor(items),
      address: customer.address,
      status: planned.status,
      vehicle: vehicle && { id: vehicle._id, plate: vehicle.plate },
      history: steps
        .map((status, step) => ({
          status,
          at: new Date(planned.createdAt.getTime() + step * 15 * MINUTE),
          by: step === 0 || status === 'cancelled' ? customer : employee,
        }))
        .map(({ by, ...entry }) => ({ ...entry, by: { name: by.name, role: by.role } })),
      idempotencyKey: `demo-order-${index + 1}`,
      requestHash: 'demo',
      createdAt: planned.createdAt,
    });
  });

  await inSteps([...sold], ([_id, count]) => store.products.update({ _id }, { $set: { sold: count } }));
  await store.counters.update({ _id: 'orders' }, { $set: { value: orders.length } });
}

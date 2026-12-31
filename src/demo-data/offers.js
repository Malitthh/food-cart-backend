const HOUR = 60 * 60 * 1000;

/** `farm` is the key of a farm in people.js. An offer has no stock, because the farm has not said yes. */
const OFFERS = [
  {
    farm: 'vegetables',
    product: {
      name: 'Juicing Carrots',
      description: 'Larger and crooked carrots in a big bag, for people who make juice at home.',
      category: 'vegetables',
      unit: '5 kg',
      food: 'carrot',
      packAmount: 5000,
      farmCents: 8_50,
      bulk: { from: 10, farmCents: 7_80 },
      image: 'carrot',
      lowStockAt: 10,
    },
  },
  {
    farm: 'vegetables',
    product: {
      name: 'Sweet Corn, Box of 24',
      description: 'A whole box of corn cobs for parties and barbecues, still in their leaves.',
      category: 'vegetables',
      unit: '24 pieces',
      food: null,
      packAmount: null,
      farmCents: 14_00,
      bulk: null,
      image: 'sweet-corn',
      lowStockAt: 10,
    },
    declined: 'Our corn sells well in small packs. Ask us again in March.',
  },
];

/** One open offer and one that the farm declined, so both sides have something to look at. */
export async function addOffers({ offers, cast, setClock, now }) {
  for (const [index, { farm, product, declined }] of OFFERS.entries()) {
    const { user } = cast.farmers.find(({ key }) => key === farm);
    setClock(new Date(now.getTime() - (20 + index * 24) * HOUR));
    const { _id, offer } = await offers.create(cast.employee, { farmId: user._id, ...product });
    if (!declined) continue;
    setClock(new Date(now.getTime() - (16 + index * 24) * HOUR));
    await offers.decline(user, _id, { version: offer.version, reason: declined });
  }
}

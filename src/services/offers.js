import { conflict, invalidField, notFound } from '../errors.js';
import { FOOD_AND_PACK, OFFER_STATES, hasFoodAndPack, isOffer, nextOffer } from '../rules/products.js';
import { dropPhotosOf } from './photo-rows.js';
import { newRow, withPrices } from './product-parts.js';

const FASTER = 'Somebody else was faster. Load this offer again.';

/**
 * Products that Buttercup proposes to a farm. They have states of their own, so every rule that asks for
 * a draft or an approved product leaves them alone until the farm has said yes.
 */
export function createOfferService({ store, reader, clock }) {
  const farmers = (more = {}) => store.users.find({ role: 'farmer', active: true, ...more });

  /** Somebody else may change or answer it at the same moment, so what was read is part of the search. */
  async function save(product, changes) {
    const asRead = { _id: product._id, status: product.status, 'offer.version': product.offer.version };
    const saved = await store.products.update(asRead, { $set: changes });
    if (!saved) throw conflict(FASTER);
    return reader.insideOne(saved);
  }

  async function getOffer(source, id) {
    const product = await source.products.findOne({ _id: id });
    if (!product) throw notFound('The product');
    if (!isOffer(product)) throw conflict('This product belongs to the farm. Only the farm can change it.');
    return product;
  }

  /** The yes counts for the version that the farmer saw. A price that changed since then is another offer. */
  async function getToAnswer(user, id, version) {
    const product = await store.products.findOne({ _id: id, farmId: user._id });
    if (!product) throw notFound('The product');
    if (product.status !== 'offered') throw conflict('This product is not waiting for your answer.');
    if (product.offer.version !== version) {
      throw conflict('Buttercup changed this offer a moment ago. Load it again.');
    }
    return product;
  }

  return {
    /** The farms that can get an offer: also a new one that sells nothing yet and is not in the shop. */
    async listFarms() {
      const ids = (await farmers()).map(({ _id }) => _id);
      return store.farms.find({ _id: { $in: ids } }, { sort: { name: 1 } });
    },

    async create(staff, { farmId, ...input }) {
      const [[farmer], farm] = await Promise.all([
        farmers({ _id: farmId }),
        store.farms.findOne({ _id: farmId }),
      ]);
      if (!farmer || !farm) throw invalidField('farmId', 'Choose a farm from the list');
      const offer = nextOffer(null, staff, clock());
      const row = newRow(input, { status: 'offered', offer, farmId: farm._id, createdAt: clock() });
      return reader.insideOne(await store.products.insert(row));
    },

    /** A declined offer waits for the farmer again, because the change is the answer to the no. */
    async change(staff, id, changes) {
      const product = await getOffer(store, id);
      if (!hasFoodAndPack({ ...product, ...changes })) throw invalidField('packAmount', FOOD_AND_PACK);
      const farmCents = changes.farmCents ?? product.farmCents;
      withPrices({ bulk: product.bulk, ...changes }, farmCents);
      const offer = nextOffer(product.offer, staff, clock());
      const priced = withPrices(changes, farmCents);
      return save(product, { ...priced, status: 'offered', rejectionReason: '', offer });
    },

    withdraw: (id) =>
      store.transaction(async (tx) => {
        const product = await getOffer(tx, id);
        const gone = await tx.products.remove({ _id: id, status: { $in: OFFER_STATES } });
        if (!gone) throw conflict(FASTER);
        await dropPhotosOf(tx, product);
      }),

    /** With another price it is no longer what Buttercup said yes to, so staff look at it like at any draft. */
    async accept(user, id, { version, farmCents }) {
      const product = await getToAnswer(user, id, version);
      if (farmCents === undefined || farmCents === product.farmCents) {
        return save(product, { status: 'approved' });
      }
      if (product.bulk && product.bulk.farmCents >= farmCents) {
        throw invalidField('farmCents', 'This must be more than you get for each one of many');
      }
      return save(product, { ...withPrices({ farmCents }, farmCents), status: 'draft' });
    },

    async decline(user, id, { version, reason }) {
      const product = await getToAnswer(user, id, version);
      return save(product, { status: 'declined', rejectionReason: reason });
    },
  };
}

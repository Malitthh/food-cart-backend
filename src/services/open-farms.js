/**
 * Which of these farms belong to an account that is switched off. A farm has the id of its farmer.
 * Asked each time and written nowhere else, so switching on again brings everything back by itself.
 *
 * @returns {Promise<Set<string>>}
 */
export async function switchedOff(store, farmIds) {
  const farmers = await store.users.find({ _id: { $in: farmIds }, active: false });
  return new Set(farmers.map(({ _id }) => String(_id)));
}

/**
 * `open` are the farms whose page the shop shows: the account is on, and something is for sale.
 * @returns {Promise<{ off: Set<string>, open: Set<string> }>}
 */
export async function farmStates(store, farms) {
  const ids = farms.map(({ _id }) => _id);
  const [off, selling] = await Promise.all([
    switchedOff(store, ids),
    store.products.aggregate([
      { $match: { status: 'approved', farmId: { $in: ids } } },
      { $group: { _id: '$farmId' } },
    ]),
  ]);
  return { off, open: new Set(selling.map(({ _id }) => String(_id)).filter((id) => !off.has(id))) };
}

export const openFarms = async (store, farms) => (await farmStates(store, farms)).open;

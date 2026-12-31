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

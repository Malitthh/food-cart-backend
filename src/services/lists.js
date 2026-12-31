/** One page of a collection, with the total the front end needs for its page buttons. */
export async function findPage(collection, filter, { page, pageSize, sort }) {
  // The id makes the order complete, so no row appears on two pages.
  const options = { sort: { ...sort, _id: 1 }, skip: (page - 1) * pageSize, limit: pageSize };
  const [rows, total] = await Promise.all([collection.find(filter, options), collection.count(filter)]);
  return { rows, page, pageSize, total };
}

/** A search that finds the typed text itself: `.*` looks for a dot and a star. */
export function contains(typed) {
  return new RegExp(typed.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'i');
}

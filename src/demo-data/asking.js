const AGO = 50 * 60 * 1000;

/** The store in the city runs low on something, so its farm finds a question this morning. */
export async function askForMore({ shelves }, { cast, setClock, now }) {
  setClock(new Date(now.getTime() - AGO));
  const [city] = cast.stores;
  const [farmer] = cast.farmers;
  const { rows } = await shelves.list(
    { warehouseId: String(city._id), page: 1, pageSize: 2 },
    { farmId: farmer.user._id },
  );
  for (const { productId } of rows) {
    await shelves.ask(city.owner, String(productId), { warehouseId: String(city._id) });
  }
  setClock(now);
}

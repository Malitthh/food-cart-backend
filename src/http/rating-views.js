/** The buyer is not in it. A driver does not get the number of the order either, because it leads to a door. */
export const ratingView = (rating, reader) => ({
  id: String(rating._id),
  about: rating.about,
  name: rating.ratedName,
  orderId: reader?.role === 'driver' ? null : String(rating.orderId),
  number: reader?.role === 'driver' ? null : rating.number,
  stars: rating.stars,
  text: rating.text,
  at: rating.at.toISOString(),
});

/** At the door people hear a first name. The rest of it stays with us. */
const firstName = (name) => name.split(/\s+/)[0];
const ownView = (own) => own && { stars: own.stars, text: own.text, at: own.at.toISOString() };

export const orderRatingsView = ({ allowed, store, driver }) => ({
  allowed,
  store: { name: store.name, own: ownView(store.own) },
  driver: driver && { name: firstName(driver.name), own: ownView(driver.own) },
});

/** `low` counts one and two stars, `lowNow` only those of the last 30 days. */
export const ratedPersonView = ({ id, about, name, average, count, low, lowNow }) => {
  return { id: String(id), about, name, average, count, low, lowNow };
};

export const ratingSummaryView = ({ average, count, byStars }) => ({ average, count, byStars });

import { invalidField } from '../errors.js';
import { findPlace, hasPostalCode, isNear } from '../rules/places.js';

/**
 * Turns a suburb, and the pin if there is one, into a point on the map.
 * @param {{ name: string, postalCode: string, pin?: { lat: number, lng: number } }} typed
 * @param {{ name: string, postalCode: string, pin: string }} fields what the form calls them
 */
export function locate({ name, postalCode, pin }, fields) {
  if (!hasPostalCode(postalCode)) {
    throw invalidField(fields.postalCode, 'We do not come to this postcode yet');
  }
  const place = findPlace(name, postalCode);
  if (!place) throw invalidField(fields.name, 'Choose a suburb from the list for this postcode');
  if (pin && !isNear(pin, place)) throw invalidField(fields.pin, `Put the pin in or near ${place.name}`);
  const { lat, lng } = pin ?? place;
  return { name: place.name, postalCode, lat, lng };
}

export function locateHome({ city, postalCode, pin }, parent) {
  const fields = { name: `${parent}.city`, postalCode: `${parent}.postalCode`, pin: `${parent}.pin` };
  return locate({ name: city, postalCode, pin }, fields);
}

/** An address as we save it: with a point instead of a pin. */
export function locateAddress({ pin, ...address }) {
  const { name: city, lat, lng } = locateHome({ ...address, pin }, 'address');
  return { ...address, city, lat, lng };
}

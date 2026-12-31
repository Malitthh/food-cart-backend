import list from '../data/places.json' with { type: 'json' };
import { straightKm } from './route.js';

const PIN_KM = 8;
const MOST_FOUND = 8;

/** @typedef {{ name: string, postalCode: string, lat: number, lng: number }} Place */

/** @type {Place[]} */
const PLACES = list.map(([name, postalCode, lat, lng]) => ({ name, postalCode, lat, lng }));
const same = (one, other) => one.toLowerCase() === other.toLowerCase();

/** Suburbs that begin with the typed text come before those that only contain it. */
export function searchPlaces(typed) {
  const text = typed.toLowerCase();
  const starts = ({ name, postalCode }) => name.toLowerCase().startsWith(text) || postalCode.startsWith(text);
  const contains = (place) => !starts(place) && place.name.toLowerCase().includes(text);
  return [...PLACES.filter(starts), ...PLACES.filter(contains)].slice(0, MOST_FOUND);
}

export const hasPostalCode = (postalCode) => PLACES.some((place) => place.postalCode === postalCode);

export const findPlace = (name, postalCode) =>
  PLACES.find((place) => place.postalCode === postalCode && same(place.name, name));

/** The distance decides the price, so nobody may put the pin next to the farm. */
export const isNear = (pin, place) => straightKm(pin, place) <= PIN_KM;

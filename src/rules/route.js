/** @typedef {{ lat: number, lng: number }} Point */

const EARTH_KM = 6371;
// A road is longer than a straight line. 1.3 is a common estimate, and it needs no map service.
const ROAD_FACTOR = 1.3;
const radians = (degrees) => (degrees * Math.PI) / 180;

export const LONGEST_KM = 150;

/** @param {Point} from @param {Point} to */
export function straightKm(from, to) {
  const lat = Math.sin(radians(to.lat - from.lat) / 2) ** 2;
  const lng = Math.sin(radians(to.lng - from.lng) / 2) ** 2;
  const part = lat + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * lng;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(part));
}

/** Between two places, not rounded: on foot every hundred metres count. @param {Point} from @param {Point} to */
export const wayKm = (from, to) => straightKm(from, to) * ROAD_FACTOR;

/** Whole kilometres on the road through these points, in this order. @param {Point[]} points */
export function roadKm(points) {
  const legs = points.slice(1).map((point, index) => straightKm(points[index], point));
  return Math.ceil(legs.reduce((sum, leg) => sum + leg, 0) * ROAD_FACTOR);
}

/** The same places with their distance to a point, the nearest first. */
export const nearestFirst = (places, point) =>
  places
    .map((place) => ({ ...place, km: roadKm([place, point]) }))
    .sort((one, other) => one.km - other.km || straightKm(one, point) - straightKm(other, point));

function takeNearest(points, from) {
  const nearest = points.reduce((best, point) =>
    straightKm(from, point) < straightKm(from, best) ? point : best,
  );
  points.splice(points.indexOf(nearest), 1);
  return nearest;
}

/** A good order for many homes: always go to the nearest one next. It is not always the best one. */
export function planHomes(warehouse, homes) {
  const left = [...homes];
  const way = [];
  while (left.length > 0) way.push(takeNearest(left, way.at(-1) ?? warehouse));
  return way;
}

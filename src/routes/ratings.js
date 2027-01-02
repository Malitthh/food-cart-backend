import { orderRatingsView, ratedPersonView, ratingSummaryView, ratingView } from '../http/rating-views.js';
import * as input from '../schemas/ratings.js';

export const ratingRoutes = ({ ratings }) => [
  {
    method: 'get',
    path: '/orders/:id/ratings',
    access: 'order:buy',
    view: orderRatingsView,
    handle: ({ user, id }) => ratings.getOwn(user, id),
  },
  {
    method: 'post',
    path: '/orders/:id/ratings',
    access: 'order:buy',
    body: input.rating,
    status: 201,
    view: ratingView,
    async handle({ user, id, body, res }) {
      const { rating, created } = await ratings.write(user, id, body);
      if (!created) res.status(200);
      return rating;
    },
  },
  {
    method: 'get',
    path: '/ratings',
    access: 'rating:read',
    query: input.ratingsQuery,
    pageOf: ratingView,
    handle: ({ user, query }) => ratings.list(user, query),
  },
  {
    method: 'get',
    path: '/ratings/summary',
    access: 'rating:read',
    query: input.ratingSummaryQuery,
    view: ratingSummaryView,
    handle: ({ user, query }) => ratings.summary(user, query),
  },
  {
    method: 'get',
    path: '/admin/ratings/people',
    access: 'overview:read',
    view: (found) => found.map(ratedPersonView),
    handle: () => ratings.people(),
  },
];

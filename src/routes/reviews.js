import { PUBLIC } from '../access.js';
import { ownReviewView, productView, reviewView } from '../http/views.js';
import * as input from '../schemas/input.js';

export const reviewRoutes = ({ reviews, favourites }) => [
  {
    method: 'get',
    path: '/products/:id/reviews',
    access: PUBLIC,
    query: input.pageQuery,
    pageOf: reviewView,
    handle: ({ id, query }) => reviews.list(id, query),
  },
  {
    method: 'post',
    path: '/products/:id/reviews',
    access: 'order:buy',
    body: input.review,
    status: 201,
    view: reviewView,
    async handle({ user, id, body, res }) {
      const { review, created } = await reviews.write(user, id, body);
      if (!created) res.status(200);
      return review;
    },
  },
  {
    method: 'get',
    path: '/products/:id/my-review',
    access: 'order:buy',
    view: ownReviewView,
    handle: ({ user, id }) => reviews.getOwn(user, id),
  },
  {
    method: 'get',
    path: '/me/favourites',
    access: 'order:buy',
    view: (products, reader) => products.map((product) => productView(product, reader)),
    handle: ({ user }) => favourites.list(user),
  },
  {
    method: 'post',
    path: '/me/favourites/:id',
    access: 'order:buy',
    status: 204,
    handle: ({ user, id }) => favourites.add(user, id),
  },
  {
    method: 'delete',
    path: '/me/favourites/:id',
    access: 'order:buy',
    status: 204,
    handle: ({ user, id }) => favourites.remove(user, id),
  },
];

import { PUBLIC } from '../access.js';
import { menuBasketView, recipeInListView, recipeView } from '../http/menu-views.js';
import { FOODS, SOLD_FOODS, labelOf } from '../rules/foods.js';
import * as input from '../schemas/menus.js';

/** Dishes, and what they need. Everybody may look: a hungry visitor is a customer soon. */
export const menuRoutes = ({ menus }) => [
  {
    method: 'get',
    path: '/foods',
    access: PUBLIC,
    // For the form of a farmer: whoever names the food gets its label and its place in our recipes.
    handle: async () =>
      SOLD_FOODS.map((key) => {
        const { name, unit, contains } = FOODS[key];
        return { key, name, unit, contains, nutrition: labelOf(key) };
      }),
  },
  {
    method: 'get',
    path: '/recipes',
    access: PUBLIC,
    query: input.recipesQuery,
    view: (found) => found.map(recipeInListView),
    handle: async ({ query }) => menus.list(query),
  },
  {
    method: 'get',
    path: '/recipes/:name',
    access: PUBLIC,
    query: input.servings,
    view: recipeView,
    handle: async ({ req, query }) => menus.get(req.params.name, query),
  },
  {
    method: 'post',
    path: '/menus/basket',
    access: PUBLIC,
    body: input.menuBasket,
    view: menuBasketView,
    handle: ({ user, body }) => menus.basket(user, body),
  },
];

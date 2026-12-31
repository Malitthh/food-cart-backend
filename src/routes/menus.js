import { PUBLIC } from '../access.js';
import { menuBasketView, recipeInListView, recipeView, savedMenuView } from '../http/menu-views.js';
import { FOODS, SOLD_FOODS, labelOf } from '../rules/foods.js';
import * as input from '../schemas/menus.js';

/** Dishes, and what they need. Everybody may look: a hungry visitor is a customer soon. */
export const menuRoutes = ({ menus, savedMenus }) => [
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
  {
    method: 'get',
    path: '/me/menus',
    access: 'order:buy',
    view: (found) => found.map(savedMenuView),
    handle: async ({ user }) => savedMenus.list(user),
  },
  {
    method: 'post',
    path: '/me/menus',
    access: 'order:buy',
    body: input.savedMenu,
    status: 201,
    view: savedMenuView,
    handle: ({ user, body }) => savedMenus.save(user, body),
  },
  {
    method: 'put',
    path: '/me/menus/:id',
    access: 'order:buy',
    body: input.savedMenu,
    view: savedMenuView,
    handle: ({ user, id, body }) => savedMenus.edit(user, id, body),
  },
  {
    method: 'delete',
    path: '/me/menus/:id',
    access: 'order:buy',
    status: 204,
    handle: ({ user, id }) => savedMenus.remove(user, id),
  },
];

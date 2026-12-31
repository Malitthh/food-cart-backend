import { servingOf } from '../rules/menus.js';
import { findDish } from '../services/menus.js';
import { productView } from './views.js';

const amountView = ({ food, name, amount, unit, about }) => ({
  food,
  name,
  amount,
  unit,
  about: about ?? null,
});

/** `costCents` and `eatingOut` are for one person, so the two can stand side by side. */
export const recipeInListView = (recipe) => ({
  id: recipe.id,
  name: recipe.name,
  meal: recipe.meal,
  minutes: recipe.minutes,
  image: recipe.image,
  summary: recipe.summary,
  vegetarian: recipe.vegetarian,
  contains: recipe.contains,
  kcal: recipe.kcal,
  costCents: recipe.costCents,
  eatingOut: recipe.eatingOut,
});

export const recipeView = (recipe) => ({
  ...recipeInListView(recipe),
  people: recipe.people,
  portion: recipe.portion,
  ingredients: recipe.ingredients.map(amountView),
  atHome: recipe.atHome.map(amountView),
  steps: recipe.steps,
  nutrition: recipe.nutrition,
});

/** Each dish with its label for one person. A dish that left our list is left out. */
export const savedMenuView = ({ id, name, recipeIds, people, portion }) => ({
  id,
  name,
  people,
  portion,
  dishes: recipeIds
    .map(findDish)
    .filter(Boolean)
    .map((recipe) => ({
      id: recipe.id,
      name: recipe.name,
      meal: recipe.meal,
      image: recipe.image,
      nutrition: servingOf(recipe, portion),
    })),
});

export const menuBasketView = (basket, reader) => ({
  ...basket,
  items: basket.items.map((item) => ({ ...item, product: productView(item.product, reader) })),
  atHome: basket.atHome.map(({ food, name, amount, unit }) => ({ food, name, amount, unit })),
});

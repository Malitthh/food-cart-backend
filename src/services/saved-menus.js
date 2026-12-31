import { randomBytes } from 'node:crypto';
import { conflict, invalidField, notFound } from '../errors.js';
import { findDish } from './menus.js';

const MOST = 30;

/** The named menus of a customer. Prices are never kept: they are worked out again when the menu is cooked. */
export function createSavedMenuService({ store }) {
  /** Two open tabs that save at once must not lose a menu, so reading and writing are one step. */
  const change = (user, work) =>
    store.transaction(async (tx) => {
      const { menus = [] } = await tx.users.findOne({ _id: user._id });
      const { next, answer } = work(menus);
      await tx.users.update({ _id: user._id }, { $set: { menus: next } });
      return answer;
    });

  function check({ name, recipeIds }, others) {
    const isTaken = others.some((menu) => menu.name.toLowerCase() === name.toLowerCase());
    if (isTaken) throw invalidField('name', 'You have a menu with this name');
    const unknown = recipeIds.findIndex((id) => !findDish(id));
    if (unknown >= 0) throw invalidField(`recipeIds.${unknown}`, 'We do not have this recipe');
  }

  return {
    /** Last saved first. */
    list: ({ menus = [] }) => menus.toReversed(),

    save: (user, input) =>
      change(user, (menus) => {
        if (menus.length >= MOST) throw conflict(`You can keep ${MOST} menus. Delete one first.`);
        check(input, menus);
        const menu = { ...input, id: randomBytes(12).toString('hex') };
        return { next: [...menus, menu], answer: menu };
      }),

    edit: (user, id, input) =>
      change(user, (menus) => {
        const others = menus.filter((menu) => menu.id !== id);
        if (others.length === menus.length) throw notFound('The menu');
        check(input, others);
        const menu = { ...input, id };
        return { next: menus.map((old) => (old.id === id ? menu : old)), answer: menu };
      }),

    remove: (user, id) => change(user, (menus) => ({ next: menus.filter((menu) => menu.id !== id) })),
  };
}

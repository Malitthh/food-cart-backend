import { describe, expect, it } from 'vitest';
import { savedMenuView } from '../../src/http/menu-views.js';
import { UNKNOWN_ID } from '../support/data.js';
import { refusal, useShop } from '../support/shop.js';

const shop = useShop();
const saved = () => shop.services.savedMenus;
const menu = (changes) => ({
  ...{ name: 'Sunday', recipeIds: ['lentil-soup', 'baked-salmon'], people: 4, portion: 'normal' },
  ...changes,
});
const namesOf = async (user) =>
  saved()
    .list(await shop.fresh(user))
    .map(({ name }) => name);

describe('R14 a saved menu', () => {
  it('keeps the dishes, the people and the portion, last saved first', async () => {
    const customer = await shop.as('customer');
    await saved().save(customer, menu());
    await saved().save(customer, menu({ name: 'Quick week' }));
    const [last, first] = saved().list(await shop.fresh(customer));
    expect([last.name, first]).toEqual(['Quick week', { ...menu(), id: first.id }]);
  });

  it('shows the label of each dish for one person with the chosen portion', async () => {
    const recipe = await shop.services.menus.get('lentil-soup', { people: 1, portion: 'large' });
    const { dishes } = savedMenuView(
      await saved().save(await shop.as('restaurant'), menu({ portion: 'large' })),
    );
    expect(dishes[0]).toMatchObject({
      id: 'lentil-soup',
      name: 'Red lentil soup',
      nutrition: recipe.nutrition,
    });
  });

  it('leaves out a dish that we do not cook any more', () => {
    const { dishes } = savedMenuView({ ...menu({ recipeIds: ['old-stew', 'lentil-soup'] }), id: UNKNOWN_ID });
    expect(dishes.map(({ id }) => id)).toEqual(['lentil-soup']);
  });

  it('can be changed and deleted, and keeps its place', async () => {
    const customer = await shop.as('customer');
    const { id } = await saved().save(customer, menu());
    await saved().save(customer, menu({ name: 'Quick week' }));
    // Its own name is not taken.
    await saved().edit(customer, id, menu({ people: 2 }));
    await saved().edit(customer, id, menu({ name: 'Long Sunday' }));
    expect(await namesOf(customer)).toEqual(['Quick week', 'Long Sunday']);
    for (let time = 0; time < 2; time += 1) await saved().remove(customer, id);
    expect(await namesOf(customer)).toEqual(['Quick week']);
  });

  it('needs a name of its own and dishes that exist', async () => {
    const customer = await shop.as('customer');
    await saved().save(customer, menu());
    await expect(saved().save(customer, menu({ name: 'SUNDAY' }))).rejects.toMatchObject({
      details: { fields: { name: expect.any(String) } },
    });
    const wrong = menu({ name: 'Other', recipeIds: ['lentil-soup', 'old-stew'] });
    await expect(saved().save(customer, wrong)).rejects.toMatchObject({
      details: { fields: { 'recipeIds.1': expect.any(String) } },
    });
  });

  it('is one of 30, and not one more', async () => {
    const customer = await shop.as('customer');
    const menus = Array.from({ length: 29 }, (_, index) => ({
      ...menu({ name: `Menu ${index}` }),
      id: `${index}`,
    }));
    await shop.store.users.update({ _id: customer._id }, { $set: { menus } });
    await saved().save(customer, menu());
    await expect(saved().save(customer, menu({ name: 'One more' }))).rejects.toThrow('30');
  });

  it('is not lost when two are saved at once', async () => {
    const customer = await shop.as('customer');
    await Promise.all(['One', 'Two', 'Three'].map((name) => saved().save(customer, menu({ name }))));
    expect((await namesOf(customer)).sort()).toEqual(['One', 'Three', 'Two']);
  });
});

describe('R3 a saved menu', () => {
  it('belongs to one customer', async () => {
    const [emma, jack] = [await shop.as('customer'), await shop.as('customer')];
    const { id } = await saved().save(emma, menu());
    expect(await refusal(saved().edit(jack, id, menu()))).toEqual(['NOT_FOUND']);
    await saved().remove(jack, id);
    expect([await namesOf(emma), await namesOf(jack)]).toEqual([['Sunday'], []]);
  });
});

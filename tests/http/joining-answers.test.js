import { describe, expect, it } from 'vitest';
import { createAsk } from '../support/answers.js';
import { PAPERS, detailsOf, newcomer } from '../support/applicants.js';
import { jpeg } from '../support/pictures.js';
import { idOf, useShop } from '../support/shop.js';

// As in answers.test.js: createAsk throws when an answer is not what docs/openapi.yaml says.
const shop = useShop();

describe('R8 the answers on the way in, and to a driver', () => {
  it('is what docs/openapi.yaml promises for somebody who wants to join', async () => {
    const { ask } = createAsk(shop);
    const [admin, body] = [await shop.as('admin'), await jpeg(600, 800)];
    for (const role of Object.keys(PAPERS)) {
      const user = await newcomer(shop, role);
      await ask(`put /application/${role}`, user, { body: detailsOf(role) });
      for (const query of PAPERS[role]) await ask('post /application/documents', user, { query, body });
      const { body: mine } = await ask('get /application', user);
      const [{ id: paper }] = mine.data.documents.filter(({ expires }) => expires);
      await ask('patch /application/documents/{id}', user, { id: paper, body: { expires: '2027-03-01' } });
      await ask('delete /application/documents/{id}', user, { id: paper });
      await ask('post /application/documents', user, { query: PAPERS[role][0], body });
      await ask('post /application/send', user);
      await ask('post /application/take-back', user);
      await ask('post /application/send', user);
      const id = idOf(user);
      const reason = 'We cannot read the date';
      await ask('post /admin/applications/{id}/return', admin, { id, body: { version: 2, reason } });
      await ask('post /application/send', user);
      const opened = await ask('post /admin/applications/{id}/approve', admin, { id, body: { version: 3 } });
      expect(opened.body.data).toMatchObject({ status: 'approved', person: { approved: true } });
    }
  });

  it('is what docs/openapi.yaml promises for stars after a delivery', async () => {
    const { ask } = createAsk(shop);
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[await shop.sell(), 1]]);
    await shop.advance(order, 'processing', 'shipped', 'delivered');
    const sent = { id: idOf(order), body: { about: 'driver', stars: 5, text: 'Kind.' } };
    const first = await ask('post /orders/{id}/ratings', customer, sent);
    const again = await ask('post /orders/{id}/ratings', customer, sent);
    expect([first.status, again.status]).toEqual([201, 200]);
  });

  it('is what docs/openapi.yaml promises for a job and for news', async () => {
    const { ask } = createAsk(shop);
    const [driver, customer] = [await shop.as('driver', { ride: 'foot' }), await shop.as('customer')];
    const order = await shop.buy(customer, [[await shop.sell(), 1]]);
    await shop.advance(order, 'processing');
    const taken = await ask('post /driver/jobs/{id}/take', driver, { id: idOf(order) });
    expect(taken.status).toBe(201);
    const back = await ask('post /driver/runs/{id}/give-back', driver, { id: taken.body.data.id });
    expect(back.status).toBe(204);
    const { items, unread } = (await ask('get /notices', customer)).body.data;
    expect([items.length, unread]).toEqual([2, 2]);
    await ask('post /notices/read', customer, { body: { ids: items.map(({ id }) => id) } });
    expect((await ask('get /notices', customer)).body.data.unread).toBe(0);
    const ids = [items[0].id];
    expect((await ask('post /notices/clear', customer, { body: { ids } })).status).toBe(204);
    expect((await ask('get /notices', customer)).body.data.items).toHaveLength(1);
  });
});

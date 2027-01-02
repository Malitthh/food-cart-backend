# Freshbee API

Freshbee is a marketplace for fresh food around Brisbane, Australia. Farms, stores, restaurants and drivers join it, each with their papers, and Freshbee checks them. Freshbee owns no shop and no van: a farm grows the food, a store near the customer keeps and packs it, and a driver from the same area brings it to the door. This is the API behind it, written with Node.js, [Express 5](https://expressjs.com) and [MongoDB](https://www.mongodb.com/docs/).

The hard part of a shop is not showing products. It is what happens when two people buy the last mango, when the nearest store has only half of the basket, when somebody changes a price in the browser, or when a customer opens another customer's order. This code answers those questions, and unit tests check the rules behind the answers.

The screens are in [food-cart-frontend](https://github.com/Malitthh/food-cart-frontend).

## What it can do

- **Shop.** Search, sort and review products, with nutrition values for each food
- **Menus.** Pick from 24 dishes, and say who eats. The API finds the right packs, tells what to have at home, and compares the cost with a restaurant. Customers and restaurants save menus under a name, with the nutrition for each person. Prices are worked out again each time
- **Joining.** A restaurant, farm, store or driver fills in a form, adds photos of the papers and sends it. An admin says yes, or sends it back with a reason. Until then the account can do nothing else. Only a customer at home starts at once
- **Stores.** The nearest one delivers, to homes at most 20 km away. Restaurants further out get large orders. If the store lacks something, the customer hears it before ordering and chooses: something similar, without it, from the next store, or wait for the supply trip. A store can ask a farm to bring more
- **Money.** Each order is split when it is at the door: the farm gets its full price, the store its share, the driver the delivery fee, and Freshbee what is left
- **Farmers** publish products, bring stock, and see what they earned. They make their own farm page, with a headline, photos and favourite products, and may give a product a photo of its own. Freshbee can also offer a product to a farm. Nothing is sold before both sides agree. **Restaurants** buy in bulk
- **Drivers** see the orders near them and take one. The first to say yes has it. A car is not needed: on foot or by bicycle somebody can bring food to a neighbour. A store can also plan a run with several stops
- **News.** Everybody hears about the own part of an order: the store that it came in, the drivers that it is packed, the buyer each step, and the admin when nobody answers in time
- **Stars.** After a delivery the buyer rates the store and the driver, each on its own. Products have their own reviews
- **The admin** reads the applications, approves products and photos, offers new products to farms, pays farms, stores and drivers, and sees all numbers and open tasks on one page

All products, prices, people and percentages here are made up. Only the nutrition values, suburbs and restaurant prices are real: [their sources](src/data/README.md).

## What you need

- [Node.js 22.12 or newer](https://nodejs.org/en/download). Check it with `node --version`
- [Git](https://git-scm.com/downloads)

You need no database and no account to look around.

## Quick start

```bash
git clone https://github.com/Malitthh/food-cart-backend.git
cd food-cart-backend
npm install
npm run demo
```

You should see this:

```
Freshbee API demo: http://localhost:5000/api/v1/health
Data: in-process store, new at every start.
```

Open http://localhost:5000/api/v1/products in a browser: that is the shop. Stop the demo with `Ctrl+C`.

Then run the tests in a second terminal:

```bash
npm test
```

About 2,000 tests pass in less than a minute. They are unit tests: they call our functions directly, without a server or a real MongoDB. What that leaves open is written in [the test strategy](docs/TEST-STRATEGY.md) under "What the tests do not prove".

## Demo accounts

The password is `Practice-123` for all of them. They exist only in the demo, and the demo answers only to your own computer.

| Email                         | Role       |
| ----------------------------- | ---------- |
| `customer@foodcart.example`   | customer   |
| `restaurant@foodcart.example` | restaurant |
| `farmer@foodcart.example`     | farmer     |
| `store@foodcart.example`      | store      |
| `driver@foodcart.example`     | driver     |
| `admin@foodcart.example`      | admin      |

## Who may do what

Everybody can browse the shop, price a basket, sign up and sign in. The rest needs a permission:

| To do this                              | Permission           | customer | restaurant | farmer | store | driver | admin |
| --------------------------------------- | -------------------- | -------- | ---------- | ------ | ----- | ------ | ----- |
| Own profile, password and news          | `profile:own`        | yes      | yes        | yes    | yes   | yes    | yes   |
| Calendar with the own dates             | `calendar:own`       | yes      | yes        | yes    | yes   | yes    | yes   |
| The own application and its papers      | `application:own`    |          | yes        | yes    | yes   | yes    |       |
| Close the own account                   | `account:close`      | yes      | yes        |        |       |        |       |
| Buy, orders, favourites, menus, reviews | `order:buy`          | yes      | yes        |        |       |        |       |
| Freshbee Plus                           | `plus:own`           | yes      |            |        |       |        |       |
| Business details, for bulk prices       | `business:own`       |          | yes        |        |       |        |       |
| Own farm page and photos                | `farm:own`           |          |            | yes    |       |        |       |
| Own money: coming, earned and paid      | `earnings:own`       |          |            | yes    | yes   | yes    |       |
| What stays with Freshbee, and the bonus | `terms:read`         |          |            | yes    | yes   |        | yes   |
| Own products, stock and deliveries      | `product:own`        |          |            | yes    |       |        |       |
| Take jobs and drive the own runs        | `run:drive`          |          |            |        |       | yes    |       |
| Read the stars from buyers              | `rating:read`        |          |            |        | yes   | yes    | yes   |
| Orders and the summary                  | `order:manage`       |          |            |        | yes   |        | yes   |
| Plan runs                               | `run:plan`           |          |            |        | yes   |        | yes   |
| Shelves and transfers                   | `stock:manage`       |          |            |        | yes   |        | yes   |
| Vehicles of a store                     | `vehicle:manage`     |          |            |        | yes   |        | yes   |
| Read applications, and decide           | `application:review` |          |            |        |       |        | yes   |
| Approve products and photos             | `product:review`     |          |            |        |       |        | yes   |
| Offer a product to a farm               | `product:offer`      |          |            |        |       |        | yes   |
| All numbers and open tasks              | `overview:read`      |          |            |        |       |        | yes   |
| Sales report                            | `report:sales`       |          |            |        |       |        | yes   |
| Pay farms, stores and drivers           | `payout:manage`      |          |            |        |       |        | yes   |
| Rename and close stores                 | `warehouse:manage`   |          |            |        |       |        | yes   |
| Accounts of customers and admins        | `user:manage`        |          |            |        |       |        | yes   |

A store has the same lists as the admin, but sees only its own orders, shelves and runs. `src/services/reach.js` decides that. A restaurant, farm, store or driver can do nothing but fill in the application until an admin has approved it.

The code has the same table in `src/access.js`. A test reads both and fails when they differ. Another test asks for every role and every protected endpoint whether the permission check lets it in.

## Use it by hand first

Do this before you read code. The commands work in Git Bash, macOS and Linux while the demo runs.

1. Sign in as a customer. The login is saved in the file `cookies.txt`:

   ```bash
   curl -c cookies.txt http://localhost:5000/api/v1/auth/login -H "Content-Type: application/json" -d '{"email":"customer@foodcart.example","password":"Practice-123"}'
   ```

2. Find something to buy, and copy its `id`:

   ```bash
   curl "http://localhost:5000/api/v1/products?q=strawberry"
   ```

3. Find the store next to you, and copy its `id`:

   ```bash
   curl "http://localhost:5000/api/v1/warehouses/nearest?city=New%20Farm&postalCode=4005"
   ```

4. Ask what 18 of them cost at your door. Which ways are there, and is the delivery free?

   ```bash
   curl http://localhost:5000/api/v1/orders/quote -H "Content-Type: application/json" -d '{"items":[{"productId":"ID","quantity":18}],"to":{"city":"New Farm","postalCode":"4005"}}'
   ```

5. Buy them. Take a `day` and `window` with `"open": true` from the last answer. Then send the same command again. How many orders do you have?

   ```bash
   curl -b cookies.txt http://localhost:5000/api/v1/orders -H "Content-Type: application/json" -H "Idempotency-Key: my-first-order" -d '{"items":[{"productId":"ID","quantity":18}],"address":{"name":"Emma Clarke","phone":"0491570006","line1":"24 Example Street","line2":"","city":"New Farm","postalCode":"4005"},"delivery":{"day":"DAY","window":"14-17"}}'
   ```

6. Try to cheat: add `,"priceCents":1` after `"quantity":18`, and use a new key.
7. Try to look at the money: `curl -b cookies.txt http://localhost:5000/api/v1/admin/reports/sales`
8. Cook for four, and see what a restaurant would take for it:

   ```bash
   curl http://localhost:5000/api/v1/menus/basket -H "Content-Type: application/json" -d '{"meals":[{"recipeId":"baked-salmon","people":4,"portion":"normal"}]}'
   ```

For each answer ask: _is this right for the customer, and for the shop?_

All endpoints are described in `docs/openapi.yaml`. Paste the file into the [Swagger Editor](https://editor.swagger.io) to read it as a page.

## How it is laid out

```
src/access.js        which role may do what
src/rules/           the business rules: money, distance, papers, menus, order steps, shop days
src/data/            suburbs, nutrition values and recipes, with their sources
src/schemas/         what input is allowed
src/routes/          the endpoints: address, permission, input, answer
src/http/            session cookie, limits, errors, what leaves the server
src/services/        the work: applications, checkout, shelves, jobs, runs, payouts, menus, reports
src/models/          how the data looks in MongoDB
src/store/           two databases with one interface: MongoDB, and one in the program for the demo
src/demo-data/       people, farms, products and four weeks of orders for the demo
tests/               unit tests: rules, limits, services, parts of HTTP, store, and the repo itself
```

Read [the architecture](docs/ARCHITECTURE.md) for the path of one request, [the test strategy](docs/TEST-STRATEGY.md) for what we test and why, and [the code guide](docs/CODE-GUIDE.md) for the principles, with weak and better examples from this repo.

## Commands

```bash
# everything GitHub checks: format, lint, unit tests with coverage
npm run check

# tests again after each change
npm run test:watch

# one risk, for example access
npm test -- -t "R3"

# one file
npm test -- tests/services/checkout.test.js

# the demo on a real MongoDB; the first run downloads it
npm run demo:mongo

# repair the layout of all files
npm run format
```

### Boundary values, a short example

Bugs sit at the edge of a rule. A farmer may announce 1 to 2,000 packs of a product, so we send 0, 1, 2,000 and 2,001: the two outside must be refused with a clear message, the two inside must pass. A table does this for every field of the API. [The test strategy](docs/TEST-STRATEGY.md) shows it step by step.

```bash
npm test -- -t "R17"
```

Try it: change `MAX_DAYS_AHEAD` in `src/rules/days.js` from 60 to 61, run the command, and read which test fails and why. Then put it back.

## How it keeps data safe

- **Nobody is trusted by default.** A route without a permission stops the server, and an unknown field is refused.
- **Views, not rows.** Each answer lists its fields. Strangers never see a person, exact stock or what a farmer gets.
- **Passwords** are stored with scrypt, 12 characters or more, and guessing is limited.
- **Sessions** are random keys in a cookie that scripts cannot read. Signing out ends them for real.
- **Papers are locked away.** Each photo of a document is encrypted with AES-256-GCM before it is saved. Only its owner and the admin can open it, and the key (`DOCUMENT_KEY`) lies outside the database.
- **A door stays closed until somebody has the job.** Before that a driver sees the suburb and the distance, not the name or the address. Ratings never say who wrote them.
- **Closing an account** removes the name, address and phone also from old orders and runs. The amounts stay for the books, and so do the name and ABN of a business on its old invoices.
- **Photos are made new.** A phone writes the place into every photo. We keep only the colours of the pixels in a picture of our own, never the sent file, and an admin looks at it before anybody else can. A farmer can change a caption later, so an admin can also take an approved photo down again.
- **Nobody sells in the name of a farm.** An offer of Freshbee reaches the shop only after the farmer says yes to exactly this version and price.
- **No card numbers.** Customers pay at the door.

What is still open is written in [the test strategy](docs/TEST-STRATEGY.md) under "Known limits". Found a hole? Please tell the owner in private, on the "Security" page of this repo, before you open an issue.

## Run it on your own server

1. Get a MongoDB that runs as a replica set. The free tier of [MongoDB Atlas](https://www.mongodb.com/docs/atlas/getting-started/) does. Checkout needs transactions, and a single MongoDB server has none.
2. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and `DOCUMENT_KEY`. The file explains each setting.
3. Make the first admin. Add `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` to `.env`, run `npm run create-admin`, and remove the three lines again.
4. Start with `npm start`.

With `NODE_ENV=production` the cookie works only over https.

## Your first change

Question: _can a customer see the newest products first?_ Start with a test. Put this in `tests/services/products.test.js`, inside `describe('R6 finding a product', ...)`:

```js
it('can show the newest product first', async () => {
  shop.time.now = new Date('2026-05-01T08:00:00Z');
  await shop.sell({ name: 'Older' });
  shop.time.now = new Date('2026-05-01T09:00:00Z');
  await shop.sell({ name: 'Newer' });
  expect(await find({ sort: 'new' })).toEqual(['Newer', 'Older']);
});
```

1. Run `npm test -- -t "newest product"`. It is **red**, because the shop does not know `new`.
2. In `src/schemas/input.js`, add `'new'` to the list of `sort` in `shopQuery`.
3. In `src/services/products.js`, add `new: { createdAt: -1 },` to `SORTS`. Run the test again: green.
4. Run `npm test`. Two tests are red now, because the new word is not written down yet. Add `- new` to the list of `sort` in `docs/openapi.yaml`, and `'new'` to the row `?sort` in `tests/support/limits.js`.
5. Run `npm run format` to repair the layout, then `npm run check`. All green: ready for a pull request.

Red, green, then the description. That is the whole way of working here.

## Learning path

| Step | Task                                                                                               | It is good when                                                                               |
| ---- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1    | Do "Use it by hand first" and write down each answer you did not expect                            | You can explain every status code you saw                                                     |
| 2    | In `src/services/shelves.js`, remove `quantity: { $gte: quantity }` from `take` and run the tests  | You can say which test caught it and what a customer would have suffered. Then put it back    |
| 3    | Do "Your first change"                                                                             | `npm run check` is green                                                                      |
| 4    | Add a role `packer` who sees accepted orders and nothing else                                      | You changed the two tables, and the access test covers your role without a new line           |
| 5    | Add a smallest order value of $10                                                                  | You tested $9.99 and $10.00, in the quote and in the order                                    |
| 6    | Let a customer move an order to another delivery time                                              | The old place is free again, a full time is refused, and two moves that overlap lose no place |
| 7    | An admin can approve a price nobody has seen, when the farmer edits at that moment. Close this gap | A test with both requests fails before your change and passes after it                        |

## Problems

| You see                                                             | Do this                                                                                                                             |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Port 5000 is in use`                                               | Another program has it; on a Mac it is often AirPlay. Use `PORT=5001 npm run demo`, or in PowerShell `$env:PORT=5001; npm run demo` |
| `MongoDB does not run on this computer`                             | Windows Smart App Control can block the downloaded MongoDB. Leave the protection on: `npm run demo` works without it                |
| `MongoDB must run as a replica set`                                 | Your database is a single server. Use Atlas, or start your own with `--replSet`                                                     |
| `429 Too many tries`                                                | Ten wrong passwords in 15 minutes. Wait, or start the demo again                                                                    |
| `403 This website may not change data here`                         | Your front end has another address. Add it to `WEB_ORIGINS`                                                                         |
| The login does not stay with `NODE_ENV=production` on your computer | The cookie needs https. Use `development` there                                                                                     |

Something else? Please open an issue.

## Contributing

Fork the repo, make a branch, and run `npm run check` before you open a pull request. A new rule needs a test that was red before your change.

## License

[MIT](LICENSE). The photos of the demo farms are not covered by it: each one has [its own licence](src/demo-data/photos/CREDITS.md).

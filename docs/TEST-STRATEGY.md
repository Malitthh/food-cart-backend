# Test strategy

What we test in the Freshbee API, why, and what we leave out.

## Who depends on it

- **A customer** pays cash at the door. They need the food they ordered, at the price they saw.
- **A restaurant** plans its menu around the delivery. Late or missing food costs it guests.
- **A farmer** needs to be paid once, in full, and to be the only one who changes the own products.
- **A driver** needs the right doors in a good order, enough room in the van, and the whole delivery fee.
- **A store** needs to trust what the shelves say, and to hear about an order at once.
- **Somebody who wants to join** hands us papers with a name and a face on them.
- **The admin** decides with the sales report. A wrong number leads to a wrong decision.
- **The front end** reads the answers. It breaks when a field changes.

## Risks

We start from what could hurt these people, then choose tests.

| Risk | What could go wrong                                                                  | How bad | How we test it                                                                                                               | Tests                                                                                                                                                                                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1   | Stock is sold twice, lost, or not given back                                         | High    | Calls that overlap, the same order sent twice, a fault half way                                                              | `services/checkout.test.js`, `services/orders.test.js`, `services/products.test.js`, `store/mongo.test.js`, `store/store.test.js`                                                                                                                                                                                  |
| R2   | Somebody pays a wrong amount                                                         | High    | Values around each limit, prices sent by the browser, bulk prices, the parts of an order                                     | `rules/rules.test.js`, `services/checkout.test.js`                                                                                                                                                                                                                                                                 |
| R3   | Somebody sees or changes what is not theirs                                          | High    | Every role at every endpoint, ids of other people, the last admin                                                            | `http/register.test.js`, `services/accounts.test.js`, `services/calendar.test.js`, `services/farm-page.test.js`, `services/orders.test.js`, `services/products.test.js`, `services/ratings.test.js`, `services/reach.test.js`, `services/reviews.test.js`, `services/runs.test.js`, `services/saved-menus.test.js` |
| R4   | A stranger gets into an account, or the server gives away secrets                    | High    | Wrong logins, copied cookies, weak passwords, database commands as input                                                     | `http/limits.test.js`, `http/protection.test.js`, `http/register.test.js`, `http/session.test.js`, `rules/config.test.js`, `rules/passwords.test.js`, `services/accounts.test.js`                                                                                                                                  |
| R5   | An order or a run takes a wrong step or gets stuck                                   | High    | Every pair of states, two people who plan the same order                                                                     | `rules/rules.test.js`, `services/orders.test.js`, `services/runs.test.js`                                                                                                                                                                                                                                          |
| R6   | The shop shows a product or photo nobody approved, or hides a good one               | Medium  | Approval, edits after approval, filters and pages                                                                            | `http/line-photos.test.js`, `rules/rules.test.js`, `services/farm-page.test.js`, `services/product-photos.test.js`, `services/products.test.js`, `services/reviews.test.js`, `store/demo-photos.test.js`                                                                                                           |
| R7   | The report or the calendar is wrong                                                  | Medium  | Cancelled orders, midnight in Brisbane, empty days, 42 and 43 days in the calendar                                           | `rules/rules.test.js`, `services/calendar.test.js`, `services/reports.test.js`, `store/seed.test.js`                                                                                                                                                                                                               |
| R8   | An answer changes shape and breaks the front end                                     | Medium  | What each endpoint would send is compared with the API description                                                           | `http/answers.test.js`, `http/joining-answers.test.js`, `http/register.test.js`, `schemas/openapi.test.js`                                                                                                                                                                                                         |
| R9   | We promise more deliveries than we can bring, or a time that has passed              | High    | The last place for two orders, closed windows, a cancelled order                                                             | `rules/rules.test.js`, `services/delivery.test.js`                                                                                                                                                                                                                                                                 |
| R10  | A review or a star from somebody who got nothing, or a wrong average                 | Medium  | Reviews before and after the delivery, changed reviews, five clicks at once                                                  | `services/ratings.test.js`, `services/reviews.test.js`                                                                                                                                                                                                                                                             |
| R11  | Data about customers or the business gets out                                        | High    | Every public answer is searched for people, margins and exact stock; a closed account leaves no trace                        | `http/privacy.test.js`, `services/calendar.test.js`, `services/ratings.test.js`, `services/reach.test.js`                                                                                                                                                                                                          |
| R12  | Food comes from the wrong store, late, or at a price nobody was told                 | High    | Addresses around 20 km, missing food, stock that changes meanwhile, a cancelled transfer                                     | `services/stock.test.js`, `services/warehouses.test.js`                                                                                                                                                                                                                                                            |
| R13  | A farm, store or driver is paid twice, too little, or too early                      | High    | Two admins press the button at once, values around the bonus limit                                                           | `services/payouts.test.js`                                                                                                                                                                                                                                                                                         |
| R14  | A recipe buys too little, or a label shows wrong calories                            | Medium  | The calories of every food are compared with its fat, protein and carbohydrate                                               | `rules/menus.test.js`, `services/menus.test.js`, `services/saved-menus.test.js`                                                                                                                                                                                                                                    |
| R15  | A sent file attacks the server, or a photo tells where a farmer lives                | High    | A photo with a place in it, a script in an SVG, wrong types, half files, values around each limit                            | `http/limits.test.js`, `http/protection.test.js`, `rules/pictures.test.js`, `services/photos.test.js`, `services/product-photos.test.js`                                                                                                                                                                           |
| R16  | A product or a price stands in the name of a farm that did not agree                 | High    | The yes to an old version, two answers at once, an admin who approves the own offer, another farm                            | `services/offers.test.js`, `services/product-photos.test.js`                                                                                                                                                                                                                                                       |
| R17  | Bad input is stored, or good input is refused                                        | High    | Every field of every request just outside, at and inside its limits, and one value of every other class                      | `schemas/limits.test.js`, `services/checkout.test.js`, `services/limits.test.js`, `services/products.test.js`                                                                                                                                                                                                      |
| R18  | Somebody works here without the right papers, or their papers get out                | High    | Each paper missing, run out or from somebody else, a form that changed while the admin read it, the saved file is unreadable | `rules/applications.test.js`, `services/applications.test.js`                                                                                                                                                                                                                                                      |
| R19  | An order waits and nobody notices, or a driver gets one that is too far or too heavy | High    | Each limit of distance and weight, two drivers who say yes at once, a job given back, minutes around each limit              | `rules/applications.test.js`, `services/jobs.test.js`, `services/ratings.test.js`, `services/reach.test.js`                                                                                                                                                                                                        |

Each group of tests starts with its risk, so you can run one: `npm test -- -t "R1"`. `tests/repo/repo.test.js` fails when a group has no risk, or when the last column is not true.

## Levels

| Level      | Where             | What it is good at                                                                              |
| ---------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| Rules      | `tests/rules/`    | Every combination in milliseconds, because there is no server and no data                       |
| Schemas    | `tests/schemas/`  | Every limit of every field, straight on the schema                                              |
| Services   | `tests/services/` | What the shop does, as plain function calls on the store in the program                         |
| HTTP parts | `tests/http/`     | Permissions, sessions, errors and what an answer shows, one function at a time                  |
| Store      | `tests/store/`    | The promises of a database: all or nothing, no lost change. Checked on the store in the program |
| Repo       | `tests/repo/`     | Documents, risks and the comment rule                                                           |

All of them are unit tests: `npm test` calls our functions directly. It starts no server and opens no real database.

## Techniques, each with one example

| Technique           | Plain meaning                                    | Example here                                                                                                                                        |
| ------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boundary values     | Test at the edge, because that is where bugs sit | Goods of $79.99 and $80.00; a password of 11, 12, 128 and 129 letters; a photo of 8 MB and one byte more                                            |
| Equivalence classes | One value from each group that behaves the same  | Quantity as zero, too many, half, text and object                                                                                                   |
| Decision table      | Test each combination of conditions              | Guest and 6 roles × every protected endpoint                                                                                                        |
| State change        | Test every step, also the forbidden ones         | All 25 pairs of order states                                                                                                                        |
| Race                | Do two things at the same moment                 | Two buyers for the last item or the last delivery place; two admins who demote each other. The calls overlap, but see "What the tests do not prove" |
| Contract check      | The answer has exactly the agreed fields         | `tests/http/answers.test.js` asks each endpoint once, and `tests/support/contract.js` compares                                                      |
| Error guessing      | Try what usually goes wrong                      | `{"$gt": ""}` as an email, `.*` as a search                                                                                                         |

## Boundary values, step by step

A farmer announces what the truck brings. The rule: 1 to 2,000 packs of one product.

1. **Find the edges.** They are 1 and 2,000.
2. **Test on both sides of each edge.** That makes four values, and each one catches another mistake:

| Value | Must be  | The mistake it finds                                |
| ----- | -------- | --------------------------------------------------- |
| 0     | refused  | Somebody forgot the lower limit                     |
| 1     | accepted | `> 1` was written where `>= 1` was meant            |
| 2,000 | accepted | `< 2000` was written where `<= 2000` was meant      |
| 2,001 | refused  | Somebody forgot the upper limit, or moved it by one |

3. **Add one value of every other class.** 1.5, the text "5", nothing at all, a list. All values of one class behave the same, so one is enough. 700 instead of 2,000 would find nothing new.
4. **Check the message too.** A refused value must name its field and say what is allowed: "Enter a whole number from 1 to 2,000".
5. **Prove that the test works.** Move the limit in the code by one. A test must fail. Then put it back.

`tests/support/limits.js` and `tests/support/work-limits.js` hold the limits of every field, written by hand. `tests/support/kinds.js` turns each limit into its values. So a new field needs one row and no new test, and `tests/schemas/openapi.test.js` fails when `docs/openapi.yaml` has a field without a row or without a limit.

Some limits need more than one field, a date or the stock: the price for many must be below the price for one, a delivery is at most 60 days ahead, the last piece can be sold. They are in `tests/services/limits.test.js`.

Nice to know: every letter counts as one, also "ë" and 🍎, although JavaScript says that the length of 🍎 is 2.

## Known limits

| What                                                                    | Why we accept it now                                                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| An admin may approve a price that the farmer changed a second before    | Rare, and the new price is in the list. It is in the learning path                                                          |
| Sign-up tells that an email is taken                                    | Hiding it needs a working e-mail service, which this project does not have                                                  |
| Distances are a straight line times 1.3, not the real road              | A route service needs an account. The price is still the same for everybody who lives there                                 |
| A driver who is switched off on the road leaves an open run             | An admin switches the account on again, and the driver finishes it                                                          |
| A store can cancel the order with the Plus fee after the month was used | Rare, and it costs us one delivery fee. A customer cannot do it alone                                                       |
| We look at papers, and do not ask the office that wrote them            | A real platform has a service for that. Here an admin reads each one                                                        |
| News appears on the page, not as an e-mail or on a locked phone         | Both need a service outside. An open page asks every half a minute                                                          |
| There is no "forgot my password"                                        | The same reason. An admin cannot set a password for somebody else either                                                    |
| A farmer cannot close the own account                                   | Products, stock and open payments must be settled first. An admin switches it off. That hides the farm but not its products |
| A caption or headline is public at once, like the story of the farm     | An admin can refuse the photo. Words that need a yes would need one for the story too                                       |
| A browser may show a hidden or deleted photo for up to an hour          | Only one that has shown it before. Nobody else gets it any more                                                             |

## What the tests do not prove

This repo keeps only unit tests. They are fast and run on any computer, but these parts of the API have no test here, or only half of one. Try them by hand before you change them or go live.

| Not proven                                            | What could be broken while every test is green                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The way of a request through the server, `src/app.js` | The guards are tested one by one, but not that they are switched on and in the right order. Nor the safety headers, broken JSON, a body over 20 kB and an unknown address |
| Slow or broken connections                            | An upload that takes minutes, or stops half way                                                                                                                           |
| The cookie in a real browser                          | The tests see what we ask Express to set, not what a browser stores and sends back                                                                                        |
| The start of the programs                             | `src/server.js`, `src/demo.js` and `scripts/create-admin.js` with real settings                                                                                           |
| A real MongoDB                                        | Transactions, unique values, indexes, and queries that [mingo](https://github.com/kofrasa/mingo) answers differently                                                      |
| Two requests at the same moment                       | The store in the program lets writers wait in line. So overlapping calls prove our rule, not what MongoDB does when they clash                                            |

The last two matter most for money and stock. `npm run demo:mongo` starts the API on a real MongoDB, so you can at least try a checkout there.

## What we do not test, and why

- **Load.** The demo keeps everything in memory, so its speed says nothing about a real server.
- **The libraries.** We trust Express and Mongoose, and test only how we use them.
- **Payment.** Customers pay cash. No card number ever comes near this API.
- **The screens.** This repo has no pages, only the API. The front end repo tests its own code.

## When is it good enough?

- `npm run check` is green, with at least 95% of the measured lines run by tests. `vitest.config.js` names the files that are not measured. The number is a floor, not a goal.
- A change in a part that has no test was tried by hand, and the pull request says how.
- `npm audit` finds nothing of level high or above.
- A failure is explained before anyone runs the tests again. Running until it is green hides bugs.

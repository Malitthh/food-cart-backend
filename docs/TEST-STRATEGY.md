# Test strategy

What we test in the Pipcart API, why, and what we leave out.

## Who depends on it

- **A customer** pays cash at the door. They need the food they ordered, at the price they saw.
- **A restaurant** plans its menu around the delivery. Late or missing food costs it guests.
- **A farmer** needs to be paid once, in full, and to be the only one who changes the own products.
- **A driver** needs the right doors in a good order, and enough room in the van.
- **An employee** needs to trust what the shelves say.
- **The admin** decides with the sales report. A wrong number leads to a wrong decision.
- **The front end** reads the answers. It breaks when a field changes.

## Risks

We start from what could hurt these people, then choose tests.

| Risk | What could go wrong                                                      | How bad | How we test it                                                                                                  | Tests                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | Stock is sold twice, lost, or not given back                             | High    | Many buyers at the same moment, repeated requests, a fault half way                                             | `api/checkout.test.js`, `api/orders.test.js`, `api/products.test.js`, `store/store.test.js`, `api/races.test.js`                                                                                          |
| R2   | Somebody pays a wrong amount                                             | High    | Values around each limit, prices sent by the browser, bulk prices, the fee for Plus                             | `api/checkout.test.js`, `api/money.test.js`, `rules/rules.test.js`, `api/review.test.js`                                                                                                                  |
| R3   | Somebody sees or changes what is not theirs                              | High    | Every role at every endpoint, ids of other people, the last admin                                               | `api/access.test.js`, `api/orders.test.js`, `api/products.test.js`, `api/reviews.test.js`, `api/runs.test.js`, `api/users.test.js`, `api/review.test.js`, `api/farm-page.test.js`, `api/calendar.test.js` |
| R4   | A stranger gets into an account, or the server gives away secrets        | High    | Wrong logins, copied cookies, weak passwords, database commands as input                                        | `api/accounts.test.js`, `api/protection.test.js`, `api/start.test.js`, `api/users.test.js`, `rules/config.test.js`, `rules/passwords.test.js`                                                             |
| R5   | An order or a run takes a wrong step or gets stuck                       | High    | Every pair of states, two people who plan the same order                                                        | `api/orders.test.js`, `api/runs.test.js`, `api/vehicles.test.js`, `rules/rules.test.js`, `api/review.test.js`                                                                                             |
| R6   | The shop shows a product or photo nobody approved, or hides a good one   | Medium  | Approval, edits after approval, filters and pages                                                               | `api/products.test.js`, `api/reviews.test.js`, `rules/rules.test.js`, `api/farm-page.test.js`, `api/product-photos.test.js`, `store/demo-photos.test.js`                                                  |
| R7   | The report or the calendar is wrong                                      | Medium  | Cancelled orders, midnight in Brisbane, empty days, 42 and 43 days in the calendar                              | `api/reports.test.js`, `rules/rules.test.js`, `store/seed.test.js`, `api/calendar.test.js`                                                                                                                |
| R8   | An answer changes shape and breaks the front end                         | Medium  | Every answer in every API test is compared with the API description                                             | `api/contract.test.js`, `api/start.test.js`                                                                                                                                                               |
| R9   | We promise more deliveries than we can bring, or a time that has passed  | High    | The last place for two buyers, closed windows, a cancelled order                                                | `api/delivery.test.js`, `rules/rules.test.js`                                                                                                                                                             |
| R10  | A review from somebody who never got the product, or a wrong average     | Medium  | Reviews before and after the delivery, changed reviews, five clicks at once                                     | `api/reviews.test.js`                                                                                                                                                                                     |
| R11  | Data about customers or the business gets out                            | High    | Every public answer is searched for people, margins and exact stock; a closed account leaves no trace           | `api/privacy.test.js`, `api/review.test.js`, `api/farm-page.test.js`, `api/calendar.test.js`                                                                                                              |
| R12  | Food comes from the wrong warehouse, late, or at a price nobody was told | High    | The nearest one lacks something, the stock changes meanwhile, a transfer is cancelled                           | `api/stock.test.js`, `api/warehouses.test.js`                                                                                                                                                             |
| R13  | A farmer is paid twice, too little, or too early                         | High    | Two admins press the button at once, values around the bonus limit                                              | `api/money.test.js`                                                                                                                                                                                       |
| R14  | A recipe buys too little, or a label shows wrong calories                | Medium  | The calories of every food are compared with its fat, protein and carbohydrate                                  | `api/menus.test.js`, `rules/menus.test.js`                                                                                                                                                                |
| R15  | A sent file attacks the server, or a photo tells where a farmer lives    | High    | A photo with a place in it, a script in an SVG, wrong types, half files, values around each limit, slow uploads | `api/photos.test.js`, `api/product-photos.test.js`, `rules/pictures.test.js`                                                                                                                              |
| R16  | A product or a price stands in the name of a farm that did not agree     | High    | The yes to an old version, two answers at once, staff who approve their own offer, another farm                 | `api/offers.test.js`, `api/product-photos.test.js`                                                                                                                                                        |

Each group of tests starts with its risk, so you can run one: `npm test -- -t "R1"`. `tests/repo/repo.test.js` fails when a group has no risk, or when the last column is not true.

## Levels

| Level | Where          | What it is good at                                                            |
| ----- | -------------- | ----------------------------------------------------------------------------- |
| Rules | `tests/rules/` | Every combination in milliseconds, because there is no server and no data     |
| API   | `tests/api/`   | The whole way from the request to the data and back, as the front end sees it |
| Store | `tests/store/` | The promises both databases must keep: all or nothing, no lost change         |
| Repo  | `tests/repo/`  | Documents, risks and the comment rule                                         |

The API and store tests run on two databases. `npm test` uses the fast one in the program. `npm run test:mongo` uses a real MongoDB, where writers really clash. GitHub runs both for every pull request.

## Techniques, each with one example

| Technique           | Plain meaning                                    | Example here                                                                                             |
| ------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Boundary values     | Test at the edge, because that is where bugs sit | Goods of $79.99 and $80.00; a password of 11, 12, 128 and 129 letters; a photo of 8 MB and one byte more |
| Equivalence classes | One value from each group that behaves the same  | Quantity as zero, too many, half, text and object                                                        |
| Decision table      | Test each combination of conditions              | Guest and 6 roles × every protected endpoint                                                             |
| State change        | Test every step, also the forbidden ones         | All 25 pairs of order states                                                                             |
| Race                | Do two things at the same moment                 | Two buyers for the last item or the last delivery place; two admins who demote each other                |
| Contract check      | The answer has exactly the agreed fields         | `tests/support/contract.js` looks at each answer                                                         |
| Error guessing      | Try what usually goes wrong                      | `{"$gt": ""}` as an email, `.*` as a search                                                              |

## Known limits

| What                                                                  | Why we accept it now                                                                                                        |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Staff may approve a price that the farmer changed a second before     | Rare, and staff see the new price in the list. It is in the learning path                                                   |
| Sign-up tells that an email is taken                                  | Hiding it needs a working e-mail service, which this project does not have                                                  |
| Distances are a straight line times 1.3, not the real road            | A route service needs an account. The price is still the same for everybody who lives there                                 |
| A driver who is switched off on the road leaves an open run           | An admin switches the account on again, and the driver finishes it                                                          |
| Staff can cancel the order with the Plus fee after the month was used | Rare, and it costs us one delivery fee. A customer cannot do it alone                                                       |
| There is no "forgot my password"                                      | The same reason. An admin cannot set a password for somebody else either                                                    |
| A farmer cannot close the own account                                 | Products, stock and open payments must be settled first. An admin switches it off. That hides the farm but not its products |
| A caption or headline is public at once, like the story of the farm   | Staff can refuse the photo. Words that need a yes would need one for the story too                                          |
| A browser may show a hidden or deleted photo for up to an hour        | Only one that has shown it before. Nobody else gets it any more                                                             |

## What we do not test, and why

- **Load.** The demo keeps everything in memory, so its speed says nothing about a real server.
- **The libraries.** We trust Express and Mongoose, and test only how we use them.
- **Payment.** Customers pay cash. No card number ever comes near this API.
- **The screens.** They have their own tests in the front end repo.

## When is it good enough?

- `npm run check` is green, with at least 95% of the lines run by tests. The number is a floor, not a goal.
- The MongoDB tests are green on GitHub, not skipped.
- `npm audit` finds nothing of level high or above.
- A failure is explained before anyone runs the tests again. Running until it is green hides bugs.

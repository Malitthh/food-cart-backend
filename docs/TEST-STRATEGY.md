# Test strategy

What we test in the Pipcart API, why, and what we leave out.

## Who depends on it

- **A customer** pays cash at the door. They need the food they ordered, at the price they saw.
- **A supplier** needs their products, prices and stock to be changed by nobody else.
- **An employee** needs to know what to pack and which vehicle is free.
- **The admin** decides with the sales report. A wrong number leads to a wrong decision.
- **The front end** reads the answers. It breaks when a field changes.

## Risks

We start from what could hurt these people, then choose tests.

| Risk | What could go wrong                                                     | How bad | How we test it                                                              | Tests                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | Stock is sold twice, lost, or not given back                            | High    | Many buyers at the same moment, repeated requests, a fault half way         | `api/checkout.test.js`, `api/orders.test.js`, `api/products.test.js`, `store/store.test.js`                                                   |
| R2   | The customer pays a wrong amount                                        | High    | Values around the free delivery limit, prices sent by the browser           | `api/checkout.test.js`, `rules/rules.test.js`                                                                                                 |
| R3   | Somebody sees or changes what is not theirs                             | High    | Every role at every endpoint, ids of other people, the last admin           | `api/access.test.js`, `api/orders.test.js`, `api/products.test.js`, `api/reviews.test.js`, `api/users.test.js`                                |
| R4   | A stranger gets into an account, or the server gives away secrets       | High    | Wrong logins, changed tokens, database commands as input, unsafe settings   | `api/accounts.test.js`, `api/protection.test.js`, `api/start.test.js`, `api/users.test.js`, `rules/config.test.js`, `rules/passwords.test.js` |
| R5   | An order takes a wrong step or gets stuck                               | High    | Every pair of states, one vehicle for two orders                            | `api/orders.test.js`, `api/vehicles.test.js`, `rules/rules.test.js`                                                                           |
| R6   | The shop shows a product nobody approved, or hides a good one           | Medium  | Approval, edits after approval, filters and pages                           | `api/products.test.js`, `api/reviews.test.js`, `rules/rules.test.js`                                                                          |
| R7   | The report shows wrong numbers                                          | Medium  | Cancelled orders, midnight in Brisbane, empty days                          | `api/reports.test.js`, `rules/rules.test.js`, `store/seed.test.js`                                                                            |
| R8   | An answer changes shape and breaks the front end                        | Medium  | Every answer in every API test is compared with `docs/openapi.yaml`         | `api/contract.test.js`, `api/start.test.js`                                                                                                   |
| R9   | We promise more deliveries than we can bring, or a time that has passed | High    | The last place for two buyers, closed windows, a cancelled order            | `api/delivery.test.js`                                                                                                                        |
| R10  | A review from somebody who never got the product, or a wrong average    | Medium  | Reviews before and after the delivery, changed reviews, five clicks at once | `api/reviews.test.js`                                                                                                                         |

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

| Technique           | Plain meaning                                    | Example here                                                                              |
| ------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Boundary values     | Test at the edge, because that is where bugs sit | Goods of $79.99 and $80.00; a password of 7, 8, 72 and 73 letters                         |
| Equivalence classes | One value from each group that behaves the same  | Quantity as zero, too many, half, text and object                                         |
| Decision table      | Test each combination of conditions              | Guest and 4 roles × every protected endpoint                                              |
| State change        | Test every step, also the forbidden ones         | All 25 pairs of order states                                                              |
| Race                | Do two things at the same moment                 | Two buyers for the last item or the last delivery place; two admins who demote each other |
| Contract check      | The answer has exactly the agreed fields         | `tests/support/contract.js` looks at each answer                                          |
| Error guessing      | Try what usually goes wrong                      | `{"$gt": ""}` as an email, `.*` as a search                                               |

## Known limits

| What                                                                | Why we accept it now                                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Staff may approve a price that the supplier changed a second before | Rare, and staff see the new price in the list. It is step 6 of the learning path |
| A stolen cookie works until it is 8 hours old, also after logout    | The cookie is hidden from scripts, and a new password ends all sessions          |
| Sign-up tells that an email is taken                                | Hiding it needs a working e-mail service, which this project does not have       |
| There is no "forgot my password"                                    | The same reason. An admin cannot set a password for somebody else either         |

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

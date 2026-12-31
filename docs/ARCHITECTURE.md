# Architecture

## The path of one request

```mermaid
flowchart LR
  B[Browser] --> W[food-cart-frontend]
  W -->|/api/v1| G[Guards<br/>origin, session, limits]
  G --> A{Permission?<br/>access.js}
  A -->|no| E[401 or 403]
  A -->|yes| I[Input check<br/>schemas]
  I -->|wrong| V[400 with fields]
  I --> S[Service<br/>rules and transaction]
  S --> D[(Store<br/>MongoDB or in-process)]
  S --> O[View<br/>chosen fields only]
  O --> B
```

The order matters. A person without the right gets 403 before we look at the input, so an error message never tells them more.

| Layer           | Its one job                                                          | It never                             |
| --------------- | -------------------------------------------------------------------- | ------------------------------------ |
| `src/routes/`   | Says which address needs which permission, input and answer          | Decides a business rule              |
| `src/services/` | Does the work, inside a transaction when more than one thing changes | Knows about HTTP requests or cookies |
| `src/rules/`    | Answers questions from its input alone: fee, next step, shop day     | Reads data or the clock              |
| `src/store/`    | Finds and saves                                                      | Knows what an order means            |
| `src/http/`     | Cookie, limits, errors, views                                        | Touches the database                 |

`src/app.js` puts the parts together. It gets the store, the clock and the log from outside. So a test can move the clock 8 hours, and the demo can use another store.

## Checkout in six steps

1. Look for an earlier order with the same `Idempotency-Key`. If there is one, answer with it.
2. Check that the delivery time is still open, and start a transaction.
3. For each line, take the stock with one command: _find this product if it is approved and has enough, and lower the stock_. The database does this as one step, so two buyers cannot both get the last item.
4. If a line fails, throw. The transaction puts everything back, and the answer lists every short line.
5. Take one place in the delivery time, also with one command: _add one if fewer than eight are taken_. If it is full, the stock goes back too.
6. Copy names and prices from the products into the order, add the fee, save.

The browser sends ids, quantities, an address and a delivery time. Nothing else counts. Step 1 comes before step 2 on purpose: a repeated order gets its answer, even when its delivery time has closed since.

## Decisions, and what they cost

**Two stores.** A demo must start on any computer, also where MongoDB cannot be installed or is blocked. The in-process store runs the same MongoDB queries with the library [mingo](https://github.com/kofrasa/mingo) and checks data with the same Mongoose models. The cost: it lets writers wait in line, while MongoDB lets them clash and try again. Only the real one can prove that part, so GitHub runs the API tests on both.

**Transactions need a replica set.** That is more work to set up. In return, a checkout is never half done.

**The session is a signed cookie, not a row in the database.** Every request still loads the account, so a new role or a switched-off account works at once. The cost: logout removes the cookie from the browser, but a stolen copy stays valid for up to 8 hours. A new password ends all sessions.

**Limits are counted inside one program.** Two servers would each allow ten wrong logins. Before you run more than one, give `express-rate-limit` a shared store.

**The rating is stored with the product.** Each product keeps the sum and the number of its stars, so a list of 24 products needs no extra search. The cost: a changed review must correct the sum in the same transaction.

**Order numbers may have gaps.** The number is taken before the transaction, so buyers do not wait for each other. A failed checkout leaves a gap.

# Code guide

How this code is written, and why. The weak examples come from the first version of this repo, from 2022.

## Principles

| Principle                        | Plain meaning                                                  | See it in                                                             |
| -------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- |
| One job each                     | A file has one reason to change                                | `src/routes/` knows addresses, `src/services/` knows the shop         |
| Say it once                      | A rule lives in one place                                      | The free delivery limit is only in `src/rules/money.js`               |
| Refuse by default                | What nobody allowed is forbidden                               | Unknown fields give 400; a route without a permission stops the start |
| Never trust the browser          | It may ask, the server decides                                 | `src/services/orders.js` reads prices itself                          |
| Give parts from outside          | A function gets its clock and store, it does not look for them | `src/app.js`                                                          |
| Do not change data in place      | Make a new value, so nobody is surprised                       | `src/store/memory.js` replaces rows                                   |
| Fail early, with a clear message | Stop at the start, not at the first customer                   | `src/config.js`                                                       |
| Keep it simple                   | No layer without a reason                                      | A route is a short list of facts, not a class                         |

## Weak and better

### 1. People do not choose their own role

```js
// weak: send "role": "admin" and you are the boss
User.create({
  name: req.body.name,
  password: req.body.password,
  role: req.body.role,
});
```

```js
// better: only the doors that are open to everybody, and every other field is refused
as: z.enum(['customer', 'restaurant', 'farmer']).default('customer'),
```

### 2. Check and change in one step

```js
// weak: two buyers both read stock 1, and both save 0
req.body.orderItems.forEach(async (item) => {
  const product = await Product.findById(item.id);
  product.stock = product.stock - item.quantity;
  await Product.findByIdAndUpdate(item.id, product);
});
```

```js
// better: the database lowers the stock only if there is enough
const enough = { productId, warehouseId, quantity: { $gte: quantity } };
const shelf = await tx.shelves.update(enough, {
  $inc: { quantity: -quantity },
});
```

The weak one has a second fault. `forEach` does not wait for `async` work, so the customer hears "success" before anything happened, and also when it fails.

### 3. Close the door before you open the shop

```js
// weak: this list comes before the login check, so everybody can read all orders
router.route('/').get(orderController.getAllOrders);
router.use(protect);
```

```js
// better: a route must name its permission, and the server does not start without one
{ method: 'get', path: '/staff/orders', access: 'order:manage', ... }
```

In the weak one safety depends on the order of lines. In the better one you cannot forget it.

### 4. Save only what may change

```js
// weak: a filtered copy is made, and then the full body is saved
const filteredBody = filterObj(req.body, 'orderItems');
await Order.findByIdAndUpdate(req.params.id, req.body);
```

```js
// better: a schema names the allowed fields, and an order only moves one known step
body: input.orderStep,
```

Nobody noticed the unused copy, because no test tried to change the price of an order. Now `no-unused-vars` stops the build, and a test tries.

### 5. Do not tell a stranger what was wrong

```js
// weak: 404 for an unknown email, 401 for a wrong password
if (!user) return next(new AppError(`No User found against email ${email}`, 404));
```

```js
// better: one answer, after the same slow work
const correct = await passwords.verify(password, user?.passwordHash);
if (!correct || !user.active) throw wrongLogin();
```

With the weak one, a stranger can find out who has an account here.

### 6. A log is not a diary

```js
// weak: every password is now in the log file
console.log(candidate_Password);
```

```js
// better: only a surprise is logged, and never the input
log.error({
  message: 'Request failed',
  method: req.method,
  path: req.path,
  stack: error.stack,
});
```

### 7. Choose what leaves the server

```js
// weak: the whole row goes out, with every field that somebody adds next year
res.status(200).json({ data: { product } });
```

```js
// better: a view names each field, and it knows who is reading
stock: Math.min(product.stock, maxPerLine(reader)),
```

The exact stock looks harmless. But read it every evening, and you know what a shop sells in a day.

## Comments

- At most **2 lines**, or **5** in a block above a function or type. Type notes such as `@param` do not count.
- At most **120 characters** in any line, code too.
- Write **why**: a limit, a trap, a decision. The code already says what it does.
- No history, no `TODO`, no switched-off code. Git remembers the old version.

```js
// weak: says what the next line already says
// send the email

// better: you could not know this from the code
// Two admins removing each other at the same time read different rows. Writing one shared row makes them clash.
```

## What checks these rules

| Rule                                                              | Checked by                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| Comment length, leftovers, switched-off code                      | `npm run lint`, with our own rule in `scripts/comment-rules.js` |
| Line and file length, unused names, no `console` in the API       | `npm run lint`                                                  |
| Layout                                                            | `npm run format:check`                                          |
| Documents, risks and the access table match the code              | `npm test`                                                      |
| `docs/openapi.yaml` matches the routes, the input and the answers | `npm test`                                                      |

`npm run check` runs all of them, and GitHub does the same for every pull request. A rule that only lives in a document is soon forgotten.

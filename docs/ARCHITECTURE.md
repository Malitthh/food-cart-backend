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

## Checkout, step by step

1. Look for an earlier order with the same `Idempotency-Key`. If there is one, answer with it.
2. Find the point on the map for the address, and the store that is nearest.
3. Work out the ways to bring the basket: `near`, or `next` and `transfer` when something is missing there. Take the one the customer chose.
4. Check that the delivery time is still open for that way, and start a transaction.
5. For each line, take the stock with one command: _find this shelf if it has enough, and lower it_. The database does this as one step, so two buyers cannot both get the last item.
6. If a line fails, throw. The transaction puts everything back, and the answer says what changed.
7. Take the places in the delivery time, also with one command. If it is full, the stock goes back too.
8. Copy names and prices from the products into the order, add the fees, save. If goods must move first, plan that transfer in the same transaction.

The browser sends ids, quantities, an address, a delivery time and the chosen way. Prices, distances and totals never come from it. It may send the total that the customer saw (`expectedCents`): if that is no longer right, the API asks again instead of charging more. Step 1 is first on purpose: a repeated order gets its answer, even when its delivery time has closed since.

## From the order to the door

```mermaid
flowchart LR
  O[Order placed] --> S[Nearest store<br/>hears it]
  S -->|accepts and packs| J[Drivers nearby<br/>hear it]
  J -->|first yes has the job| D[Picks up, delivers]
  D --> R[Buyer rates the store<br/>and the driver]
  S -->|no answer in time| A[Admin sees it]
  J -->|nobody takes it| A
```

A message is saved in the same transaction as the step it tells about, so there is no step without its message and no message without its step. `src/rules/waiting.js` says how long is too long. Nothing runs in the background for that: the page of the admin asks the rule each time it opens, so a late order cannot be missed because a timer stopped.

Who can bring an order is a question of distance and weight: `src/rules/carry.js`. Somebody on foot gets small orders around the corner, a van gets all of them. Two drivers who say yes at the same moment both try to put the order on a run of their own, and only one of them can.

## Somebody wants to join

| State      | Who acts      | What is possible                                                         |
| ---------- | ------------- | ------------------------------------------------------------------------ |
| `draft`    | the applicant | fill in the form, add and remove papers, send it when nothing is missing |
| `sent`     | the admin     | open the papers, say yes, or send it back with a reason                  |
| `returned` | the applicant | the same as in a draft, with the reason on top                           |
| `approved` | both          | the account works. New papers before the old ones run out                |

`src/rules/applications.js` says which papers each role needs. A yes names the version that the admin has read, so a form that changed meanwhile is not approved unseen. A store gets its building and a driver the vehicle in the same transaction.

The papers go the way of a photo, described below, with two differences: they are encrypted before they are saved, and no address gives them to anybody but the owner and the admin.

## A photo, step by step

1. The guards look at the session and the role. Only then the body is read, at most 8 MB, and only at this one address. Everywhere else 20 kB stay the limit.
2. At most 60 photos an hour and 3 at once for one farmer. Two pictures are unpacked at the same time, the others wait.
3. The head of the file says what it is. Its name and type are not believed. JPEG, PNG and WebP go on. SVG, GIF, moving pictures and more than 50 million pixels do not.
4. [sharp](https://sharp.pixelplumbing.com) turns the picture upright, makes it at most 1600 pixels long, and gives back the plain colours. The place, the camera and everything else in the file end here.
5. From these colours we write a new WebP, with less quality until it fits into 400 kB. The sent file is never saved.
6. The photo waits as a `draft`, like a product. An admin says yes, or no with a reason.

`GET /photos/{id}` gives an approved photo to everybody. A waiting or refused one exists only for its farmer and for the admin. Everybody else gets the same 404 as for an id that never existed. When an admin switches a farmer off, the farm and all its photos hide in the same way. Nothing is deleted, because an admin also switches people on again.

## The photo of a product

A product shows a picture from the list, or one photo of its own. The way is the same as above, with three differences: the sent picture must be a square of at least 600 pixels, it comes out as 1000 x 1000, and it counts for the product, not for the 12 photos of the farm.

The product row holds `photoId`, the photo that shows, and `newPhotoId`, the one that waits. A yes moves the second to the first and deletes the old photo, all in one transaction. So a product that is for sale never leaves the shop because of a new photo. The picture from the list stays saved as `image`: it is there when the photo is hidden or deleted.

A line of an order shows the photo that its product has in the shop today, not the one from the day of the order. The order does not save it, because the old photo is deleted when the next one comes, and a refused one must not come back. Without a photo, or when the product is no longer in the shop, the line shows `image` as it was on that day.

## A product needs two yeses

| Who starts | First step                                   | Second step                                                         |
| ---------- | -------------------------------------------- | ------------------------------------------------------------------- |
| Farmer     | creates a product: `draft`                   | an admin says yes: `approved`, or no: `rejected`                    |
| Freshbee   | creates it for one farm: `offered`           | the farmer says yes: `approved`, or no: `declined`                  |
| Freshbee   | the same, but the farmer wants another price | it becomes a `draft` with the new price, and an admin decides again |

An offer has states of its own because every other rule asks for `draft`, `approved` or `rejected` by name. Shop, review, deliveries and stock leave an offer alone without knowing that offers exist.

Each change of an offer gives it a new version number, and the answer of the farmer must name the version. Without it, a price that changes in the same second would be accepted unseen.

## Decisions, and what they cost

**Two stores.** A demo must start on any computer, also where MongoDB cannot be installed or is blocked. The in-process store runs the same MongoDB queries with the library [mingo](https://github.com/kofrasa/mingo) and checks data with the same Mongoose models. The cost: it lets writers wait in line, while MongoDB lets them clash and try again. Only the real one can prove that part, and the tests of this repo do not run on it. [The test strategy](TEST-STRATEGY.md) says what that leaves open.

**Transactions need a replica set.** That is more work to set up. In return, a checkout is never half done.

**The session is a row in the database, and the cookie is only its key.** The database keeps a hash of that key, so a stolen backup opens no account. Signing out deletes the row, and a copied cookie dies with it. The cost: one more search for every request.

**Limits are counted inside one program.** Two servers would each allow ten wrong logins. Before you run more than one, give `express-rate-limit` a shared store.

**The rating is stored with the product, the store and the driver.** Each keeps the sum and the number of its stars, so a list of 24 products needs no extra search. The cost: a changed review must correct the sum in the same transaction.

**Photos lie in the database.** A backup has everything, both stores work the same, and deleting a farm photo is one transaction. The bytes have a collection of their own, so a list can never load them. The cost: the database does the work of a file server. With thousands of farms, move `photoFiles` to a file store.

**A photo stays in one browser, not in a shared cache.** A browser may keep a photo for an hour. Longer is too long for something that can be hidden or refused, and to ask each time is a question for every photo of a page. A copy between us and the reader would live on after the farmer deletes the photo. The cost: each new visitor asks this API.

**Numbers do not count.** An order is called `FC-7K3F-9QXD`, not number 1,204. Two orders a week apart would tell any customer how much we sell.

**The shop says less than it knows.** Stock ends at ten, which means "ten or more", delivery times say "2 left" only when it is true, and what Freshbee keeps is shown to farmers, not to customers. The percentages in this code are samples. A real shop keeps its own out of a public repo. Farmers, stores and the admin see the exact numbers. The cost: two views of one product.

**One order comes from one store.** If the nearest one lacks something, the customer chooses: something similar that is there, everything from the next one, or wait until the missing goods come with the next supply trip. We never send two vans to one door.

**A store comes only as far as it pays.** Nobody drives 85 km for one garlic. Homes get food from stores within 20 km. A restaurant further away can order too when the basket is large, and pays for each extra kilometre. The limit follows the sum, so the answer to a basket says what is missing for it.

**Money is written down at the door.** Each delivered order makes one row for each farm, one for the store that packed it, one for the driver, and one for a store that sent goods. A payout marks those rows, and a marked row cannot be paid again.

**The driver gets the whole fee, also when delivery is free.** Then it comes from the part of Freshbee. So a small order can cost us money, and the sales report shows that day below zero instead of hiding it.

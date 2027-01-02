# Photos of the demo farms

Put a photo at `FARM/NN.webp`, for example `orchard/01.webp`. FARM is the `key` in `src/demo-data/partners.js`, and 01 is the cover. A farm has at most 12.

Then add one entry to `captions.json`, and one row to [CREDITS.md](CREDITS.md). Only use a photo whose licence allows it, because this repo is public:

```json
{
  "orchard/01.webp": {
    "caption": "Peaches in the morning",
    "author": "Name of the photographer",
    "source": "https://where-it-comes-from.example/photo",
    "licence": "CC BY 4.0"
  }
}
```

`"status": "draft"` leaves a photo waiting, so the demo shows the admin something to approve. Without photos the demo works too. `npm test` checks that every photo has its entry and its row.

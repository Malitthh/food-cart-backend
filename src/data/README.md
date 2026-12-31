# Data from other people

All products, prices, people and farms of the demo are made up. These three things are real, so they need a source.

| File             | What                                                                            | Source                                                                                                                                                                                                                                            | Licence                                                                                         |
| ---------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `places.json`    | Suburbs and towns within 130 km of Brisbane, with postcode and point on the map | [GeoNames](https://www.geonames.org), postal codes of Australia                                                                                                                                                                                   | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We kept Queensland and four decimals |
| `nutrition.json` | Energy and nutrients of each food, for 100 g                                    | [USDA FoodData Central](https://fdc.nal.usda.gov), SR Legacy                                                                                                                                                                                      | Public domain                                                                                   |
| `eating-out.js`  | What a similar dish costs in a restaurant                                       | [Time Out Sydney](https://www.timeout.com/sydney/news/revealed-the-average-sydney-prices-of-classic-dishes-right-now-110826) and [Aussie Today](https://aussie.today/posts/australian-brunch-culture-from-smashed-avo-to-chia-pudding-explained/) | Single prices, quoted with their source                                                         |

The photos of the demo farms have their own list of sources, [src/demo-data/photos/CREDITS.md](../demo-data/photos/CREDITS.md).

`npm run nutrition` reads the nutrition values again from the USDA file. A value that USDA does not have stays empty: we never guess one.

The values are for raw foods and are rounded. They help to compare dishes, and they are not medical advice.

import { writeFile } from 'node:fs/promises';
import { format } from 'prettier';
import { stopWithMessage } from '../src/listen.js';
import { FOODS } from '../src/rules/foods.js';

const SOURCE = 'https://api.nal.usda.gov/fdc/v1/foods';
const FILE = new URL('../src/data/nutrition.json', import.meta.url);
/** The most that the service answers at once. */
const AT_ONCE = 20;
/** Our names, and the numbers of the nutrients in FoodData Central. Sugars have one of two numbers. */
const NUMBERS = Object.freeze({
  kj: [268],
  kcal: [208],
  protein: [203],
  fat: [204],
  saturated: [606],
  carbs: [205],
  sugars: [269, 269.3],
  fibre: [291],
  sodium: [307],
});

async function read(fdcIds) {
  const response = await fetch(SOURCE, {
    method: 'POST',
    // The key DEMO_KEY is open to everybody, for a few requests an hour. This needs four.
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': process.env.FDC_API_KEY ?? 'DEMO_KEY' },
    body: JSON.stringify({ fdcIds, format: 'full' }),
  });
  if (!response.ok) throw new Error(`FoodData Central answered ${response.status}. Try again in an hour.`);
  return response.json();
}

function labelFrom(found) {
  const amounts = new Map(found.foodNutrients.map((row) => [Number(row.nutrient.number), row.amount]));
  const valueOf = (numbers) => numbers.map((number) => amounts.get(number)).find(Number.isFinite) ?? null;
  const values = Object.entries(NUMBERS).map(([name, numbers]) => [name, valueOf(numbers)]);
  return { source: found.description, ...Object.fromEntries(values) };
}

async function readNutrition() {
  const ids = Object.values(FOODS).map(({ fdcId }) => fdcId);
  const found = [];
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    found.push(...(await read(ids.slice(start, start + AT_ONCE))));
  }
  const labels = Object.entries(FOODS).map(([key, { fdcId }]) => {
    const one = found.find((row) => row.fdcId === fdcId);
    if (!one) throw new Error(`FoodData Central has no food ${fdcId} (${key}).`);
    return [key, labelFrom(one)];
  });
  const text = JSON.stringify(Object.fromEntries(labels));
  await writeFile(FILE, await format(text, { parser: 'json', printWidth: 110 }));
  console.info(`${labels.length} foods written to src/data/nutrition.json.`);
}

readNutrition().catch(stopWithMessage);

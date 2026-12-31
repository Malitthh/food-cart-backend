const SURVEY = Object.freeze({
  source: 'Time Out Sydney, average prices on 150 pub and club menus, November 2026',
  url: 'https://www.timeout.com/sydney/news/revealed-the-average-sydney-prices-of-classic-dishes-right-now-110826',
});
/**
 * What one plate costs when somebody else cooks: the closest dish with a published price, never our own guess.
 * We found no survey for breakfast, so that one is the low end of the range on a food page.
 */
export const EATING_OUT = Object.freeze({
  breakfast: {
    cents: 16_00,
    dish: 'Smashed avocado in a cafe',
    source: 'Aussie Today: $16 to $22 in Australian cities. We took the low end',
    url: 'https://aussie.today/posts/australian-brunch-culture-from-smashed-avo-to-chia-pudding-explained/',
  },
  salad: { cents: 22_75, dish: 'A Caesar salad', ...SURVEY },
  steak: { cents: 30_24, dish: 'A rump steak', ...SURVEY },
  pub: { cents: 22_48, dish: 'An average pub meal', ...SURVEY },
});

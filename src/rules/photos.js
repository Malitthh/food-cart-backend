export const MAX_PHOTOS = 12;
export const MAX_FAVOURITES = 4;
/** What a farmer may send. The bytes decide what a picture really is, not this name. */
export const PHOTO_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_UPLOAD_MB = 8;

// A small file can unpack to gigabytes. Phones take 50 million pixels at most in their normal mode.
export const MAX_PIXELS = 50_000_000;
export const LONGEST_SIDE = 1600;
export const MAX_BYTES = 400_000;
// An own photo of a product. All tiles in the shop are square and equally large.
export const PRODUCT_SIDE = 1000;
export const LEAST_PRODUCT_SIDE = 600;

/** Tried from the top until the picture is small enough. Even pure noise fits at the last one. */
export const QUALITY_STEPS = Object.freeze([
  { side: LONGEST_SIDE, quality: 80 },
  { side: LONGEST_SIDE, quality: 65 },
  { side: LONGEST_SIDE, quality: 50 },
  { side: LONGEST_SIDE, quality: 35 },
  { side: 1200, quality: 40 },
  { side: 800, quality: 40 },
]);

/** The two kinds of photos. A square one comes out in exactly its size, the others keep their form. */
export const FARM_PHOTO = Object.freeze({ square: false, steps: QUALITY_STEPS });
export const PRODUCT_PHOTO = Object.freeze({
  square: true,
  steps: [80, 65, 50, 35, 20].map((quality) => ({ side: PRODUCT_SIDE, quality })),
});

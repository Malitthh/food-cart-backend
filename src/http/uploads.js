import express from 'express';
import { AppError, invalidField } from '../errors.js';
import { MAX_UPLOAD_MB } from '../rules/photos.js';

/** Reads a picture that is the whole body. It stands behind the sign-in, so a stranger cannot fill our memory. */
export function readPicture(types) {
  // A packed body could be small on the way and large in here, so only plain ones are read.
  const read = express.raw({ type: types, limit: `${MAX_UPLOAD_MB}mb`, inflate: false });
  return (req, res, next) =>
    read(req, res, (error) => {
      if (error?.type === 'entity.too.large') {
        return next(invalidField('photo', `Use a picture of at most ${MAX_UPLOAD_MB} MB`));
      }
      if (error) return next(error);
      if (Buffer.isBuffer(req.body) && req.body.length > 0) return next();
      return next(invalidField('photo', 'Send a JPEG, PNG or WebP picture'));
    });
}

/** How many uploads may be on their way at once. Each holds its bytes in memory until it is done. */
export function onlyAFewAtOnce({ perPerson, everybody }) {
  const underWay = new Map();
  const total = () => underWay.values().reduce((sum, count) => sum + count, 0);
  return (req, res, next) => {
    const who = String(req.user._id);
    const own = underWay.get(who) ?? 0;
    if (own >= perPerson || total() >= everybody) {
      return next(new AppError('TOO_MANY_REQUESTS', 'Other photos are still on their way. Try again soon.'));
    }
    underWay.set(who, own + 1);
    res.once('close', () => {
      const left = underWay.get(who) - 1;
      if (left === 0) underWay.delete(who);
      else underWay.set(who, left);
    });
    return next();
  };
}

import mongoose from 'mongoose';
import { RATED } from '../rules/ratings.js';
import { Id, Schema, amount, options, text, textOrEmpty } from './parts.js';

// What a buyer says about the store or the driver of one order. The buyer stays an id: nobody rated sees a name.
const rating = new Schema(
  {
    orderId: { type: Id, required: true },
    number: text,
    customerId: { type: Id, required: true },
    about: { ...text, enum: RATED },
    // The store, or the account of the driver.
    ratedId: { type: Id, required: true },
    ratedName: text,
    stars: { ...amount, min: 1, max: 5 },
    text: textOrEmpty,
    at: { type: Date, required: true },
  },
  options,
);
rating.index({ orderId: 1, about: 1 }, { unique: true });
rating.index({ ratedId: 1, at: -1 });
rating.index({ about: 1, at: -1 });

export const ratings = mongoose.model('Rating', rating);

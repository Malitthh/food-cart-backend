import mongoose from 'mongoose';
import { REVIEW_STATES } from '../rules/products.js';
import { Id, Schema, amount, options, text, textOrEmpty } from './parts.js';

const photo = new Schema(
  {
    _id: Id,
    farmId: { type: Id, required: true },
    // Set for the photo of one product. Without it the photo belongs to the page of the farm.
    productId: { type: Id, default: null },
    // The first approved one is the cover of the farm.
    position: amount,
    caption: textOrEmpty,
    width: amount,
    height: amount,
    // The same steps as a product, because the same people look at it.
    status: { ...text, enum: REVIEW_STATES },
    rejectionReason: textOrEmpty,
    createdAt: { type: Date, required: true },
  },
  options,
);
photo.index({ farmId: 1, position: 1 });
photo.index({ status: 1, createdAt: 1 });

// The picture itself, under the id of its photo. Only the address of one picture reads it.
const photoFile = new Schema({ _id: Id, bytes: { type: Buffer, required: true } }, options);

export const photos = mongoose.model('Photo', photo);
export const photoFiles = mongoose.model('PhotoFile', photoFile);

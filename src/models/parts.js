import mongoose from 'mongoose';

// Small pieces that several models share.

export const { Schema } = mongoose;
export const Id = Schema.Types.ObjectId;

export const wholeNumber = { validator: Number.isSafeInteger, message: '{PATH} must be a whole number' };
export const text = { type: String, required: true };
// Mongoose treats "" as missing when a text is required, and these may be empty.
export const textOrEmpty = { type: String, default: '' };
export const amount = { type: Number, required: true, min: 0, validate: wholeNumber };
export const plain = { _id: false };
export const options = { versionKey: false, strict: 'throw' };

export const degree = { type: Number, required: true };
export const address = new Schema(
  {
    name: text,
    phone: text,
    line1: text,
    line2: textOrEmpty,
    city: text,
    postalCode: text,
    lat: degree,
    lng: degree,
  },
  plain,
);
export const person = new Schema({ id: { type: Id, required: true }, name: text }, plain);
export const place = new Schema({ id: { type: Id, required: true }, name: text, town: text }, plain);
export const business = new Schema({ name: text, abn: text }, plain);

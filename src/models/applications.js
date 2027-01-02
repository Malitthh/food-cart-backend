import mongoose from 'mongoose';
import { APPLICANTS } from '../access.js';
import { APPLICATION_STATES, DOCUMENT_KINDS } from '../rules/applications.js';
import { CATEGORIES } from '../rules/products.js';
import { RIDES } from '../rules/space.js';
import { Id, Schema, amount, options, person, plain, text, textOrEmpty } from './parts.js';

// Each role fills in its own part of this. src/schemas/applications.js says which.
const details = new Schema(
  {
    name: String,
    abn: text,
    phone: text,
    line1: String,
    town: text,
    postalCode: text,
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    story: String,
    sells: { type: [{ type: String, enum: CATEGORIES }], default: undefined },
    coldRoom: Boolean,
    ride: { type: String, enum: RIDES },
    plate: String,
    make: String,
    model: String,
  },
  plain,
);

const document = new Schema(
  {
    id: text,
    kind: { ...text, enum: DOCUMENT_KINDS },
    expires: { type: String, default: null },
    addedAt: { type: Date, required: true },
  },
  { ...plain, id: false },
);

// One for each person, so it has the id of the account.
const application = new Schema(
  {
    _id: Id,
    role: { ...text, enum: APPLICANTS },
    status: { ...text, enum: APPLICATION_STATES },
    // Goes up each time it is sent. An admin says yes to one version, never to something that came later.
    version: amount,
    details: { type: details, default: null },
    documents: [document],
    message: textOrEmpty,
    sentAt: { type: Date, default: null },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: person, default: null },
    createdAt: { type: Date, required: true },
  },
  options,
);
application.index({ status: 1, sentAt: 1 });
application.index({ 'documents.id': 1 });
application.index({ 'documents.expires': 1 });

// The picture under the id of its document, locked by src/services/safe.js. Lists never load it.
const applicationFile = new Schema({ _id: Id, bytes: { type: Buffer, required: true } }, options);

export const applications = mongoose.model('Application', application);
export const applicationFiles = mongoose.model('ApplicationFile', applicationFile);

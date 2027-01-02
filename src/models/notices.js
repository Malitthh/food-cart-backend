import mongoose from 'mongoose';
import { NOTICE_KINDS } from '../rules/notices.js';
import { Id, Schema, options, text } from './parts.js';

const SIXTY_DAYS = 60 * 24 * 60 * 60;

// A message for one person. It keeps a number and a kind, never an address: those are behind the link.
const notice = new Schema(
  {
    userId: { type: Id, required: true },
    kind: { ...text, enum: NOTICE_KINDS },
    about: { type: Id, required: true },
    number: { type: String, default: null },
    at: { type: Date, required: true, expires: SIXTY_DAYS },
    readAt: { type: Date, default: null },
  },
  options,
);
notice.index({ userId: 1, at: -1 });

export const notices = mongoose.model('Notice', notice);

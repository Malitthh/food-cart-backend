import { afterEach, beforeEach } from 'vitest';
import { createWorld } from './world.js';

/** Gives each test its own empty world, so tests can run in any order. */
export function useWorld(options) {
  const holder = {};
  beforeEach(async () => {
    Object.assign(holder, await createWorld(options));
  });
  afterEach(() => holder.close());
  return holder;
}

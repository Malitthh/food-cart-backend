import { describe, expect, it } from 'vitest';
import { STRONG_COST, createPasswords } from '../../src/services/passwords.js';

const cheap = createPasswords({ N: 16, r: 1, p: 1 });

describe('R4 saved passwords', () => {
  it('are salted: the same password looks different each time', async () => {
    const [first, second] = [await cheap.hash('Practice-123'), await cheap.hash('Practice-123')];
    expect(first).not.toBe(second);
    expect(first).not.toContain('Practice-123');
    expect([await cheap.verify('Practice-123', first), await cheap.verify('practice-123', first)]).toEqual([
      true,
      false,
    ]);
  });

  it('still work after the cost is raised', async () => {
    const old = await cheap.hash('Practice-123');
    expect(await createPasswords({ N: 32, r: 1, p: 1 }).verify('Practice-123', old)).toBe(true);
  });

  it('cost an attacker at least what OWASP asks for', () => {
    const { N, r, p } = STRONG_COST;
    expect(N * r * p).toBeGreaterThanOrEqual(2 ** 15 * 8 * 3);
  });

  it('take as long to check when the account does not exist', async () => {
    const slow = createPasswords({ N: 2 ** 14, r: 8, p: 1 });
    const saved = await slow.hash('Practice-123');
    const time = async (stored) => {
      const times = [];
      for (let count = 0; count < 5; count += 1) {
        const start = performance.now();
        expect(await slow.verify('Wrong-one', stored)).toBe(false);
        times.push(performance.now() - start);
      }
      return Math.min(...times);
    };
    await time(undefined);
    // Without the decoy the answer comes hundreds of times faster, so half is a safe line.
    expect(await time(undefined)).toBeGreaterThan((await time(saved)) / 2);
  });
});
